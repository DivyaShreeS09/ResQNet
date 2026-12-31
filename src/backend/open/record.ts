import type { Db, Queryable } from '../db.js';
import { log } from '../logger.js';
import { METHOD, type ForecastRow } from '../../shared/outlook.js';
import {
  CHANCE_METHOD,
  HEAT_METHOD,
  heatC,
  plusDays,
  RECENT,
  recentError,
  rainChance,
  THREE_METHOD,
  stormChance,
  type StationChances,
} from '../../shared/chances.js';
import type { OpenSources } from './sources.js';

/** Today's date in India. */
const today = (now: Date) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);
const service = { kind: 'service' } as const;
const stored = (db: Db, issued: string, method: string) =>
  db
    .withContext(service, q =>
      q.query('SELECT 1 FROM forecast_records WHERE issued_on = $1 AND method = $2 LIMIT 1', [
        issued,
        method,
      ]),
    )
    .then(r => r.rows.length > 0);
const store = (db: Db, rows: object[]) =>
  db.withContext(service, q =>
    q.query(
      `INSERT INTO forecast_records (issued_on, station, valid_on, method, rain_mm, max_c, rain_chance, storm_chance)
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(issued_on date, station text, valid_on date, method text, rain_mm real, max_c real, rain_chance real, storm_chance real) ON CONFLICT DO NOTHING`,
      [JSON.stringify(rows)],
    ),
  );

