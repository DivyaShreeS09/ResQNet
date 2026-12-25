import type { Db } from '../db/db.js';
import { RAIN_REVIEW_MM } from './hydro.js';

/**
 * Quality assessment of every imported hydrology observation. Read-only on measurements: it writes one run into
 * hydro_quality_runs with per-station metrics, per-reading evidence for rainfall above the provisional review level, and
 * station-identity findings for a human to review. Nothing here deletes, repairs, interpolates or converts a value.
 */
export const QUALITY_METHOD = 'q1-2026-12-16';

const QUALITY_SQL = `
WITH g AS (
  SELECT station_id, quantity, observed_local, value, flags,
         lag(observed_local) OVER w AS prev_t, observed_local - lag(observed_local) OVER w AS gap
  FROM hydro_observations WINDOW w AS (PARTITION BY station_id ORDER BY observed_local)
), agg AS (
  SELECT station_id, quantity, count(*)::int n, min(observed_local) first_l, max(observed_local) last_l, count(DISTINCT observed_local::date)::int days,
    percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM gap)/60) med, percentile_cont(0.95) WITHIN GROUP (ORDER BY extract(epoch FROM gap)/60) p95,
    avg((gap = interval '1 hour')::int) FILTER (WHERE gap IS NOT NULL) hourly,
    count(*) FILTER (WHERE 'timestamp_not_on_the_hour' = ANY(flags))::int off, count(*) FILTER (WHERE cardinality(flags) > 0)::int flagged,
    count(*) FILTER (WHERE gap > interval '24 hours')::int gaps24,
    min(value) vmin, percentile_cont(0.5) WITHIN GROUP (ORDER BY value) v50, percentile_cont(0.95) WITHIN GROUP (ORDER BY value) v95, percentile_cont(0.99) WITHIN GROUP (ORDER BY value) v99, max(value) vmax,
    count(*) FILTER (WHERE quantity = 'rainfall_mm' AND value > $2)::int over_level
  FROM g GROUP BY station_id, quantity
), top AS (
  SELECT station_id, jsonb_agg(jsonb_build_object('from', to_char(prev_t, 'YYYY-MM-DD"T"HH24:MI'), 'to', to_char(observed_local, 'YYYY-MM-DD"T"HH24:MI'), 'hours', round((extract(epoch FROM gap)/3600)::numeric, 1)) ORDER BY gap DESC) gaps,
         (array_agg(prev_t ORDER BY gap DESC))[1] lg_from, (array_agg(observed_local ORDER BY gap DESC))[1] lg_to, max(extract(epoch FROM gap)/3600) lg_h
  FROM (SELECT *, row_number() OVER (PARTITION BY station_id ORDER BY gap DESC) rn FROM g WHERE gap IS NOT NULL) x WHERE rn <= 10 GROUP BY station_id
), yr AS (
  SELECT station_id, jsonb_agg(jsonb_build_object('year', y, 'n', n, 'days', d) ORDER BY y) yearly FROM (
    SELECT station_id, extract(year FROM observed_local)::int y, count(*)::int n, count(DISTINCT observed_local::date)::int d FROM hydro_observations GROUP BY 1, 2) t GROUP BY station_id
), mo AS (
  SELECT station_id, jsonb_agg(jsonb_build_object('month', m, 'n', n, 'days', d) ORDER BY m) monthly FROM (
    SELECT station_id, to_char(observed_local, 'YYYY-MM') m, count(*)::int n, count(DISTINCT observed_local::date)::int d FROM hydro_observations GROUP BY 1, 2) t GROUP BY station_id
), ver AS (
  SELECT a.station_id, count(DISTINCT (a.lat, a.lon))::int positions, coalesce(max(ST_Distance(ST_SetSRID(ST_MakePoint(a.lon, a.lat), 4326)::geography, ST_SetSRID(ST_MakePoint(b.lon, b.lat), 4326)::geography)), 0) shift_m, count(DISTINCT a.snapshot_id)::int snaps
  FROM hydro_station_versions a JOIN hydro_station_versions b ON b.station_id = a.station_id GROUP BY a.station_id
), ali AS (SELECT station_id, count(DISTINCT alias)::int variants FROM hydro_station_aliases GROUP BY station_id)
INSERT INTO hydro_station_quality (run_id, station_id, quantity, observations, first_local, last_local, days_with_data, median_interval_min, p95_interval_min, share_exactly_hourly, off_hour_rows, flagged_rows,
  longest_gap_hours, longest_gap_from, longest_gap_to, gaps_over_24h, largest_gaps, value_min, value_p50, value_p95, value_p99, value_max, rows_over_review_level,
  distinct_positions, max_position_shift_m, name_text_variants, snapshots, yearly, monthly)
SELECT $1, agg.station_id, agg.quantity, agg.n, agg.first_l, agg.last_l, agg.days, agg.med, agg.p95, agg.hourly, agg.off, agg.flagged,
  top.lg_h, top.lg_from, top.lg_to, agg.gaps24, coalesce(top.gaps, '[]'), agg.vmin, agg.v50, agg.v95, agg.v99, agg.vmax, agg.over_level,
  coalesce(ver.positions, 1), ver.shift_m, coalesce(ali.variants, 1), coalesce(ver.snaps, 1), coalesce(yr.yearly, '[]'), coalesce(mo.monthly, '[]')
FROM agg LEFT JOIN top USING (station_id) LEFT JOIN yr USING (station_id) LEFT JOIN mo USING (station_id) LEFT JOIN ver USING (station_id) LEFT JOIN ali USING (station_id)`;

