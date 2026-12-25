import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import type { Db, Queryable } from '../db/db.js';
import { validateCoordinates } from '../../shared/provenance.js';

/**
 * Importer for National Water Data Portal telemetry CSVs (rainfall gauges, river water-level gauges).
 *
 * Rules that matter more than throughput:
 *  - The publisher states no timezone, so observed_local keeps the wall-clock text exactly; nothing is converted to UTC.
 *  - Absent rows are NOT zeros. The rainfall files contain no zero values at all, so dry hours and missing hours are indistinguishable.
 *  - A value is never repaired or clamped. Structurally invalid rows go to hydro_rejects with a reason; implausible-but-parseable
 *    values are kept and flagged so a reviewer can decide.
 *  - Station identity is lower(trim(name)) + district LGD code (the files publish no station id); coordinate changes between
 *    snapshots are recorded as position variants, never silently overwritten.
 *  - Idempotent by file hash; an interrupted import resumes from its last committed batch.
 */
export type HydroQuantity =
  'rainfall_mm' | 'river_water_level_m' | 'rainfall_daily_mm' | 'air_temperature_c' | 'river_discharge_m3s';

/** Per quantity: the value column's heading prefix (the value is always the file's last column), how often it is meant to report, and its provisional-id letter. */
export const QUANTITY_SPEC: Record<
  HydroQuantity,
  { valuePrefix: string; cadence: 'hourly' | 'daily'; unit: string; letter: string; label: string }
> = {
  rainfall_mm: {
    valuePrefix: 'Telemetry Hourly Rainfall',
    cadence: 'hourly',
    unit: 'mm',
    letter: 'R',
    label: 'Rainfall gauge (hourly telemetry)',
  },
  river_water_level_m: {
    valuePrefix: 'River Water Level Telemetry Hourly',
    cadence: 'hourly',
    unit: 'm',
    letter: 'W',
    label: 'River water-level gauge (hourly telemetry)',
  },
  rainfall_daily_mm: {
    valuePrefix: 'Manual Daily Rainfall',
    cadence: 'daily',
    unit: 'mm',
    letter: 'D',
    label: 'Rainfall gauge (manual, daily)',
  },
  air_temperature_c: {
    valuePrefix: 'Air Temperature Telemetry Hourly',
    cadence: 'hourly',
    unit: '°C',
    letter: 'T',
    label: 'Air temperature (hourly telemetry)',
  },
  river_discharge_m3s: {
    valuePrefix: 'Manual Daily River Water Discharge',
    cadence: 'daily',
    unit: 'm³/s',
    letter: 'Q',
    label: 'River discharge (manual, daily)',
  },
};
export const isRainfall = (q: HydroQuantity) => q === 'rainfall_mm' || q === 'rainfall_daily_mm';
/** Provisional air-temperature review range in degrees Celsius. A plausibility screen for Tamil Nadu, not a climatological or heatwave threshold; flag only. */
export const TEMP_REVIEW_RANGE_C: readonly [number, number] = [-5, 55];

const TS = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2})$/;
const MARKERS = new Set(['', '-', '--', 'NA', 'N/A', 'null']);
/** Provisional plausibility review level for one rainfall reading (mm in the stated period). Not a climatological or flood threshold; flag only. */
export const RAIN_REVIEW_MM = 300;

export interface HydroRow {
  station: string;
  stationRaw: string;
  stationKey: string;
  stateCode: number | null;
  districtCode: number | null;
  district: string | null;
  tehsil: string | null;
  river: string | null;
  basin: string | null;
  localRiver: string | null;
  lat: number;
  lon: number;
  observedLocal: string;
  value: number;
  flags: string[];
  gauge: Record<string, string> | null;
}
export type HydroParse = { ok: true; row: HydroRow } | { ok: false; reasons: string[] };

const clean = (s: string | undefined) => {
  const t = (s ?? '').trim();
  return MARKERS.has(t) ? null : t;
};
const intOrNull = (s: string | undefined) => {
  const t = clean(s);
  return t !== null && /^\d+$/.test(t) ? Number(t) : null;
};

