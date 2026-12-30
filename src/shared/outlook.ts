import { MODELS } from './chances.js';
import { TOWNS } from './places.js';
import { heatBand, heatIndexC } from './weather.js';
import skill from './forecast-skill.json' with { type: 'json' };

/** Asking Open-Meteo and reading its answer: the same on the server and, when the server is refused, in the browser. */
const near = (n: number) => Math.round(n * 20) / 20; // about 5 km, so nobody's exact position is passed on
const Z = 'timezone=Asia%2FKolkata',
  CUR =
    'temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m';
/** One stored forecast, with what was measured later. */
export interface ForecastRow {
  /** Made of the method, the day it was made, the station and the day it is for: never two alike. */
  id: string;
  issuedOn: string;
  issuedAt: string;
  station: string;
  validOn: string;
  leadDays: number;
  method: string;
  rainMm: number | null;
  maxC: number | null;
  rainChance: number | null;
  stormChance: number | null;
  seenRainMm: number | null;
  seenAreaRainMm: number | null;
  seenMaxC: number | null;
  seenStorm: boolean | null;
  /** missing: 15 days after the day still nothing was published. */
  status: 'pending' | 'evaluated' | 'missing';
}
type Stored = Pick<ForecastRow, 'rainMm' | 'maxC' | 'seenRainMm' | 'seenAreaRainMm' | 'seenMaxC'> &
  Partial<Pick<ForecastRow, 'rainChance' | 'issuedAt' | 'validOn' | 'issuedOn' | 'station'>>;
/** Heavy station-days that must have come before the record may be judged on heavy rain. A round number: with fewer, one storm decides the result. */
export const ENOUGH_HEAVY = 10;
/** The rain day of a date ends at 08:30 in India on it, so it began 24 hours earlier: 03:00 UTC the day before. */
export const savedLate = (r: Pick<Stored, 'issuedAt' | 'validOn'>) =>
  Boolean(
    r.issuedAt && r.validOn && Date.parse(r.issuedAt) > Date.parse(`${r.validOn}T03:00:00Z`) - 86_400_000,
  );
/** Rain measured on the day: the gauge map of the area where it exists, else the station. */
export const seenRain = (r: Pick<ForecastRow, 'seenRainMm' | 'seenAreaRainMm'>) =>
  r.seenAreaRainMm ?? r.seenRainMm;
/** Stored forecasts of one method against later measurements. Rain days are judged at 64.5 mm, the Indian mark for heavy rain. */
export function score(rows: Stored[]) {
  const heat = rows.filter(r => r.maxC !== null && r.seenMaxC !== null),
    rain = rows
      .filter(r => !savedLate(r)) // a forecast saved after its rain had started is kept, but not scored
      .map(r => [r.rainMm, seenRain(r)] as const)
      .filter((x): x is readonly [number, number] => x[0] !== null && x[1] !== null),
    odds = rows.filter(r => r.rainChance != null && seenRain(r) !== null && !savedLate(r)),
    heavy = odds.filter(r => seenRain(r)! >= HEAVY_MM).length,
    // the same reading said again: what the thermometer showed on the day before the forecast was made
    last = new Map(rows.map(r => [`${r.station} ${r.validOn}`, r.seenMaxC])),
    before = (r: Stored) =>
      r.issuedOn && r.station
        ? (last.get(
            `${r.station} ${new Date(Date.parse(r.issuedOn) - 86_400_000).toISOString().slice(0, 10)}`,
          ) ?? null)
        : null,
    both = heat.filter(r => before(r) !== null),
    mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null),
    n = (a: boolean, b: boolean) => rain.filter(([f, s]) => f >= 64.5 === a && s >= 64.5 === b).length;
  return {
    compared: rows.filter(
      r => (r.rainMm !== null && seenRain(r) !== null) || (r.maxC !== null && r.seenMaxC !== null),
    ).length,
    heat: {
      n: heat.length,
      mae: mean(heat.map(r => Math.abs(r.maxC! - r.seenMaxC!))),
      /** Beside "the last reading again", on the same pairs only. */
      base: {
        n: both.length,
        mae: mean(both.map(r => Math.abs(r.maxC! - r.seenMaxC!))),
        same: mean(both.map(r => Math.abs(before(r)! - r.seenMaxC!))),
      },
    },
    rain: { n: rain.length, hit: n(true, true), miss: n(false, true), false: n(true, false) },
    /** Brier score of the heavy rain chance. On dry days alone it is near 0 whatever the skill, so it may be shown only with `enough`. */
    chance: {
      n: odds.length,
      heavy,
      enough: heavy >= ENOUGH_HEAVY,
      brier: odds.length
        ? odds.reduce((a, r) => a + (r.rainChance! - +(seenRain(r)! >= 64.5)) ** 2, 0) / odds.length
        : null,
    },
  };
}
export const FORECAST = 'https://api.open-meteo.com/v1/forecast';
type Vals = (number | null)[];
export const placeUrl = (lat: number, lng: number) =>
  `${FORECAST}?latitude=${near(lat)}&longitude=${near(lng)}&current=${CUR}&hourly=temperature_2m,relative_humidity_2m,precipitation,precipitation_probability,wind_speed_10m,wind_gusts_10m,pressure_msl&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_gusts_10m_max,wind_direction_10m_dominant&past_days=2&forecast_days=7&${Z}`;