// Evidence for each rainfall reading above the review level. Facts only; the assessment stays 'unresolved'.
const FLAGS_SQL = `
WITH w AS (
  SELECT station_id, quantity, observed_local, value,
         lag(observed_local) OVER s AS pt, lead(observed_local) OVER s AS nt, lag(value) OVER s AS pv, lead(value) OVER s AS nv
  FROM hydro_observations WHERE quantity = 'rainfall_mm' WINDOW s AS (PARTITION BY station_id ORDER BY observed_local)
), f AS (SELECT * FROM w WHERE value > $2)
INSERT INTO hydro_quality_flags (run_id, station_id, quantity, observed_local, value, flag, assessment, evidence)
SELECT $1, f.station_id, f.quantity, f.observed_local, f.value, 'rainfall_above_review_level', 'unresolved',
  jsonb_build_object(
    'review_level_mm', $2::int, 'multiple_of_half_mm', ((f.value * 2)::numeric % 1 = 0),
    'previous_reading_gap_hours', round((extract(epoch FROM f.observed_local - f.pt) / 3600)::numeric, 2), 'previous_value', f.pv,
    'next_reading_gap_hours', round((extract(epoch FROM f.nt - f.observed_local) / 3600)::numeric, 2), 'next_value', f.nv,
    'adjacent_hourly_readings_also_above_level', (CASE WHEN f.pv > $2 AND f.observed_local - f.pt = interval '1 hour' THEN 1 ELSE 0 END) + (CASE WHEN f.nv > $2 AND f.nt - f.observed_local = interval '1 hour' THEN 1 ELSE 0 END),
    'same_district_other_stations_reporting_within_30min', nb.reporting, 'same_district_other_stations_at_least_20mm_within_30min', nb.wet)
FROM f JOIN hydro_stations st ON st.id = f.station_id
CROSS JOIN LATERAL (SELECT count(DISTINCT o2.station_id)::int reporting, count(DISTINCT o2.station_id) FILTER (WHERE o2.value >= 20)::int wet
  FROM hydro_observations o2 JOIN hydro_stations s2 ON s2.id = o2.station_id
  WHERE o2.quantity = 'rainfall_mm' AND s2.lgd_district_code = st.lgd_district_code AND o2.station_id <> f.station_id
    AND o2.observed_local BETWEEN f.observed_local - interval '30 minutes' AND f.observed_local + interval '30 minutes') nb`;

