import { z } from 'zod';
import { TOWNS } from './places.js';

/** Heat index in °C from air temperature and humidity: the US National Weather Service regression (Rothfusz, 1990) with its published adjustments. */
export function heatIndexC(tC: number, rh: number): number {
  const T = (tC * 9) / 5 + 32,
    simple = 0.5 * (T + 61 + (T - 68) * 1.2 + rh * 0.094);
  let h = (simple + T) / 2;
  if (h >= 80) {
    h =
      -42.379 +
      2.04901523 * T +
      10.14333127 * rh -
      0.22475541 * T * rh -
      0.00683783 * T * T -
      0.05481717 * rh * rh +
      0.00122874 * T * T * rh +
      0.00085282 * T * rh * rh -
      0.00000199 * T * T * rh * rh;
    if (rh < 13 && T >= 80 && T <= 112) h -= ((13 - rh) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
    else if (rh > 85 && T >= 80 && T <= 87) h += ((rh - 85) / 10) * ((87 - T) / 5);
  }
  return Math.round(((h - 32) * 50) / 9) / 10;
}
export type HeatBand = 'none' | 'caution' | 'extreme_caution' | 'danger' | 'extreme_danger';
/** Bands published by the US National Weather Service. They are not IMD heat-wave criteria. */
export const heatBand = (h: number): HeatBand =>
  h >= 51.7
    ? 'extreme_danger'
    : h >= 39.4
      ? 'danger'
      : h >= 32.2
        ? 'extreme_caution'
        : h >= 26.7
          ? 'caution'
          : 'none';
/** Share of past values that lie below `x`, 0 to 100. Ties count half. */
export const percentileOf = (x: number, past: number[]) =>
  past.length
    ? Math.round(
        (100 * (past.filter(p => p < x).length + past.filter(p => p === x).length / 2)) / past.length,
      )
    : null;

/** A recorded storm moved and made stronger or weaker by a person, with a simple wind ring around its centre. An exercise, never a forecast. */
export const cycloneSchema = z
  .object({
    sid: z.string().regex(/^[A-Z0-9]{13}$/),
    eastKm: z.number().min(-600).max(600),
    northKm: z.number().min(-600).max(600),
    strengthPct: z.number().min(50).max(200),
    radiusKm: z.number().min(10).max(120),
  })
  .strict();
export type CycloneInput = z.infer<typeof cycloneSchema>;
export interface Fix {
  at: string;
  lat: number;
  lng: number;
  windKmh: number;
}
export interface TownWind {
  name: string;
  lat: number;
  lng: number;
  maxKmh: number;
  at: string | null;
  galeHours: number;
  nearestKm: number;
}
export const GALE = 62;
export const CYCLONE_ASSUMPTIONS = [
  'The path is a storm that really happened, moved by the distance you choose. Real storms change their path and strength when moved.',
  'Wind rises evenly to the ring of strongest wind and falls with distance to the power 0.52 outside it (a modified Rankine vortex). Hills, buildings and the slowing over land are ignored.',
  'Compared with 48 storms of the North Indian Ocean since 2018, the ring of gale-force wind drawn here is usually about 16% too small, and off by about 38 km.',
  'The recorded wind is an average over three or ten minutes, depending on the agency. Gusts are stronger.',
  'Rain, waves and storm surge are not worked out here.',
] as const;
/** Straight-line distance. */
export const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot(
    (a.lat - b.lat) * 111.2,
    (a.lng - b.lng) * 111.2 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180),
  );
/** How fast wind falls with distance. 0.52 fits the measured gale radius of storms before 2018 best and was then checked on later ones (scripts/evaluation/simulation-validation.mts). */
export const DECAY = 0.52;
export const windAt = (f: Fix, p: { lat: number; lng: number }, radiusKm: number) => {
  const r = km(f, p);
  return f.windKmh * (r <= radiusKm ? r / radiusKm : (radiusKm / r) ** DECAY);
};
/** Moves a track, then fills it in to one point an hour. */
export function moveTrack(
  t: { at: string; lat: number; lng: number; kt: number | null }[],
  s: Omit<CycloneInput, 'sid'>,
): Fix[] {
  const p = t
      .filter(x => x.kt !== null)
      .map(x => ({
        ms: Date.parse(x.at),
        lat: x.lat + s.northKm / 111.2,
        lng: x.lng + s.eastKm / (111.2 * Math.cos((x.lat * Math.PI) / 180)),
        w: (x.kt! * 1.852 * s.strengthPct) / 100,
      })),
    out: Fix[] = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i],
      b = p[i + 1],
      n = b ? Math.max(1, Math.round((b.ms - a.ms) / 3_600_000)) : 1;
    for (let k = 0; k < n; k++) {
      const f = b ? k / n : 0,
        m = (x: number, y: number) => x + (y - x) * f;
      out.push({
        at: new Date(a.ms + k * 3_600_000).toISOString(),
        lat: b ? m(a.lat, b.lat) : a.lat,
        lng: b ? m(a.lng, b.lng) : a.lng,
        windKmh: b ? m(a.w, b.w) : a.w,
      });
    }
  }
  return out;
}
export function townWinds(track: Fix[], radiusKm: number): TownWind[] {
  return TOWNS.map(([name, lat, lng]) => {
    let max = 0,
      at: string | null = null,
      gale = 0,
      near = Infinity;
    for (const f of track) {
      const w = windAt(f, { lat, lng }, radiusKm);
      if (w > max) {
        max = w;
        at = f.at;
      }
      if (w >= GALE) gale++;
      near = Math.min(near, km(f, { lat, lng }));
    }
    return { name, lat, lng, maxKmh: Math.round(max), at, galeHours: gale, nearestKm: Math.round(near) };
  }).sort((a, b) => b.maxKmh - a.maxKmh);
}