export function parseHydroLine(
  q: HydroQuantity,
  header: string[],
  line: string,
  retrievedAt: Date,
): HydroParse {
  const c = line.split(',');
  if (c.length !== header.length) return { ok: false, reasons: ['column_count_mismatch'] };
  const r: Record<string, string> = {};
  header.forEach((h, i) => {
    r[h] = c[i];
  });
  const reasons: string[] = [];
  const flags: string[] = [];
  const spec = QUANTITY_SPEC[q];
  const name = (r.Station ?? '').trim();
  if (!name) reasons.push('missing_station');
  const distCode = intOrNull(r['District LGD Code']);
  if (distCode === null) reasons.push('missing_district_lgd_code');
  const lat = Number(r.Latitude),
    lon = Number(r.Longitude);
  const coordIssues =
    r.Latitude === '' || r.Longitude === ''
      ? [{ code: 'coordinates_missing' }]
      : validateCoordinates(lat, lon);
  for (const i of coordIssues) reasons.push(i.code);
  const m = TS.exec((r['Data Acquisition Time'] ?? '').trim());
  let observedLocal = '';
  if (!m) reasons.push('timestamp_format');
  else {
    const [, dd, mo, yy, hh, mi] = m;
    const d = Date.UTC(+yy, +mo - 1, +dd, +hh, +mi);
    const back = new Date(d);
    if (
      back.getUTCFullYear() !== +yy ||
      back.getUTCMonth() !== +mo - 1 ||
      back.getUTCDate() !== +dd ||
      +hh > 23 ||
      +mi > 59
    )
      reasons.push('timestamp_not_a_calendar_time');
    else {
      observedLocal = `${yy}-${mo}-${dd}T${hh}:${mi}:00`;
      // The timezone is unknown, so only reject what no timezone could explain: later than retrieval time plus the maximum UTC offset (+14 h).
      if (d > retrievedAt.getTime() + 14 * 3600_000) reasons.push('observed_after_retrieval');
      if (spec.cadence === 'hourly' && mi !== '00') flags.push('timestamp_not_on_the_hour'); // daily series are observed at a stated time of day, not on the hour
    }
  }
  const vcol = header[header.length - 1];
  if (!vcol.replace(/^\uFEFF/, '').startsWith(spec.valuePrefix)) reasons.push('unexpected_value_column');
  const vraw = (r[vcol] ?? '').trim();
  const value = vraw !== '' && /^-?\d+(\.\d+)?$/.test(vraw) ? Number(vraw) : NaN;
  if (Number.isNaN(value)) reasons.push(vraw === '' ? 'value_missing' : 'value_not_numeric');
  else if (value < 0 && isRainfall(q)) reasons.push('impossible_negative_rainfall');
  else if (value < 0 && q === 'river_discharge_m3s') reasons.push('impossible_negative_discharge');
  else if (q === 'rainfall_mm' && value > RAIN_REVIEW_MM) flags.push('implausible_rainfall_needs_review');
  else if (q === 'air_temperature_c' && (value < TEMP_REVIEW_RANGE_C[0] || value > TEMP_REVIEW_RANGE_C[1]))
    flags.push('temperature_outside_provisional_range');
  if (reasons.length) return { ok: false, reasons };
  return {
    ok: true,
    row: {
      station: name,
      stationRaw: r.Station ?? '',
      stationKey: `${name.toLowerCase()}|${distCode}`,
      stateCode: intOrNull(r['State LGD Code']),
      districtCode: distCode,
      district: clean(r.District),
      tehsil: clean(r.Tehsil),
      river: clean(r.River),
      basin: clean(r.Basin),
      localRiver: clean(r['Local River']),
      lat,
      lon,
      observedLocal,
      value,
      flags,
      gauge:
        q === 'river_water_level_m'
          ? {
              isDischargeDataAvailable: r.Is_DischargeDataAvailable ?? '',
              rlOfZeroGauge: r.RL_of_zeroGauge ?? '',
              meanSeaLevel: r.MeanSeaLevel ?? '',
            }
          : null,
    },
  };
}