const FINDINGS_SQL = [
  // 1. the same station published under different name text (case or whitespace) in different files
  `INSERT INTO hydro_identity_findings (kind, station_ids, detail) SELECT 'name_text_variants', ARRAY[station_id], jsonb_build_object('aliases', jsonb_agg(DISTINCT alias))
     FROM hydro_station_aliases GROUP BY station_id HAVING count(DISTINCT alias) > 1 ON CONFLICT DO NOTHING`,
  // 2. coordinates changed between files by more than 10 m
  `INSERT INTO hydro_identity_findings (kind, station_ids, detail) SELECT 'position_changed', ARRAY[station_id], jsonb_build_object('max_shift_m', round(max_position_shift_m::numeric, 1), 'distinct_positions', distinct_positions)
     FROM hydro_station_quality WHERE run_id = $1 AND max_position_shift_m > 10 ON CONFLICT DO NOTHING`,
  // 3. two stations of one kind whose latest published positions are within 25 m
  `INSERT INTO hydro_identity_findings (kind, station_ids, detail) SELECT 'same_position_different_names', ARRAY[a.id, b.id], jsonb_build_object('distance_m', round(ST_Distance(a.location::geography, b.location::geography)::numeric, 1), 'names', jsonb_build_array(a.name, b.name))
     FROM hydro_stations a JOIN hydro_stations b ON a.quantity = b.quantity AND a.id < b.id AND ST_DWithin(a.location::geography, b.location::geography, 25) ON CONFLICT DO NOTHING`,
  // 4. same base name once a numeric suffix ("_1") is removed, in one district
  `INSERT INTO hydro_identity_findings (kind, station_ids, detail) SELECT 'same_base_name_same_district', array_agg(id ORDER BY id), jsonb_build_object('names', jsonb_agg(name ORDER BY id))
     FROM hydro_stations WHERE quantity = 'rainfall_mm' GROUP BY lower(regexp_replace(name, '_[0-9]+$', '')), lgd_district_code HAVING count(*) > 1 ON CONFLICT DO NOTHING`,
  // 5. identical name published for more than one district
  `INSERT INTO hydro_identity_findings (kind, station_ids, detail) SELECT 'same_name_different_districts', array_agg(id ORDER BY id), jsonb_build_object('districts', jsonb_agg(district_name ORDER BY id))
     FROM hydro_stations WHERE quantity = 'rainfall_mm' GROUP BY lower(trim(name)) HAVING count(DISTINCT lgd_district_code) > 1 ON CONFLICT DO NOTHING`,
  // Evidence for a reviewer on position-pairs: do the two series overlap in time, and agree where they do? (A pair with no overlap and complementary periods is consistent with one station published under two names; only a person can decide.)
  `UPDATE hydro_identity_findings f SET detail = f.detail || x.ev
     FROM (SELECT g.id, jsonb_build_object(
         'overlapping_timestamps', (SELECT count(*) FROM hydro_observations o1 JOIN hydro_observations o2 ON o2.station_id = g.station_ids[2] AND o2.observed_local = o1.observed_local WHERE o1.station_id = g.station_ids[1]),
         'overlapping_equal_values', (SELECT count(*) FROM hydro_observations o1 JOIN hydro_observations o2 ON o2.station_id = g.station_ids[2] AND o2.observed_local = o1.observed_local AND o2.value = o1.value WHERE o1.station_id = g.station_ids[1]),
         'ranges', (SELECT jsonb_agg(jsonb_build_object('name', s.name, 'first', to_char(q.first_local, 'YYYY-MM-DD'), 'last', to_char(q.last_local, 'YYYY-MM-DD'), 'observations', q.observations) ORDER BY s.name)
                    FROM hydro_stations s JOIN hydro_station_quality q ON q.station_id = s.id AND q.run_id = $1 WHERE s.id = ANY(g.station_ids))) ev
       FROM hydro_identity_findings g WHERE g.kind = 'same_position_different_names') x
     WHERE f.id = x.id AND f.status = 'open'`,
];

export interface QualitySummary {
  runId: string;
  method: string;
  observationsAssessed: number;
  stationsAssessed: number;
  flagRows: number;
  findings: { kind: string; n: number }[];
}

export async function runHydroQuality(db: Db): Promise<QualitySummary> {
  return db.withContext({ kind: 'service' }, async q => {
    const runId = (
      await q.query(
        `INSERT INTO hydro_quality_runs (method_version, note) VALUES ($1, 'full pass over every imported observation') RETURNING id`,
        [QUALITY_METHOD],
      )
    ).rows[0].id as string;
    await q.query(QUALITY_SQL, [runId, RAIN_REVIEW_MM]);
    const flags = await q.query(FLAGS_SQL, [runId, RAIN_REVIEW_MM]);
    for (const sql of FINDINGS_SQL) await q.query(sql, sql.includes('$1') ? [runId] : []);
    const tot = (
      await q.query(
        `SELECT (SELECT count(*) FROM hydro_observations)::bigint n, (SELECT count(*) FROM hydro_station_quality WHERE run_id=$1)::int s`,
        [runId],
      )
    ).rows[0];
    await q.query(
      `UPDATE hydro_quality_runs SET finished_at = now(), observations_assessed = $2, stations_assessed = $3 WHERE id = $1`,
      [runId, tot.n, tot.s],
    );
    const findings = (
      await q.query(`SELECT kind, count(*)::int n FROM hydro_identity_findings GROUP BY 1 ORDER BY 1`)
    ).rows;
    return {
      runId,
      method: QUALITY_METHOD,
      observationsAssessed: Number(tot.n),
      stationsAssessed: tot.s,
      flagRows: flags.rowCount ?? 0,
      findings,
    };
  });
}
