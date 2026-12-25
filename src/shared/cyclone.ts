import { z } from 'zod';
import { TOWNS } from './towns.js';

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
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.hypot(
    (a.lat - b.lat) * 111.2,
    (a.lng - b.lng) * 111.2 * Math.cos((((a.lat + b.lat) / 2) * Math.PI) / 180),
  );
/** How fast wind falls with distance. 0.52 fits the measured gale radius of storms before 2018 best and was then checked on later ones (scripts/science/simulation-validation.mts). */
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