export interface HydroImportOptions {
  sourceId: string;
  quantity: HydroQuantity;
  filePath: string;
  fileName: string;
  sourceUrl: string;
  resourceId?: string;
  sourceLastModified?: Date | null;
  retrievedAt: Date;
  batchSize?: number;
  /** Test hook: stop (simulating a crash) after this many data rows have been committed. */
  haltAfterRows?: number;
  /** Database role context: the scheduled job runs as the least-privilege ingestion worker; local tools and tests as the service role. */
  asWorker?: boolean;
}
export interface HydroImportResult {
  snapshotId: string;
  status: 'complete' | 'in_progress' | 'already_imported';
  fileSha256: string;
  rowsTotal: number;
  imported: number;
  duplicate: number;
  rejected: number;
  flagged: number;
  resumedFrom: number;
}

async function sha256File(p: string) {
  const h = createHash('sha256');
  await new Promise<void>((res, rej) =>
    createReadStream(p)
      .on('data', d => h.update(d))
      .on('end', () => res())
      .on('error', rej),
  );
  return h.digest('hex');
}
async function fileBytes(p: string) {
  const { stat } = await import('node:fs/promises');
  return (await stat(p)).size;
}

type Variant = { lat: number; lon: number; first: string; last: string; snapshotId: string };

const ctx = (o: { asWorker?: boolean }) =>
  ({ kind: o.asWorker ? 'worker' : 'service' }) as { kind: 'worker' } | { kind: 'service' };

