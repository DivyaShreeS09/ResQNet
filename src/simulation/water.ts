import type { TwinData } from '../shared/simulation.js';
import { cellAt } from '../shared/places.js';
export { cellAt };

export const TILE = 10; // cells along one side of a square, about 1.1 km
export interface Rain {
  rainMmHr: number;
  releaseM3s: number;
  blockagePct: number;
  highTide: boolean;
  drainMmHr: number;
  channelM3s: number;
}

/** The level water reaches when a volume (mean depth over all cells) fills the lowest ground first. Exact, by sorted prefix sums. */
export function fillLevel(heights: number[], meanDepth: number): number {
  const z = [...heights].sort((a, b) => a - b),
    volume = meanDepth * z.length;
  let sum = 0;
  for (let i = 0; i < z.length; i++) {
    sum += z[i];
    const level = (volume + sum) / (i + 1);
    if (i === z.length - 1 || level <= z[i + 1]) return level;
  }
  return -Infinity;
}
/** Depth of modelled rain water per cell after `hours`. Rain the drains cannot carry fills each square from its lowest ground. Heights are surface heights, so this shows where to look, not what will happen. */
export function pond(d: TwinData, sea: Uint8Array, r: Rain, hours: number): Float32Array {
  const depth = new Float32Array(d.width * d.height),
    tw = Math.ceil(d.width / TILE),
    river = new Set<number>();
  for (const line of d.adyar ?? [])
    for (const [lng, lat] of line) {
      const i = cellAt(d, lat, lng);
      if (i >= 0)
        river.add(Math.floor(Math.floor(i / d.width) / TILE) * tw + Math.floor((i % d.width) / TILE));
    }
  const cellM2 =
    (d.stepDeg * 111_195) ** 2 * Math.cos(((d.north - (d.height * d.stepDeg) / 2) * Math.PI) / 180);
  const spill = river.size
    ? (Math.max(0, r.releaseM3s - r.channelM3s) * 3600 * hours) / (river.size * TILE * TILE * cellM2)
    : 0;
  for (let ty = 0; ty * TILE < d.height; ty++)
    for (let tx = 0; tx < tw; tx++) {
      const cells: number[] = [];
      for (let y = ty * TILE; y < Math.min(d.height, (ty + 1) * TILE); y++)
        for (let x = tx * TILE; x < Math.min(d.width, (tx + 1) * TILE); x++) {
          const i = y * d.width + x;
          if (!sea[i]) cells.push(i);
        }
      if (!cells.length) continue;
      const z = cells.map(i => d.grid[i] / 10),
        mean = z.reduce((a, b) => a + b, 0) / z.length;
      const drain = r.highTide && mean <= 3 ? 0 : r.drainMmHr * (1 - r.blockagePct / 100),
        add = (Math.max(0, r.rainMmHr - drain) * hours) / 1000 + (river.has(ty * tw + tx) ? spill : 0);
      if (add <= 0) continue;
      const level = fillLevel(z, add);
      cells.forEach((i, k) => {
        if (level > z[k]) depth[i] = level - z[k];
      });
    }
  return depth;
}
/** Named main roads that cross the Adyar on the map. */
export function crossings(d: TwinData): { name: string; c: string; lat: number; lng: number }[] {
  const out = new Map<string, { name: string; c: string; lat: number; lng: number }>(),
    river = (d.adyar ?? []).flatMap(l => l.slice(1).map((p, i) => [l[i], p] as const));
  if (!river.length) return [];
  const xs = river.flatMap(s => [s[0][0], s[1][0]]),
    ys = river.flatMap(s => [s[0][1], s[1][1]]),
    box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const side = (a: readonly number[], b: readonly number[], p: readonly number[]) =>
    Math.sign((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]));
  for (const r of d.roads)
    if (r.n && !out.has(r.n))
      for (let i = 1; i < r.line.length; i++) {
        const a = r.line[i - 1],
          b = r.line[i];
        if (
          Math.max(a[0], b[0]) < box[0] ||
          Math.min(a[0], b[0]) > box[2] ||
          Math.max(a[1], b[1]) < box[1] ||
          Math.min(a[1], b[1]) > box[3]
        )
          continue;
        if (river.some(([p, q]) => side(a, b, p) !== side(a, b, q) && side(p, q, a) !== side(p, q, b))) {
          out.set(r.n, { name: r.n, c: r.c, lat: (a[1] + b[1]) / 2, lng: (a[0] + b[0]) / 2 });
          break;
        }
      }
  return [...out.values()];
}
