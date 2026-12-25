import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../auth/middleware.js';
import { badRequest, notFound, wrap } from '../errors.js';
import { requireScope } from '../auth/scope.js';
import { auditIn } from '../audit.js';
import type { Deps } from './shared.js';

export const ACCUMULATION_REFUSED =
  'Rainfall totals are not calculated: the publisher has not said whether an hourly value is the rain in that hour or a running total, and dry hours are never published.';

/**
 * Hydrological telemetry held for VALIDATION. Restricted to users holding hydrology.validation.read; nothing here is public,
 * and every response says the data is unapproved. Times are the publisher's wall-clock text: the timezone is unconfirmed, so
 * they are never converted or compared with "now" as if they were UTC.
 */
export const CAVEATS = [
  'Unapproved data held for validation. Not an official warning, forecast or flood assessment.',
  'The publisher has not stated the timezone of the timestamps; they are shown exactly as published.',
  'A missing hour is not a dry hour: the rainfall files contain no zero readings at all, so dry and missing cannot be told apart.',
  'No danger levels, flood thresholds or alert classes are published with this data, so none are shown.',
];
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const QUANTITIES = [
  'rainfall_mm',
  'river_water_level_m',
  'rainfall_daily_mm',
  'air_temperature_c',
  'river_discharge_m3s',
] as const;
type Quantity = (typeof QUANTITIES)[number];
const quantity = z.enum(QUANTITIES);
const UNIT: Record<Quantity, string> = {
  rainfall_mm: 'mm (published hourly reading)',
  rainfall_daily_mm: 'mm (published daily reading)',
  river_water_level_m: 'm (datum unconfirmed)',
  air_temperature_c: '°C (published reading)',
  river_discharge_m3s: 'm³/s (published reading)',
};
const stationQuery = z
  .object({
    quantity: quantity.optional(),
    chennai: z.enum(['1']).optional(),
    district: z.coerce.number().int().optional(),
  })
  .strict();
const seriesQuery = z
  .object({
    station: z.string().uuid(),
    from: day.optional(),
    to: day.optional(),
    bucket: z.enum(['raw', 'day']).default('day'),
  })
  .strict();