/** Hourly rain of three weather models, for one place or several. */
export const rainUrl = (at: { lat: number; lng: number }[]) =>
  `${FORECAST}?latitude=${at.map(p => near(p.lat)).join(',')}&longitude=${at.map(p => near(p.lng)).join(',')}&hourly=precipitation&models=${MODELS.join(',')}&past_days=1&forecast_days=7&${Z}`;
export const stateUrl = () =>
  `${FORECAST}?latitude=${TOWNS.map(t => t[1]).join(',')}&longitude=${TOWNS.map(t => t[2]).join(',')}&current=${CUR}&daily=precipitation_sum,temperature_2m_max,wind_gusts_10m_max&forecast_days=3&${Z}`;
const current = (x: any) => {
  const h =
    x.temperature_2m == null || x.relative_humidity_2m == null
      ? null
      : heatIndexC(x.temperature_2m, x.relative_humidity_2m);
  return {
    time: x.time as string,
    temperatureC: x.temperature_2m as number,
    humidityPct: x.relative_humidity_2m as number,
    feelsLikeC: x.apparent_temperature as number,
    heatIndexC: h,
    heatBand: h === null ? null : heatBand(h),
    rainMm: x.precipitation as number,
    code: x.weather_code as number,
    cloudPct: x.cloud_cover as number,
    pressureHpa: x.pressure_msl as number,
    windKmh: x.wind_speed_10m as number,
    windFromDeg: x.wind_direction_10m as number,
    gustKmh: x.wind_gusts_10m as number,
  };
};
export const readPlace = (x: any) => ({
  lat: x.latitude as number,
  lng: x.longitude as number,
  elevationM: x.elevation as number,
  current: current(x.current),
  hourly: x.hourly as { time: string[] } & Record<
    | 'temperature_2m'
    | 'relative_humidity_2m'
    | 'precipitation'
    | 'precipitation_probability'
    | 'wind_speed_10m'
    | 'wind_gusts_10m'
    | 'pressure_msl',
    Vals
  >,
  daily: x.daily as { time: string[]; weather_code?: Vals } & Record<
    | 'temperature_2m_max'
    | 'temperature_2m_min'
    | 'precipitation_sum'
    | 'precipitation_probability_max'
    | 'wind_gusts_10m_max',
    Vals
  >,
});
export type PlaceForecast = ReturnType<typeof readPlace>;
export const readState = (x: any) =>
  (x as any[]).map((r, i) => ({
    name: TOWNS[i][0],
    lat: TOWNS[i][1],
    lng: TOWNS[i][2],
    ...current(r.current),
    days: (r.daily.time as string[]).map((t, k) => ({
      day: t,
      rainMm: r.daily.precipitation_sum[k] as number | null,
      maxC: r.daily.temperature_2m_max[k] as number | null,
      gustKmh: r.daily.wind_gusts_10m_max[k] as number | null,
    })),
  }));

/** What our test of these forecasts found; written by scripts/science/forecast. */
export const SKILL = skill;
/** Weather stations whose readings NOAA publishes (GHCN-Daily). Forecasts are stored for them and later compared. */
export const STATIONS: { id: string; name: string; lat: number; lng: number; airport: string | null }[] =
  skill.stations;