/** Once a day and method: stores the forecast for each weather station before the days come, and fills in what older forecasts turned out to be. */
export async function recordForecasts(db: Db, src: OpenSources, now: Date): Promise<number> {
  const parts = await Promise.allSettled([
    recordChances(db, src, now),
    recordOpenMeteo(db, src, now),
    recordThree(db, src, now),
  ]);
  await fillIn(db, src, now);
  for (const p of parts)
    if (p.status === 'rejected') log.warn('forecasts_not_recorded', { why: (p.reason as Error).message });
  return parts.reduce((n, p) => n + (p.status === 'fulfilled' ? p.value : 0), 0);
}
async function recordOpenMeteo(db: Db, src: OpenSources, now: Date) {
  const issued = today(now);
  if (await stored(db, issued, METHOD)) return 0;
  const f = await src.stationForecast();
  if (f.stale || today(new Date(f.fetchedAt)) !== issued) return 0; // an old forecast must never be stored as a new one
  const rows = f.data.flatMap(s =>
    s.days
      .filter(d => d.day > issued && d.day <= plusDays(issued, 7))
      .map(d => ({
        issued_on: issued,
        station: s.station,
        valid_on: d.day,
        method: METHOD,
        rain_mm: d.rainMm,
        max_c: d.maxC,
      })),
  );
  await store(db, rows);
  return rows.length;
}
async function recordThree(db: Db, src: OpenSources, now: Date) {
  const issued = today(now);
  if (await stored(db, issued, THREE_METHOD)) return 0;
  const f = await src.stationRain();
  if (f.stale || today(new Date(f.fetchedAt)) !== issued) return 0;
  const rows = f.data.flatMap(s =>
    s.days.map(d => ({
      issued_on: issued,
      station: s.station,
      valid_on: d.day,
      method: THREE_METHOD,
      rain_mm: d.meanMm,
      rain_chance: d.chance,
    })),
  );
  await store(db, rows);
  return rows.length;
}
/** The midnight (UTC) run is complete about five hours later. Only days that have not begun in India are stored. */
async function recordChances(db: Db, src: OpenSources, now: Date) {
  const run = new Date(now.getTime() - 5 * 3_600_000).toISOString().slice(0, 10);
  if (await stored(db, run, CHANCE_METHOD)) return 0;
  const days = await src.gfsForecast(run),
    air = await src.airportDays().then(
      a => a.data.filter(x => x.day < run).sort((a, b) => (a.day < b.day ? 1 : -1)),
      () => [],
    );
  const rows = days
    .filter(d => d.day > today(now))
    .map(d => ({
      issued_on: run,
      station: d.station,
      valid_on: d.day,
      method: CHANCE_METHOD,
      rain_mm: d.rainMm,
      max_c: heatC(d.station, d.lead, d.maxC, air.find(a => a.station === d.station) ?? null, d.day),
      rain_chance: rainChance(d.lead, d.rainMm, d.day),
      storm_chance: stormChance(d.lead, d.rainMm, d.cape, d.day),
    }));
  const wrong = await db.withContext(service, q =>
    q.query<{ station: string; lead: number; e: number[] }>(
      `SELECT station, (valid_on - issued_on)::int AS lead, array_agg((max_c - seen_max_c)::float) AS e FROM forecast_records
       WHERE method = $1 AND max_c IS NOT NULL AND seen_max_c IS NOT NULL AND valid_on > $2::date - $3::int AND valid_on <= $2::date - $4::int GROUP BY 1, 2`,
      [CHANCE_METHOD, run, RECENT.days + RECENT.delay, RECENT.delay],
    ),
  );
  const again = rows.flatMap(r => {
    const e = wrong.rows.find(w => w.station === r.station && plusDays(run, w.lead) === r.valid_on),
      off = e && recentError(e.e);
    return off == null || r.max_c === null
      ? []
      : [
          {
            issued_on: run,
            station: r.station,
            valid_on: r.valid_on,
            method: HEAT_METHOD,
            max_c: r.max_c - off,
          },
        ];
  });
  await store(db, [...rows, ...again]);
  return rows.length + again.length;
}
async function fillIn(db: Db, src: OpenSources, now: Date) {
  const to = today(now),
    put = (rows: object[], set: string, changed: string) =>
      db.withContext(service, q =>
        q.query(
          `UPDATE forecast_records f SET ${set}, seen_at = now()
           FROM jsonb_to_recordset($1::jsonb) AS x(station text, day date, rain real, max real, storm boolean, "areaMm" real)
           WHERE f.station = x.station AND f.valid_on = x.day AND (${changed})`,
          [JSON.stringify(rows)],
        ),
      );
  const seen = await src.stationReadings(plusDays(to, -40), to).catch(() => null);
  if (seen && !seen.stale)
    await put(
      seen.data,
      'seen_rain_mm = coalesce(x.rain, f.seen_rain_mm), seen_max_c = coalesce(x.max, f.seen_max_c)',
      '(x.rain IS NOT NULL AND f.seen_rain_mm IS DISTINCT FROM x.rain) OR (x.max IS NOT NULL AND f.seen_max_c IS DISTINCT FROM x.max)',
    );
  const air = await src.airportDays().catch(() => null);
  if (air && !air.stale)
    // an airport day is complete only when it is over; a station's own reading is kept when both exist
    await put(
      air.data
        .filter(d => d.day < to)
        .map(d => ({ station: d.station, day: d.day, max: d.maxC, storm: d.storm })),
      'seen_max_c = coalesce(f.seen_max_c, x.max), seen_storm = x.storm',
      'f.seen_max_c IS NULL OR f.seen_storm IS NULL',
    );
  const open = await db.withContext(service, q =>
    q.query<{ d: string }>(
      `SELECT DISTINCT valid_on::text AS d FROM forecast_records WHERE seen_area_rain_mm IS NULL AND valid_on BETWEEN $1::date - 14 AND $1::date - 1 ORDER BY 1 LIMIT 5`,
      [to],
    ),
  );
  for (const { d } of open.rows) {
    const r = await src.areaRain(d).catch(() => null);
    if (r)
      await put(
        r,
        'seen_area_rain_mm = x."areaMm"',
        'x."areaMm" IS NOT NULL AND f.seen_area_rain_mm IS NULL',
      );
  }
}
/** When each source last gave an answer, also before the last restart. */
export async function lastStored(db: Db): Promise<Record<string, string>> {
  const r = await db.withContext(service, q =>
    q.query<{ key: string; at: Date }>(
      `SELECT key, max(at) AS at FROM (
         SELECT CASE method WHEN $1 THEN 'weather' ELSE 'gfs' END AS key, issued_at AS at FROM forecast_records WHERE method IN ($1, $2)
         UNION ALL SELECT split_part(key, '-', 1), fetched_at FROM kept_answers) x GROUP BY key`,
      [METHOD, CHANCE_METHOD],
    ),
  );
  return Object.fromEntries(r.rows.map(x => [x.key, new Date(x.at).toISOString()]));
}
/** Newest day measured by the two sources that only fill in the forecast record. Their answers are too large to keep over a restart, but what they said is stored there. */
export async function newestMeasured(
  db: Db,
): Promise<Record<string, { day: string | null; at: string | null }>> {
  const r = await db.withContext(service, q =>
      q.query<{ gauge: string | null; at: Date | null; station: string | null; run: string | null }>(
        `SELECT max(valid_on) FILTER (WHERE seen_area_rain_mm IS NOT NULL)::text AS gauge, max(seen_at) FILTER (WHERE seen_area_rain_mm IS NOT NULL) AS at,
                max(valid_on) FILTER (WHERE seen_rain_mm IS NOT NULL)::text AS station, max(issued_on) FILTER (WHERE method = $1)::text AS run FROM forecast_records`,
        [CHANCE_METHOD],
      ),
    ),
    x = r.rows[0];
  return {
    gauge: { day: x.gauge, at: x.at && new Date(x.at).toISOString() },
    station: { day: x.station, at: null },
    gfs: { day: x.run, at: null },
  };
}
export async function forecastRecord(db: Db): Promise<ForecastRow[]> {
  const n = (c: string) => `round(${c}::numeric, 1)::float`,
    r = await db.withContext(service, q =>
      q.query(
        `SELECT concat_ws('/', method, issued_on, station, valid_on) AS id, (valid_on - issued_on)::int AS "leadDays",
              CASE WHEN (rain_mm IS NOT NULL AND coalesce(seen_area_rain_mm, seen_rain_mm) IS NOT NULL) OR (max_c IS NOT NULL AND seen_max_c IS NOT NULL) OR (storm_chance IS NOT NULL AND seen_storm IS NOT NULL) THEN 'evaluated' WHEN valid_on < current_date - 15 THEN 'missing' ELSE 'pending' END AS status,
              issued_on::text AS "issuedOn", issued_at AS "issuedAt", station, valid_on::text AS "validOn", method, ${n('rain_mm')} AS "rainMm", ${n('max_c')} AS "maxC",
              round(rain_chance::numeric, 3)::float AS "rainChance", round(storm_chance::numeric, 3)::float AS "stormChance",
              ${n('seen_rain_mm')} AS "seenRainMm", ${n('seen_area_rain_mm')} AS "seenAreaRainMm", ${n('seen_max_c')} AS "seenMaxC", seen_storm AS "seenStorm"
       FROM forecast_records WHERE valid_on > current_date - 60 ORDER BY valid_on DESC, issued_on DESC, station LIMIT 4000`,
      ),
    );
  return r.rows;
}
/** The newest stored chances. Older than two days counts as none, and so does the rain of a day that ended at 08:30 this morning. */
export async function latestChances(
  run: <T>(f: (q: Queryable) => Promise<T>) => Promise<T>,
  now: Date,
): Promise<{
  issuedOn: string | null;
  issuedAt: string | null;
  days: (Omit<StationChances, 'rainMm'> & { rainMm: number | null })[];
}> {
  const to = today(now),
    r = await run(q =>
      q.query(
        `SELECT issued_on::text AS "issuedOn", issued_at AS "issuedAt", station, valid_on::text AS day, (valid_on - issued_on)::int AS lead, CASE WHEN valid_on + time '03:00' > $3::timestamptz AT TIME ZONE 'UTC' THEN round(rain_mm::numeric, 1)::float END AS "rainMm",
                round(coalesce((SELECT h.max_c FROM forecast_records h WHERE h.method = $4 AND h.issued_on = f.issued_on AND h.station = f.station AND h.valid_on = f.valid_on), max_c)::numeric, 1)::float AS "maxC", CASE WHEN valid_on + time '03:00' > $3::timestamptz AT TIME ZONE 'UTC' THEN round(rain_chance::numeric, 3)::float END AS "rainChance", round(storm_chance::numeric, 3)::float AS "stormChance"
         FROM forecast_records f WHERE method = $1 AND issued_on = (SELECT max(issued_on) FROM forecast_records WHERE method = $1) AND issued_on >= $2::date - 2 AND valid_on >= $2::date ORDER BY station, valid_on`,
        [CHANCE_METHOD, to, now, HEAT_METHOD],
      ),
    );
  return {
    issuedOn: r.rows[0]?.issuedOn ?? null,
    issuedAt: r.rows[0] ? new Date(r.rows[0].issuedAt).toISOString() : null,
    days: r.rows.map(({ issuedOn: _a, issuedAt: _b, ...x }) => x),
  };
}
