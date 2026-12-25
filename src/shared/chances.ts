import skill from './forecast-skill.json' with { type: 'json' };

/** Chances calculated from the NOAA forecast. The numbers were fitted and tested by scripts/science/forecast; only days that passed the test are given. */
const S = skill as any;
export const CHANCE_METHOD = 'resqnet-gfs-1';
export const RAIN_LEADS = [1, 2, 3],
  STORM_LEADS = [1, 3];
/** Boxes of about 65 km around forests, in the order used when the fire numbers were fitted. */
export const FORESTS: { name: string; lat: number; lng: number }[] = [
  { name: 'Mudumalai', lat: 11.6, lng: 76.6 },
  { name: 'Sathyamangalam', lat: 11.6, lng: 77.2 },
  { name: 'Kodaikanal', lat: 10.3, lng: 77.5 },
  { name: 'Meghamalai', lat: 9.7, lng: 77.3 },
  { name: 'Javadi Hills', lat: 12.6, lng: 78.8 },
  { name: 'Mundanthurai', lat: 8.7, lng: 77.3 },
  { name: 'Kolli Hills', lat: 11.3, lng: 78.4 },
  { name: 'Dharmapuri', lat: 12.2, lng: 77.8 },
];
export const FOREST_HALF_DEG = 0.3;
const DAY = 86_400_000,
  utc = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const plusDays = (d: string, n: number) => new Date(utc(d) + n * DAY).toISOString().slice(0, 10);
const season = (day: string) => {
  const n = Math.round((utc(day) - utc(`${day.slice(0, 4)}-01-01`)) / DAY) + 1,
    a = (2 * Math.PI * n) / 365;
  return [Math.sin(a), Math.cos(a), Math.sin(2 * a), Math.cos(2 * a)];
};
const dot = (a: number[], b: number[]) => a.reduce((x, y, i) => x + y * b[i], 0),
  logistic = (z: number) => 1 / (1 + Math.exp(-z)),
  chance = (m: { coef: number[]; intercept: number }, x: number[]) => {
    const p = logistic(m.intercept + dot(m.coef, x));
    return Number.isFinite(p) ? Math.round(p * 1000) / 1000 : null;
  };
/** Chance that 64.5 mm or more falls over the square of about 50 km around the station. */
export const rainChance = (lead: number, mm: number, day: string) =>
  RAIN_LEADS.includes(lead) ? chance(S.rain[lead], [Math.sqrt(mm), ...season(day)]) : null;
/** Chance that the airport reports thunder. The test covers airports only. */
export const stormChance = (lead: number, mm: number, cape: number, day: string) =>
  STORM_LEADS.includes(lead) ? chance(S.storm[lead], [Math.sqrt(mm), ...season(day), Math.sqrt(cape)]) : null;
/** Highest temperature after the station's own correction. An airport also needs its last full day of reports (two days before the first forecast day at the latest). */
export function heatC(
  station: string,
  lead: number,
  modelC: number,
  last: { day: string; maxC: number } | null,
  day: string,
) {
  const s = S.stations.find((x: any) => x.id === station),
    c: number[] | undefined = s?.heat[lead];
  if (!c) return null;
  const usual = (d: string) => dot(s.clim, [1, ...season(d)]),
    x = [modelC + s.offsetC - usual(day)];
  if (s.airport) {
    if (!last) return null;
    x.push(last.maxC - usual(day));
  }
  const v = usual(day) + c[0] + dot(c.slice(1), x);
  return Number.isFinite(v) ? Math.round(v * 10) / 10 : null;
}
/** Chance of five or more satellite heat detections in the box on `day`, from the days before it only. `weather` ends six days earlier. */
export function fireChance(
  forest: number,
  day: string,
  weather: { rain: number[]; humidity: number[]; maxC: number[]; windKmh: number[] },
  seen: { week: number; yesterday: number },
) {
  const { rain, humidity, maxC, windKmh } = weather,
    F = S.fire,
    all = [...rain, ...humidity.slice(-7), ...maxC.slice(-7), ...windKmh.slice(-7)];
  if (rain.length !== 30 || humidity.length < 7 || all.some(v => v == null || !Number.isFinite(v)))
    return null;
  const sum = (v: number[]) => v.reduce((a, b) => a + b, 0),
    mean7 = (v: number[]) => sum(v.slice(-7)) / 7,
    k = (utc(day) - utc('2019-01-01')) / DAY,
    a = (2 * Math.PI * k) / 365.25,
    x = [
      Math.sqrt(sum(rain)),
      Math.sqrt(sum(rain.slice(-7))),
      mean7(humidity),
      mean7(maxC),
      mean7(windKmh),
      Math.log1p(seen.week),
      Math.log1p(seen.yesterday),
      Math.sin(a),
      Math.cos(a),
      ...FORESTS.map((_, i) => (i === forest ? 1 : 0)),
    ];
  return chance(
    F,
    x.map((v, i) => (v - F.mean[i]) / F.sd[i]),
  );
}
export interface StationChances {
  station: string;
  day: string;
  lead: number;
  rainMm: number;
  maxC: number | null;
  rainChance: number | null;
  stormChance: number | null;
}