export const METHOD = 'open-meteo-best';
const HEAVY_MM = 64.5; // India Meteorological Department: heavy rain is 64.5 mm or more in a day

/** The date and hour in India now, written like Open-Meteo writes them: 2026-12-27T14. */
export const indiaHour = (at = new Date()) =>
  new Date(at.getTime() + 5.5 * 3_600_000).toISOString().slice(0, 13);
/**
 * Whether a forecast still covers the present, whenever it was fetched: its "now" values are at most six hours old and its hours and days reach today.
 */
export function covers(
  f: { current: { time: string }; hourly: { time: string[] }; daily: { time: string[] } },
  at = new Date(),
) {
  const hour = indiaHour(at);
  return (
    at.getTime() - Date.parse(`${f.current.time}+05:30`) <= 6 * 3_600_000 &&
    (f.hourly.time.at(-1) ?? '') >= hour &&
    (f.daily.time.at(-1) ?? '') >= hour.slice(0, 10)
  );
}
export type Level = 0 | 1 | 2 | 3;
/** From 35 mm on the page says watch, because the model usually shows too little; high and very high follow the IMD classes for heavy and very heavy rain. */
export const rainLevel = (mm: number): Level => (mm >= 115.6 ? 3 : mm >= HEAVY_MM ? 2 : mm >= 35 ? 1 : 0);
/** What the next days hold at a place. Null means that the source gave no value; it never means "no danger". */
export function outlook(f: PlaceForecast, at = new Date()) {
  const D = f.daily,
    hour = indiaHour(at),
    now = hour.slice(0, 10),
    first = D.time.findIndex(d => d >= now),
    from = first < 0 ? D.time.length : first; // a forecast that has run out says nothing
  const top = (v: Vals | undefined) => {
    let i = -1;
    for (let k = from; k < D.time.length; k++) if (v?.[k] != null && (i < 0 || v[k]! > v[i]!)) i = k;
    return i < 0 ? null : { day: D.time[i], value: v![i]!, lead: i - from };
  };
  const rain = top(D.precipitation_sum),
    hot = top(D.temperature_2m_max),
    gust = top(D.wind_gusts_10m_max);
  // The hottest hour as it feels, from temperature and humidity of the same hour.
  let feels: { at: string; value: number } | null = null,
    dry: { at: string; rh: number; wind: number; temp: number } | null = null;
  f.hourly.time.forEach((t, i) => {
    const T = f.hourly.temperature_2m[i],
      rh = f.hourly.relative_humidity_2m[i],
      w = f.hourly.wind_speed_10m[i];
    if (t < hour || T == null || rh == null) return;
    const h = heatIndexC(T, rh);
    if (!feels || h > feels.value) feels = { at: t, value: h };
    if (w != null && (!dry || rh < dry.rh)) dry = { at: t, rh, wind: w, temp: T };
  });
  let before = 0;
  for (let i = Math.max(0, from - 2); i < from; i++) before += D.precipitation_sum[i] ?? 0;
  const next3 = D.precipitation_sum.slice(from, from + 3),
    storm = D.time.find((_, i) => i >= from && (D.weather_code?.[i] ?? 0) >= 95) ?? null,
    known = D.weather_code !== undefined;
  return {
    today: now,
    rain: rain && {
      ...rain,
      level: rainLevel(rain.value),
      next3: next3.some(v => v == null) ? null : Math.round(next3.reduce((x: number, v) => x + v!, 0)),
      before: Math.round(before),
    },
    heat: hot && {
      ...hot,
      feels: feels as { at: string; value: number } | null,
      // IMD looks at 40 °C on the plains and 37 °C on the coast, together with the difference from normal, which is not known here.
      level: (hot.value >= 45 ? 3 : hot.value >= 42 ? 2 : hot.value >= 39 ? 1 : 0) as Level,
    },
    wind: gust && {
      ...gust,
      level: (gust.value >= 118 ? 3 : gust.value >= 89 ? 2 : gust.value >= 62 ? 1 : 0) as Level,
    },
    storm: known ? { day: storm } : null,
    fire: dry as { at: string; rh: number; wind: number; temp: number } | null,
  };
}
