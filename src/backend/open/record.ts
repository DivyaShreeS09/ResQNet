import type { Db } from '../db.js';
import { METHOD } from '../../shared/outlook.js';
import type { OpenSources } from './sources.js';

export interface ForecastRow {
  issuedOn: string;
  station: string;
  validOn: string;
  rainMm: number | null;
  maxC: number | null;
  seenRainMm: number | null;
  seenMaxC: number | null;
}
const plus = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
/** Today's date in India. */
const today = (now: Date) => new Date(now.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 10);

/** Once a day: stores the forecast for each weather station before the days come, and fills in what older forecasts turned out to be. */
export async function recordForecasts(db: Db, src: OpenSources, now: Date): Promise<number> {
  const issued = today(now),
    done = await db.withContext({ kind: 'service' }, q =>
      q.query('SELECT 1 FROM forecast_records WHERE issued_on = $1 LIMIT 1', [issued]),
    );
  if (done.rows.length) return 0;
  const f = await src.stationForecast();
  if (f.stale || today(new Date(f.fetchedAt)) !== issued) return 0; // an old forecast must never be stored as a new one
  const rows = f.data.flatMap(s =>
    s.days
      .map(d => ({ ...d, lead: (Date.parse(d.day) - Date.parse(issued)) / 86_400_000 }))
      .filter(d => d.lead >= 1 && d.lead <= 7)
      .map(d => [issued, s.station, d.day, METHOD, d.rainMm, d.maxC]),
  );
  await db.withContext({ kind: 'service' }, q =>
    q.query(
      `INSERT INTO forecast_records (issued_on, station, valid_on, method, rain_mm, max_c)
       SELECT * FROM jsonb_to_recordset($1::jsonb) AS x(issued_on date, station text, valid_on date, method text, rain_mm real, max_c real) ON CONFLICT DO NOTHING`,
      [
        JSON.stringify(
          rows.map(r => ({
            issued_on: r[0],
            station: r[1],
            valid_on: r[2],
            method: r[3],
            rain_mm: r[4],
            max_c: r[5],
          })),
        ),
      ],
    ),
  );
  const seen = await src.stationReadings(plus(issued, -40), issued).catch(() => null);
  if (seen && !seen.stale)
    await db.withContext({ kind: 'service' }, q =>
      q.query(
        `UPDATE forecast_records f SET seen_rain_mm = x.rain, seen_max_c = x.max, seen_at = now()
         FROM jsonb_to_recordset($1::jsonb) AS x(station text, day date, rain real, max real)
         WHERE f.station = x.station AND f.valid_on = x.day AND (f.seen_rain_mm IS DISTINCT FROM x.rain OR f.seen_max_c IS DISTINCT FROM x.max)`,
        [JSON.stringify(seen.data)],
      ),
    );
  return rows.length;
}
export async function forecastRecord(db: Db): Promise<ForecastRow[]> {
  const r = await db.withContext({ kind: 'service' }, q =>
    q.query(
      `SELECT issued_on AS "issuedOn", station, valid_on AS "validOn", round(rain_mm::numeric, 1)::float AS "rainMm", round(max_c::numeric, 1)::float AS "maxC",
              seen_rain_mm AS "seenRainMm", seen_max_c AS "seenMaxC"
       FROM forecast_records WHERE valid_on > current_date - 60 ORDER BY valid_on DESC, issued_on DESC, station LIMIT 4000`,
    ),
  );
  return r.rows;
}