export async function importHydroFile(db: Db, o: HydroImportOptions): Promise<HydroImportResult> {
  const sha = await sha256File(o.filePath);
  const bytes = await fileBytes(o.filePath);
  const batchSize = o.batchSize ?? 2000;
  const snap = await db.withContext(ctx(o), async q => {
    const ex = (
      await q.query('SELECT * FROM hydro_snapshots WHERE source_id=$1 AND file_sha256=$2', [o.sourceId, sha])
    ).rows[0];
    if (ex) return ex;
    return (
      await q.query(
        `INSERT INTO hydro_snapshots (source_id, quantity, resource_id, file_name, file_sha256, file_bytes, source_url, source_last_modified, retrieved_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [
          o.sourceId,
          o.quantity,
          o.resourceId ?? null,
          o.fileName,
          sha,
          bytes,
          o.sourceUrl,
          o.sourceLastModified ?? null,
          o.retrievedAt,
        ],
      )
    ).rows[0];
  });
  const base = { snapshotId: snap.id as string, fileSha256: sha, resumedFrom: snap.checkpoint_row as number };
  if (snap.status === 'complete')
    return {
      ...base,
      status: 'already_imported',
      rowsTotal: snap.rows_total,
      imported: snap.rows_imported,
      duplicate: snap.rows_duplicate,
      rejected: snap.rows_rejected,
      flagged: snap.rows_flagged,
    };

  const counts = {
    imported: snap.rows_imported as number,
    duplicate: snap.rows_duplicate as number,
    rejected: snap.rows_rejected as number,
    flagged: snap.rows_flagged as number,
  };
  const stations = new Map<string, { id: string; variants: Map<string, Variant> }>();
  const touched = new Set<string>();
  let header: string[] | null = null,
    rowNo = 0,
    batch: { n: number; line: string; p: Extract<HydroParse, { ok: true }> }[] = [],
    rejects: { n: number; line: string; reasons: string[] }[] = [];
  const checkpoint = snap.checkpoint_row as number;
  let committedTo = checkpoint;
  let halted = false;

  const flush = async (upTo: number) => {
    if (!batch.length && !rejects.length && upTo <= committedTo) return;
    await db.withContext(ctx(o), async q => {
      const ids: string[] = [];
      for (const b of batch) ids.push(await stationId(q, o, snap.id, stations, b.p.row, touched));
      if (batch.length) {
        const ins = await q.query(
          `INSERT INTO hydro_observations (station_id, quantity, observed_local, value, snapshot_id, source_row, flags)
          SELECT s, $2::hydro_quantity, t, v, $5::uuid, n, COALESCE(string_to_array(NULLIF(f, ''), ','), '{}'::text[]) FROM unnest($1::uuid[], $3::timestamp[], $4::float8[], $6::int[], $7::text[]) AS u(s, t, v, n, f)
          ON CONFLICT (station_id, quantity, observed_local) DO NOTHING RETURNING station_id, to_char(observed_local, 'YYYY-MM-DD"T"HH24:MI:SS') AS t`,
          [
            ids,
            o.quantity,
            batch.map(b => b.p.row.observedLocal),
            batch.map(b => b.p.row.value),
            snap.id,
            batch.map(b => b.n),
            batch.map(b => b.p.row.flags.join(',')),
          ],
        );
        // One INSERT can contain the same (station, time) twice; only the first is stored. Walk the batch in order so that
        // every later row with an already-stored key is counted as a duplicate or conflict, never silently dropped.
        const inserted = new Set(ins.rows.map(r => `${r.station_id}|${r.t}`));
        const taken = new Set<string>();
        const wasStored: boolean[] = batch.map((b, i) => {
          const k = `${ids[i]}|${b.p.row.observedLocal}`;
          if (inserted.has(k) && !taken.has(k)) {
            taken.add(k);
            return true;
          }
          return false;
        });
        const missed = batch
          .map((b, i) => ({ b, id: ids[i], key: `${ids[i]}|${b.p.row.observedLocal}` }))
          .filter((_, i) => !wasStored[i]);
        counts.imported += ins.rowCount ?? 0;
        counts.flagged += batch.filter((b, i) => b.p.row.flags.length && wasStored[i]).length;
        if (missed.length) {
          const cur = await q.query(
            `SELECT station_id, to_char(observed_local, 'YYYY-MM-DD"T"HH24:MI:SS') AS t, value, snapshot_id FROM hydro_observations WHERE quantity=$1 AND (station_id, observed_local) IN (SELECT s, t FROM unnest($2::uuid[], $3::timestamp[]) AS u(s, t))`,
            [o.quantity, missed.map(m => m.id), missed.map(m => m.b.p.row.observedLocal)],
          );
          const have = new Map(cur.rows.map(r => [`${r.station_id}|${r.t}`, r.value as number]));
          const fromOther = new Set(
            cur.rows.filter(r => r.snapshot_id !== snap.id).map(r => `${r.station_id}|${r.t}`),
          );
          for (const m of missed) {
            if (have.get(m.key) === m.b.p.row.value) counts.duplicate++;
            else {
              if (fromOther.has(m.key))
                await q.query(
                  `INSERT INTO hydro_revisions (station_id, quantity, observed_local, kind, held_value, published_value, snapshot_id) VALUES ($1,$2,$3,'revised',$4,$5,$6) ON CONFLICT DO NOTHING`,
                  [m.id, o.quantity, m.b.p.row.observedLocal, have.get(m.key), m.b.p.row.value, snap.id],
                );
              counts.rejected++;
              rejects.push({ n: m.b.n, line: m.b.line, reasons: ['conflicting_duplicate_kept_existing'] });
            } // both values are preserved: the existing row in the table, this one in hydro_rejects
          }
        }
      }
      for (const r of rejects)
        await q.query(
          `INSERT INTO hydro_rejects (snapshot_id, source_row, reason_codes, raw_line) VALUES ($1,$2,$3,$4) ON CONFLICT (snapshot_id, source_row) DO NOTHING`,
          [snap.id, r.n, r.reasons, r.line.slice(0, 2000)],
        );
      rejects
        .filter(r => !r.reasons.includes('conflicting_duplicate_kept_existing'))
        .forEach(() => {
          counts.rejected++;
        });
      await q.query(
        `UPDATE hydro_snapshots SET checkpoint_row=$2, rows_imported=$3, rows_duplicate=$4, rows_rejected=$5, rows_flagged=$6 WHERE id=$1`,
        [snap.id, upTo, counts.imported, counts.duplicate, counts.rejected, counts.flagged],
      );
    });
    committedTo = upTo;
    batch = [];
    rejects = [];
  };

  const rl = createInterface({
    input: createReadStream(o.filePath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const raw of rl) {
    const line = raw.replace(/\r$/, '');
    if (!line) continue;
    if (!header) {
      header = line.split(',');
      continue;
    }
    rowNo++;
    if (rowNo <= checkpoint) continue; // already committed by an earlier (interrupted) run
    const p = parseHydroLine(o.quantity, header, line, o.retrievedAt);
    if (p.ok === true) batch.push({ n: rowNo, line, p });
    else rejects.push({ n: rowNo, line, reasons: p.reasons });
    if (batch.length + rejects.length >= batchSize) await flush(rowNo);
    if (o.haltAfterRows !== undefined && committedTo >= o.haltAfterRows) {
      halted = true;
      break;
    }
  }
  rl.close();
  if (halted)
    return {
      ...base,
      status: 'in_progress',
      rowsTotal: rowNo,
      imported: counts.imported,
      duplicate: counts.duplicate,
      rejected: counts.rejected,
      flagged: counts.flagged,
    };
  await flush(rowNo);
  await db.withContext(ctx(o), async q => {
    await finalizeStations(q, o, stations, touched);
  });
  await refineStationVersions(db, {
    sourceId: o.sourceId,
    quantity: o.quantity,
    snapshotId: snap.id,
    filePath: o.filePath,
    retrievedAt: o.retrievedAt,
    asWorker: o.asWorker,
  });
  await detectWithdrawn(db, { ...o, snapshotId: snap.id });
  await db.withContext(ctx(o), async q => {
    await q.query(
      `UPDATE hydro_snapshots SET status='complete', finished_at=now(), rows_total=$2, checkpoint_row=$2 WHERE id=$1`,
      [snap.id, rowNo],
    );
  });
  return {
    ...base,
    status: 'complete',
    rowsTotal: rowNo,
    imported: counts.imported,
    duplicate: counts.duplicate,
    rejected: counts.rejected,
    flagged: counts.flagged,
  };
}

async function stationId(
  q: Queryable,
  o: HydroImportOptions,
  snapshotId: string,
  cache: Map<string, { id: string; variants: Map<string, Variant> }>,
  r: HydroRow,
  touched: Set<string>,
): Promise<string> {
  const vk = `${r.lat},${r.lon}`;
  let s = cache.get(r.stationKey);
  if (!s) {
    const ex = (
      await q.query(
        'SELECT id, position_variants FROM hydro_stations WHERE source_id=$1 AND quantity=$2 AND station_key=$3',
        [o.sourceId, o.quantity, r.stationKey],
      )
    ).rows[0];
    let id: string;
    const variants = new Map<string, Variant>();
    if (ex) {
      id = ex.id;
      for (const v of ex.position_variants as Variant[]) variants.set(`${v.lat},${v.lon}`, v);
    } else {
      id = (
        await q.query(
          `INSERT INTO hydro_stations (source_id, quantity, station_key, name, lgd_state_code, lgd_district_code, district_name, tehsil, river, basin, local_river, location, gauge, provisional_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, ST_SetSRID(ST_MakePoint($13,$12),4326), $14, 'PROV-' || $15 || '-' || lpad(nextval('hydro_provisional_seq')::text, 5, '0')) RETURNING id`,
          [
            o.sourceId,
            o.quantity,
            r.stationKey,
            r.station,
            r.stateCode,
            r.districtCode,
            r.district,
            r.tehsil,
            r.river,
            r.basin,
            r.localRiver,
            r.lat,
            r.lon,
            JSON.stringify(r.gauge ?? {}),
            QUANTITY_SPEC[o.quantity].letter,
          ],
        )
      ).rows[0].id;
    }
    s = { id, variants };
    cache.set(r.stationKey, s);
    // The observation rows reference (station, snapshot): record the station's version for this file before any observation is written.
    await q.query(
      `INSERT INTO hydro_station_versions (station_id, snapshot_id, name_as_published, district_name, tehsil, river, basin, local_river, lat, lon, gauge)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (station_id, snapshot_id) DO NOTHING`,
      [
        id,
        snapshotId,
        r.stationRaw,
        r.district,
        r.tehsil,
        r.river,
        r.basin,
        r.localRiver,
        r.lat,
        r.lon,
        JSON.stringify(r.gauge ?? {}),
      ],
    );
  }
  const v = s.variants.get(vk);
  if (!v)
    s.variants.set(vk, { lat: r.lat, lon: r.lon, first: r.observedLocal, last: r.observedLocal, snapshotId });
  else {
    if (r.observedLocal < v.first) v.first = r.observedLocal;
    if (r.observedLocal > v.last) v.last = r.observedLocal;
  }
  touched.add(r.stationKey);
  return s.id;
}

/** Recompute each touched station's position (latest-observed variant wins; all variants stay on record) and its observed range. */
async function finalizeStations(
  q: Queryable,
  o: HydroImportOptions,
  cache: Map<string, { id: string; variants: Map<string, Variant> }>,
  touched: Set<string>,
) {
  for (const key of touched) {
    const s = cache.get(key)!;
    const vs = [...s.variants.values()].sort((a, b) => (a.last < b.last ? 1 : -1));
    await q.query(
      `UPDATE hydro_stations SET position_variants=$2, location=ST_SetSRID(ST_MakePoint($4,$3),4326),
        first_observed_local=(SELECT min(observed_local) FROM hydro_observations WHERE station_id=$1), last_observed_local=(SELECT max(observed_local) FROM hydro_observations WHERE station_id=$1) WHERE id=$1`,
      [s.id, JSON.stringify(vs), vs[0].lat, vs[0].lon],
    );
  }
}

export interface RefineOptions {
  sourceId: string;
  quantity: HydroQuantity;
  snapshotId: string;
  filePath: string;
  retrievedAt: Date;
  asWorker?: boolean;
}
export interface RefineResult {
  stations: number;
  stationsWithSeveralPositionsInFile: number;
  aliasRows: number;
  stationsNotFound: string[];
}

/**
 * One streaming pass over a snapshot's file that records, per station, the metadata as that file published it (last-observed
 * position wins, every distinct name text is kept as an alias with its row count). Used after an import and to backfill snapshots
 * imported before station versions existed. Reads the file only; it never touches measurements.
 */
export async function refineStationVersions(db: Db, o: RefineOptions): Promise<RefineResult> {
  type Agg = {
    names: Map<string, number>;
    lat: number;
    lon: number;
    last: string;
    first: string;
    n: number;
    positions: Set<string>;
    row: HydroRow;
  };
  const agg = new Map<string, Agg>();
  let header: string[] | null = null;
  const rl = createInterface({
    input: createReadStream(o.filePath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const raw of rl) {
    const line = raw.replace(/\r$/, '');
    if (!line) continue;
    if (!header) {
      header = line.split(',');
      continue;
    }
    const p = parseHydroLine(o.quantity, header, line, o.retrievedAt);
    if (p.ok !== true) continue;
    const r = p.row;
    let a = agg.get(r.stationKey);
    if (!a) {
      a = {
        names: new Map(),
        lat: r.lat,
        lon: r.lon,
        last: r.observedLocal,
        first: r.observedLocal,
        n: 0,
        positions: new Set(),
        row: r,
      };
      agg.set(r.stationKey, a);
    }
    a.names.set(r.stationRaw, (a.names.get(r.stationRaw) ?? 0) + 1);
    a.n++;
    a.positions.add(`${r.lat},${r.lon}`);
    if (r.observedLocal < a.first) a.first = r.observedLocal;
    if (r.observedLocal >= a.last) {
      a.last = r.observedLocal;
      a.lat = r.lat;
      a.lon = r.lon;
      a.row = r;
    }
  }
  rl.close();
  const out: RefineResult = {
    stations: 0,
    stationsWithSeveralPositionsInFile: 0,
    aliasRows: 0,
    stationsNotFound: [],
  };
  await db.withContext(ctx(o), async q => {
    const ids = new Map(
      (
        await q.query('SELECT station_key, id FROM hydro_stations WHERE source_id=$1 AND quantity=$2', [
          o.sourceId,
          o.quantity,
        ])
      ).rows.map(r => [r.station_key as string, r.id as string]),
    );
    for (const [key, a] of agg) {
      const id = ids.get(key);
      if (!id) {
        out.stationsNotFound.push(key);
        continue;
      }
      const topName = [...a.names.entries()].sort((x, y) => y[1] - x[1])[0][0];
      await q.query(
        `INSERT INTO hydro_station_versions (station_id, snapshot_id, name_as_published, district_name, tehsil, river, basin, local_river, lat, lon, gauge, rows_in_snapshot, first_local, last_local)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
        ON CONFLICT (station_id, snapshot_id) DO UPDATE SET name_as_published=EXCLUDED.name_as_published, lat=EXCLUDED.lat, lon=EXCLUDED.lon, gauge=EXCLUDED.gauge, rows_in_snapshot=EXCLUDED.rows_in_snapshot, first_local=EXCLUDED.first_local, last_local=EXCLUDED.last_local`,
        [
          id,
          o.snapshotId,
          topName,
          a.row.district,
          a.row.tehsil,
          a.row.river,
          a.row.basin,
          a.row.localRiver,
          a.lat,
          a.lon,
          JSON.stringify(a.row.gauge ?? {}),
          a.n,
          a.first,
          a.last,
        ],
      );
      for (const [alias, n] of a.names) {
        await q.query(
          `INSERT INTO hydro_station_aliases (station_id, alias, snapshot_id, rows) VALUES ($1,$2,$3,$4) ON CONFLICT (station_id, alias, snapshot_id) DO UPDATE SET rows=EXCLUDED.rows`,
          [id, alias, o.snapshotId, n],
        );
        out.aliasRows++;
      }
      out.stations++;
      if (a.positions.size > 1) out.stationsWithSeveralPositionsInFile++;
    }
  });
  return out;
}

/**
 * Finds readings we hold from an EARLIER version of the same published file that are missing from this version. They are
 * recorded for review and never deleted. Only the period this file covers for that station is compared, so a file that simply
 * starts later or ends earlier does not look like a mass withdrawal.
 */
export async function detectWithdrawn(
  db: Db,
  o: {
    sourceId: string;
    quantity: HydroQuantity;
    snapshotId: string;
    sourceUrl: string;
    filePath: string;
    retrievedAt: Date;
    asWorker?: boolean;
  },
): Promise<number> {
  const keys: string[] = [],
    times: string[] = [];
  let header: string[] | null = null;
  const rl = createInterface({
    input: createReadStream(o.filePath, { encoding: 'utf8' }),
    crlfDelay: Infinity,
  });
  for await (const raw of rl) {
    const line = raw.replace(/\r$/, '');
    if (!line) continue;
    if (!header) {
      header = line.split(',');
      continue;
    }
    const p = parseHydroLine(o.quantity, header, line, o.retrievedAt);
    if (p.ok === true) {
      keys.push(p.row.stationKey);
      times.push(p.row.observedLocal);
    }
  }
  rl.close();
  if (!keys.length) return 0;
  return db.withContext(ctx(o), async q => {
    // A reading the publisher has put back is marked, not deleted: both facts stay on record.
    await q.query(
      `UPDATE hydro_revisions v SET reinstated_snapshot_id=$5 FROM unnest($1::text[], $2::timestamp[]) AS u(k, t) JOIN hydro_stations s ON s.source_id=$3 AND s.quantity=$4 AND s.station_key=u.k
      WHERE v.kind='withdrawn' AND v.reinstated_snapshot_id IS NULL AND v.snapshot_id<>$5 AND v.station_id=s.id AND v.quantity=$4 AND v.observed_local=u.t`,
      [keys, times, o.sourceId, o.quantity, o.snapshotId],
    );
    return (
      (
        await q.query(
          `
    WITH f AS MATERIALIZED (SELECT DISTINCT s.id AS station_id, u.t FROM unnest($1::text[], $2::timestamp[]) AS u(k, t) JOIN hydro_stations s ON s.source_id=$3 AND s.quantity=$4 AND s.station_key=u.k),
         span AS (SELECT station_id, min(t) AS lo, max(t) AS hi FROM f GROUP BY 1)
    INSERT INTO hydro_revisions (station_id, quantity, observed_local, kind, held_value, snapshot_id)
    SELECT b.station_id, b.quantity, b.observed_local, 'withdrawn', b.value, $5
      FROM hydro_observations b JOIN span ON span.station_id=b.station_id AND b.observed_local BETWEEN span.lo AND span.hi
      JOIN hydro_snapshots sn ON sn.id=b.snapshot_id AND sn.source_id=$3 AND sn.source_url=$6 AND sn.id<>$5
     WHERE b.quantity=$4 AND NOT EXISTS (SELECT 1 FROM f WHERE f.station_id=b.station_id AND f.t=b.observed_local)
    ON CONFLICT (station_id, quantity, observed_local, kind, published_value) DO UPDATE SET reinstated_snapshot_id=NULL, status='open' WHERE hydro_revisions.reinstated_snapshot_id IS NOT NULL`,
          [keys, times, o.sourceId, o.quantity, o.snapshotId, o.sourceUrl],
        )
      ).rowCount ?? 0
    );
  });
}