export function hydrologyRoutes(d: Deps): Router {
  // Statewide data: a district-level assignment is not enough (scope null needs a STATE-level or technical assignment).
  const r = Router();
  r.use(
    requireAuth,
    requirePermission('hydrology.validation.read', d.audit),
    requireScope(d.db, d.audit, 'hydrology.validation.read', async () => null),
  );
  const svc = (fn: (c: any) => Promise<any>): Promise<any> => d.db.withContext({ kind: 'service' }, fn);

  r.get(
    '/overview',
    wrap(async (_req, res) => {
      const out = await svc(async c => {
        const snapshots = (
          await c.query(`SELECT s.id, s.quantity, s.file_name AS "fileName", s.file_sha256 AS "fileSha256", s.file_bytes AS "fileBytes", s.source_url AS "sourceUrl", s.source_last_modified AS "sourceLastModified", s.retrieved_at AS "retrievedAt",
          s.rows_total AS "rowsTotal", s.rows_imported AS "rowsImported", s.rows_duplicate AS "rowsDuplicate", s.rows_rejected AS "rowsRejected", s.rows_flagged AS "rowsFlagged", s.status, s.timezone_status AS "timezoneStatus", ds.name AS "sourceName", ds.licence
        FROM hydro_snapshots s JOIN data_sources ds ON ds.id = s.source_id ORDER BY s.quantity, s.retrieved_at`)
        ).rows;
        const totals = (
          await c.query(`SELECT o.quantity, count(*)::int AS observations, count(DISTINCT o.station_id)::int AS stations, min(o.observed_local)::text AS "firstLocal", max(o.observed_local)::text AS "latestLocal",
          count(*) FILTER (WHERE cardinality(o.flags) > 0)::int AS flagged FROM hydro_observations o GROUP BY o.quantity`)
        ).rows;
        const districts = (
          await c.query(
            `SELECT quantity, lgd_district_code AS code, district_name AS name, count(*)::int AS stations FROM hydro_stations GROUP BY 1,2,3 ORDER BY 3, 1`,
          )
        ).rows;
        const flags = (
          await c.query(
            `SELECT quantity, f AS flag, count(*)::int AS n FROM hydro_observations, unnest(flags) f GROUP BY 1,2 ORDER BY 1,2`,
          )
        ).rows;
        const chennai = (
          await c.query(
            `SELECT o.quantity, count(*)::int AS observations, count(DISTINCT o.station_id)::int AS stations FROM hydro_observations o JOIN hydro_stations s ON s.id = o.station_id WHERE s.district_name ILIKE 'chennai' GROUP BY o.quantity`,
          )
        ).rows;
        const rejects = (await c.query(`SELECT count(*)::int AS n FROM hydro_rejects`)).rows[0].n;
        const evidence = (
          await c.query(
            `SELECT slug, title, licence, imported_at AS "importedAt", approved_at AS "approvedAt" FROM dataset_evidence WHERE slug LIKE 'nwdp-%' ORDER BY slug`,
          )
        ).rows;
        return { snapshots, totals, districts, flags, chennai, rejects, evidence };
      });
      res.json({
        success: true,
        availability: out.snapshots.length ? 'available' : 'unavailable',
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        ...out,
      });
    }),
  );

  r.get(
    '/stations',
    wrap(async (req, res) => {
      const f = stationQuery.parse(req.query);
      const w: string[] = [];
      const v: unknown[] = [];
      if (f.quantity) {
        v.push(f.quantity);
        w.push(`s.quantity = $${v.length}::hydro_quantity`);
      }
      if (f.chennai) w.push(`s.district_name ILIKE 'chennai'`);
      if (f.district !== undefined) {
        v.push(f.district);
        w.push(`s.lgd_district_code = $${v.length}`);
      }
      const rows = await svc(c =>
        c.query(
          `SELECT s.id, s.quantity, s.name, s.lgd_district_code AS "districtCode", s.district_name AS "districtName", s.tehsil, s.river, s.basin,
        ST_Y(s.location) AS lat, ST_X(s.location) AS lon, jsonb_array_length(s.position_variants) AS "positionVariants", s.gauge, s.first_observed_local::text AS "firstLocal", s.last_observed_local::text AS "lastLocal",
        (SELECT count(*)::int FROM hydro_observations o WHERE o.station_id = s.id) AS observations,
        (SELECT count(*) FILTER (WHERE cardinality(o.flags) > 0)::int FROM hydro_observations o WHERE o.station_id = s.id) AS flagged,
        (s.area_id IS NOT NULL) AS "hasVerifiedAreaAttribution"
      FROM hydro_stations s ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY s.district_name, s.name LIMIT 1000`,
          v,
        ),
      );
      res.json({
        success: true,
        availability: rows.rows.length ? 'available' : 'unavailable',
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        data: rows.rows,
      });
    }),
  );

  r.get(
    '/series',
    wrap(async (req, res) => {
      const p = seriesQuery.parse(req.query);
      if (p.from && p.to && p.from > p.to) throw badRequest('from must not be after to');
      const st = (
        await svc(c =>
          c.query(
            `SELECT id, quantity, name, district_name AS "districtName", ST_Y(location) AS lat, ST_X(location) AS lon, position_variants AS "positionVariants", gauge FROM hydro_stations WHERE id=$1`,
            [p.station],
          ),
        )
      ).rows[0];
      if (!st) throw notFound('Station');
      const lo = p.from ? `${p.from}T00:00:00` : '0001-01-01T00:00:00',
        hi = p.to ? `${p.to}T23:59:59` : '9999-12-31T23:59:59';
      const rows = await svc(c =>
        p.bucket === 'raw'
          ? c.query(
              `SELECT to_char(observed_local, 'YYYY-MM-DD"T"HH24:MI') AS t, value, flags, (SELECT v.kind FROM hydro_revisions v WHERE v.station_id=o.station_id AND v.quantity=o.quantity AND v.observed_local=o.observed_local AND v.reinstated_snapshot_id IS NULL ORDER BY v.id DESC LIMIT 1) AS revision FROM hydro_observations o WHERE station_id=$1 AND observed_local BETWEEN $2 AND $3 ORDER BY observed_local LIMIT 5000`,
              [p.station, lo, hi],
            )
          : c.query(
              `SELECT to_char(observed_local::date, 'YYYY-MM-DD') AS t, count(*)::int AS n, min(value) AS min, max(value) AS max, sum(value) AS sum, avg(value) AS mean, count(*) FILTER (WHERE cardinality(flags) > 0)::int AS flagged
          FROM hydro_observations WHERE station_id=$1 AND observed_local BETWEEN $2 AND $3 GROUP BY observed_local::date ORDER BY observed_local::date LIMIT 5000`,
              [p.station, lo, hi],
            ),
      );
      const cov = (
        await svc(c =>
          c.query(
            `SELECT count(*)::int AS observations, count(DISTINCT observed_local::date)::int AS "daysWithData", min(observed_local)::text AS "firstLocal", max(observed_local)::text AS "lastLocal" FROM hydro_observations WHERE station_id=$1`,
            [p.station],
          ),
        )
      ).rows[0];
      const inRange = (
        await svc(c =>
          c.query(
            `SELECT count(*)::int AS observations, count(DISTINCT observed_local::date)::int AS "daysWithData" FROM hydro_observations WHERE station_id=$1 AND observed_local BETWEEN $2 AND $3`,
            [p.station, lo, hi],
          ),
        )
      ).rows[0];
      // Gap analysis only means something for a continuously reporting gauge. Rainfall gauges publish no zero readings, so a gap there is NOT evidence of missing data.
      let longestGapHours: number | null = null;
      if (st.quantity === 'river_water_level_m')
        longestGapHours = (
          await svc(c =>
            c.query(
              `SELECT max(extract(epoch FROM gap)/3600)::int AS h FROM (SELECT observed_local - lag(observed_local) OVER (ORDER BY observed_local) AS gap FROM hydro_observations WHERE station_id=$1) g`,
              [p.station],
            ),
          )
        ).rows[0].h;
      const revised = (
        await svc(c =>
          c.query(
            `SELECT count(*)::int AS n FROM hydro_revisions WHERE station_id=$1 AND observed_local BETWEEN $2 AND $3 AND reinstated_snapshot_id IS NULL`,
            [p.station, lo, hi],
          ),
        )
      ).rows[0].n;
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        station: st,
        readingsPublisherChanged: revised,
        bucket: p.bucket,
        unit: UNIT[st.quantity as Quantity],
        range: { from: p.from ?? null, to: p.to ?? null, ...inRange },
        coverage: {
          ...cov,
          longestGapHours,
          gapAnalysis:
            st.quantity === 'river_water_level_m'
              ? 'continuous telemetry: gaps indicate missing hours'
              : 'not available: dry hours are not published, so gaps cannot be classed as missing',
        },
        truncated: rows.rows.length >= 5000,
        data: rows.rows,
      });
    }),
  );

  // ---- Quality (analysis output; the readings themselves are never altered) ------------------------------------------
  const latestRun = `(SELECT id FROM hydro_quality_runs WHERE finished_at IS NOT NULL ORDER BY finished_at DESC LIMIT 1)`;
  r.get(
    '/quality',
    wrap(async (req, res) => {
      const f = stationQuery.parse(req.query);
      const w = [`q.run_id = ${latestRun}`];
      const v: unknown[] = [];
      if (f.quantity) {
        v.push(f.quantity);
        w.push(`q.quantity = $${v.length}::hydro_quantity`);
      }
      if (f.chennai) w.push(`s.district_name ILIKE 'chennai'`);
      const out = await svc(async c => ({
        run:
          (
            await c.query(
              `SELECT id, method_version AS "method", finished_at AS "finishedAt", observations_assessed::int AS "observationsAssessed", stations_assessed AS "stationsAssessed" FROM hydro_quality_runs WHERE id = ${latestRun}`,
            )
          ).rows[0] ?? null,
        rows: (
          await c.query(
            `SELECT q.station_id AS id, s.name, s.provisional_id AS "provisionalId", s.district_name AS "districtName", q.quantity, q.observations, q.first_local::text AS "firstLocal", q.last_local::text AS "lastLocal", q.days_with_data AS "daysWithData",
          q.median_interval_min AS "medianIntervalMin", q.share_exactly_hourly AS "shareExactlyHourly", q.flagged_rows AS "flaggedRows", q.longest_gap_hours AS "longestGapHours", q.longest_gap_from::text AS "longestGapFrom", q.longest_gap_to::text AS "longestGapTo",
          q.gaps_over_24h AS "gapsOver24h", q.value_min AS "valueMin", q.value_p50 AS "valueP50", q.value_p99 AS "valueP99", q.value_max AS "valueMax", q.rows_over_review_level AS "rowsOverReviewLevel", q.distinct_positions AS "distinctPositions", q.snapshots
        FROM hydro_station_quality q JOIN hydro_stations s ON s.id = q.station_id WHERE ${w.join(' AND ')} ORDER BY s.district_name, s.name LIMIT 1000`,
            v,
          )
        ).rows,
      }));
      res.json({
        success: true,
        availability: out.run ? 'available' : 'unavailable',
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        note: 'Quality figures describe the files as received. They are not a judgement that a station is reliable or unreliable.',
        ...out,
      });
    }),
  );
  r.get(
    '/quality/station',
    wrap(async (req, res) => {
      const p = z.object({ station: z.string().uuid() }).strict().parse(req.query);
      const out = await svc(async c => ({
        quality:
          (
            await c.query(
              `SELECT q.largest_gaps AS "largestGaps", q.yearly, q.monthly, q.value_p50 AS "valueP50", q.value_p95 AS "valueP95", q.value_p99 AS "valueP99", q.p95_interval_min AS "p95IntervalMin", q.off_hour_rows AS "offHourRows", q.max_position_shift_m AS "maxPositionShiftM"
        FROM hydro_station_quality q WHERE q.run_id = ${latestRun} AND q.station_id = $1`,
              [p.station],
            )
          ).rows[0] ?? null,
        versions: (
          await c.query(
            `SELECT v.snapshot_id AS "snapshotId", sn.file_name AS "fileName", v.name_as_published AS "name", v.lat, v.lon, v.rows_in_snapshot AS rows, v.first_local::text AS "firstLocal", v.last_local::text AS "lastLocal" FROM hydro_station_versions v JOIN hydro_snapshots sn ON sn.id = v.snapshot_id WHERE v.station_id = $1 ORDER BY sn.retrieved_at`,
            [p.station],
          )
        ).rows,
        aliases: (
          await c.query(
            `SELECT alias, count(*)::int AS files FROM hydro_station_aliases WHERE station_id = $1 GROUP BY alias ORDER BY alias`,
            [p.station],
          )
        ).rows,
        station:
          (
            await c.query(
              `SELECT name, provisional_id AS "provisionalId", government_station_id AS "governmentStationId", identity_status AS "identityStatus" FROM hydro_stations WHERE id = $1`,
              [p.station],
            )
          ).rows[0] ?? null,
      }));
      if (!out.station) throw notFound('Station');
      res.json({ success: true, verification: 'unverified', approved: false, caveats: CAVEATS, ...out });
    }),
  );
  r.get(
    '/calendar',
    wrap(async (req, res) => {
      const p = z
        .object({ station: z.string().uuid(), year: z.coerce.number().int().min(1900).max(2100) })
        .strict()
        .parse(req.query);
      const rows = await svc(c =>
        c.query(
          `SELECT to_char(observed_local::date,'YYYY-MM-DD') AS t, count(*)::int AS n FROM hydro_observations WHERE station_id=$1 AND observed_local >= make_timestamp($2,1,1,0,0,0) AND observed_local < make_timestamp($2+1,1,1,0,0,0) GROUP BY 1 ORDER BY 1`,
          [p.station, p.year],
        ),
      );
      const years = await svc(c =>
        c.query(
          `SELECT DISTINCT extract(year FROM observed_local)::int AS y FROM hydro_observations WHERE station_id=$1 ORDER BY 1`,
          [p.station],
        ),
      );
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        year: p.year,
        yearsWithData: years.rows.map((x: any) => x.y),
        days: rows.rows,
      });
    }),
  );
  r.get(
    '/flags',
    wrap(async (req, res) => {
      const p = z
        .object({
          station: z.string().uuid().optional(),
          limit: z.coerce.number().int().min(1).max(500).default(100),
        })
        .strict()
        .parse(req.query);
      const rows = await svc(c =>
        c.query(
          `SELECT s.name AS station, s.district_name AS "districtName", to_char(f.observed_local,'YYYY-MM-DD"T"HH24:MI') AS t, f.value, f.flag, f.assessment, f.evidence
      FROM hydro_quality_flags f JOIN hydro_stations s ON s.id = f.station_id WHERE f.run_id = ${latestRun} ${p.station ? 'AND f.station_id = $2' : ''} ORDER BY f.value DESC LIMIT $1`,
          p.station ? [p.limit, p.station] : [p.limit],
        ),
      );
      const total = (
        await svc(c =>
          c.query(`SELECT count(*)::int AS n FROM hydro_quality_flags WHERE run_id = ${latestRun}`),
        )
      ).rows[0].n;
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        total,
        shown: rows.rows.length,
        note: 'Every flagged reading is unresolved: the evidence does not establish whether it is a genuine measurement, a sensor or telemetry fault, or a unit or convention difference.',
        data: rows.rows,
      });
    }),
  );
  r.get(
    '/findings',
    wrap(async (req, res) => {
      const p = z
        .object({
          kind: z.string().max(60).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(100),
        })
        .strict()
        .parse(req.query);
      const rows = await svc(c =>
        c.query(
          `SELECT f.id, f.kind, f.status, f.detail, (SELECT array_agg(s.name ORDER BY s.name) FROM hydro_stations s WHERE s.id = ANY(f.station_ids)) AS stations
      FROM hydro_identity_findings f ${p.kind ? 'WHERE f.kind = $2' : ''} ORDER BY f.kind, f.id LIMIT $1`,
          p.kind ? [p.limit, p.kind] : [p.limit],
        ),
      );
      const counts = (
        await svc(c =>
          c.query(
            `SELECT kind, status, count(*)::int AS n FROM hydro_identity_findings GROUP BY 1,2 ORDER BY 1,2`,
          ),
        )
      ).rows;
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        counts,
        note: 'Possible identity problems for a human reviewer. Nothing has been merged.',
        data: rows.rows,
      });
    }),
  );
  /** Dataset comparison: how much each dataset holds per year (counts of what was published, not a completeness percentage). */
  r.get(
    '/coverage-by-year',
    wrap(async (_req, res) => {
      const rows = await svc(c =>
        c.query(
          `SELECT quantity, extract(year FROM observed_local)::int AS year, count(*)::int AS observations, count(DISTINCT station_id)::int AS stations FROM hydro_observations GROUP BY 1,2 ORDER BY 1,2`,
        ),
      );
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        data: rows.rows,
      });
    }),
  );
  /** Source health. These are periodically downloadable files, not a live feed; "freshness" is the age of the newest reading in the file. */
  r.get(
    '/health',
    wrap(async (_req, res) => {
      const out = await svc(async c => ({
        resources: (
          await c.query(
            `SELECT quantity, file_name AS "fileName", last_checked_at AS "lastCheckedAt", last_changed_at AS "lastChangedAt", last_http_status AS "lastHttpStatus", last_error_class AS "lastErrorClass", consecutive_failures AS "consecutiveFailures", last_modified_header AS "lastModifiedHeader" FROM hydro_resources ORDER BY quantity`,
          )
        ).rows,
        runs: (
          await c.query(
            `SELECT r.trigger, r.status, r.started_at AS "startedAt", r.finished_at AS "finishedAt", ds.name AS source FROM ingestion_runs r JOIN data_sources ds ON ds.id = r.source_id WHERE ds.name LIKE 'NWDP%' ORDER BY r.started_at DESC LIMIT 10`,
          )
        ).rows,
        newest: (
          await c.query(
            `SELECT quantity, max(observed_local)::text AS "newestReading" FROM hydro_observations GROUP BY 1 ORDER BY 1`,
          )
        ).rows,
        sourcesEnabled: (
          await c.query(
            `SELECT count(*) FILTER (WHERE enabled)::int AS enabled, count(*)::int AS total FROM data_sources WHERE name LIKE 'NWDP%'`,
          )
        ).rows[0],
      }));
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        scheduler:
          'disabled: no source is enabled until the licence and timezone questions are resolved; refresh is a manual command',
        note: 'These are periodically published files. A newest reading that is days or months old is the nature of the file, not live telemetry.',
        ...out,
      });
    }),
  );

  /** River-level change over 1, 6 and 24 hours, from readings exactly that far apart. A change needs no datum; no danger level is implied. */
  r.get(
    '/changes',
    wrap(async (req, res) => {
      const p = z
        .object({ station: z.string().uuid(), from: day.optional(), to: day.optional() })
        .strict()
        .parse(req.query);
      const st = (
        await svc(c =>
          c.query(
            `SELECT id, quantity, name, district_name AS "districtName" FROM hydro_stations WHERE id=$1`,
            [p.station],
          ),
        )
      ).rows[0];
      if (!st) throw notFound('Station');
      if (st.quantity !== 'river_water_level_m')
        throw badRequest('Level change is only defined for river water-level gauges');
      const lo = p.from ? `${p.from}T00:00:00` : '0001-01-01T00:00:00',
        hi = p.to ? `${p.to}T23:59:59` : '9999-12-31T23:59:59';
      const windows = await Promise.all(
        [1, 6, 24].map(async h => {
          const row = (
            await svc(c =>
              c.query(
                `WITH d AS (SELECT a.observed_local AS t, a.value - b.value AS dv FROM hydro_observations a JOIN hydro_observations b ON b.station_id=a.station_id AND b.quantity=a.quantity AND b.observed_local = a.observed_local - make_interval(hours => $4) WHERE a.station_id=$1 AND a.observed_local BETWEEN $2 AND $3)
        SELECT count(*)::int AS pairs, percentile_cont(0.5) WITHIN GROUP (ORDER BY abs(dv)) AS median, percentile_cont(0.99) WITHIN GROUP (ORDER BY abs(dv)) AS p99,
          (SELECT json_agg(x) FROM (SELECT to_char(t,'YYYY-MM-DD"T"HH24:MI') AS t, dv AS "changeM" FROM d ORDER BY dv DESC LIMIT 5) x) AS rises FROM d`,
                [p.station, lo, hi, h],
              ),
            )
          ).rows[0];
          return {
            hours: h,
            pairs: row.pairs,
            medianAbsChangeM: row.median,
            p99AbsChangeM: row.p99,
            largestRises: row.rises ?? [],
          };
        }),
      );
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        station: st,
        windows,
        note: 'Large hourly jumps in these files are often followed by an equal fall, which is typical of sensor or telemetry faults. A large rise here is a prompt to check the gauge, not evidence of a flood.',
      });
    }),
  );
  /** Where rain gauges reported on one date: number of readings and the largest single reading. Never a total. */
  r.get(
    '/day-map',
    wrap(async (req, res) => {
      const p = z.object({ date: day }).strict().parse(req.query);
      const rows = await svc(c =>
        c.query(
          `SELECT s.id, s.name, s.quantity, ST_Y(s.location) AS lat, ST_X(s.location) AS lon, count(*)::int AS readings, max(o.value) AS "largestReadingMm", bool_or(cardinality(o.flags) > 0) AS flagged
      FROM hydro_observations o JOIN hydro_stations s ON s.id=o.station_id WHERE o.quantity IN ('rainfall_mm','rainfall_daily_mm') AND o.observed_local >= $1::date AND o.observed_local < $1::date + 1 GROUP BY s.id ORDER BY 7 DESC`,
          [p.date],
        ),
      );
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        accumulation: { available: false, reason: ACCUMULATION_REFUSED },
        date: p.date,
        data: rows.rows,
      });
    }),
  );
  r.get(
    '/revisions',
    wrap(async (_req, res) => {
      const rows = await svc(c =>
        c.query(`SELECT v.id, v.kind, v.status, s.name AS station, v.quantity, to_char(v.observed_local,'YYYY-MM-DD"T"HH24:MI') AS t, v.held_value AS "heldValue", v.published_value AS "publishedValue", v.detected_at AS "detectedAt", sn.file_name AS "fileName", v.review_note AS "reviewNote", (v.reinstated_snapshot_id IS NOT NULL) AS reinstated
      FROM hydro_revisions v JOIN hydro_stations s ON s.id=v.station_id JOIN hydro_snapshots sn ON sn.id=v.snapshot_id ORDER BY (v.status='open') DESC, v.detected_at DESC, v.id DESC LIMIT 200`),
      );
      const counts = await svc(c =>
        c.query(`SELECT kind, status, count(*)::int AS n FROM hydro_revisions GROUP BY 1,2 ORDER BY 1,2`),
      );
      res.json({
        success: true,
        verification: 'unverified',
        approved: false,
        caveats: CAVEATS,
        note: "The publisher removed or changed these readings after we downloaded them. Our copy is kept; a review records a person's conclusion and changes no measurement.",
        counts: counts.rows,
        data: rows.rows,
      });
    }),
  );
  r.patch(
    '/revisions/:id',
    wrap(async (req, res) => {
      const id = z.coerce.number().int().positive().parse(req.params.id);
      const b = z
        .object({ note: z.string().trim().min(3).max(500) })
        .strict()
        .parse(req.body);
      const n = await svc(async c => {
        const u = await c.query(
          `UPDATE hydro_revisions SET status='reviewed', reviewed_by=$2, reviewed_at=now(), review_note=$3 WHERE id=$1 AND status='open'`,
          [id, req.principal!.id, b.note],
        );
        if (u.rowCount)
          await auditIn(c, {
            actorId: req.principal!.id,
            action: 'hydrology.revision_reviewed',
            targetType: 'hydro_revision',
            targetId: String(id),
            outcome: 'success',
            requestId: req.requestId,
          });
        return u.rowCount;
      });
      if (!n) throw notFound('Open revision');
      res.json({ success: true });
    }),
  );
  return r;
}
