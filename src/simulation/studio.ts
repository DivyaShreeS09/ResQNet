import type { TwinData } from '../shared/twin.js';
import {
  POND_M,
  type SensorSeries,
  type StudioInput,
  type StudioResult,
  type Tile,
} from '../shared/studio.js';
import { PLACES } from '../shared/cascade.js';
import { metres, spreadFromSea } from './twin.js';
import { cellAt, crossings, pond, TILE } from './water.js';

const cellKm2 = (d: TwinData, i: number) =>
  (d.stepDeg * 111.195) ** 2 *
  Math.cos(((d.north - (Math.floor(i / d.width) + 0.5) * d.stepDeg) * Math.PI) / 180);
function tiles(d: TwinData, sea: Uint8Array, depth: Float32Array): { list: Tile[]; km2: number } {
  const tw = Math.ceil(d.width / TILE),
    sum = new Map<number, { land: number; wet: number; m: number }>();
  let km2 = 0;
  for (let i = 0; i < depth.length; i++) {
    if (sea[i]) continue;
    const k = Math.floor(Math.floor(i / d.width) / TILE) * tw + Math.floor((i % d.width) / TILE),
      t = sum.get(k) ?? { land: 0, wet: 0, m: 0 };
    t.land++;
    if (depth[i] >= POND_M) {
      t.wet++;
      t.m += depth[i];
      km2 += cellKm2(d, i);
    }
    sum.set(k, t);
  }
  return {
    km2: Math.round(km2 * 10) / 10,
    list: [...sum]
      .filter(([, t]) => t.wet)
      .map(([k, t]) => ({
        lat: d.north - (Math.floor(k / tw) + 0.5) * TILE * d.stepDeg,
        lng: d.west + ((k % tw) + 0.5) * TILE * d.stepDeg,
        share: Math.round((100 * t.wet) / t.land) / 100,
        meanM: Math.round((10 * t.m) / t.wet) / 10,
      })),
  };
}
/** Where modelled rain water would collect over the hours chosen, and which mapped things stand there. No depth, casualty or damage figure is claimed. */
export function runStudio(d: TwinData, s: StudioInput): StudioResult {
  const { sea } = spreadFromSea(d, 0),
    end = s.hours * 60,
    mins = [...new Set([15, 30, 60, 120, end])].filter(m => m <= end).sort((a, b) => a - b);
  let depth = new Float32Array();
  const steps = mins.map(min => {
      depth = pond(d, sea, s, min / 60) as Float32Array<ArrayBuffer>;
      const t = tiles(d, sea, depth);
      return { min, km2: t.km2, tiles: t.list };
    }),
    wet = (lat: number, lng: number) => {
      const i = cellAt(d, lat, lng);
      return i >= 0 && depth[i] >= POND_M;
    };
  const last = steps.at(-1)!,
    km = new Map<string, { name: string; c: string; km: number }>();
  for (const r of d.roads)
    if (r.n)
      for (let i = 1; i < r.line.length; i++) {
        const [ax, ay] = r.line[i - 1],
          [bx, by] = r.line[i];
        if (wet((ay + by) / 2, (ax + bx) / 2)) {
          const e = km.get(r.n) ?? { name: r.n, c: r.c, km: 0 };
          e.km += metres(ay, ax, by, bx) / 1000;
          km.set(r.n, e);
        }
      }
  const places = d.places
      .filter(p => wet(p.lat, p.lng))
      .map(p => ({ kind: p.kind, name: p.name, lat: p.lat, lng: p.lng })),
    placeTotals: Record<string, number> = {};
  places.forEach(p => {
    placeTotals[p.kind] = (placeTotals[p.kind] ?? 0) + 1;
  });
  const near = (kind: string, t: { lat: number; lng: number }) => {
    const x = d.places
      .filter(p => p.kind === kind && !wet(p.lat, p.lng))
      .map(p => ({ name: p.name, km: Math.round(metres(t.lat, t.lng, p.lat, p.lng) / 100) / 10 }))
      .sort((a, b) => a.km - b.km)[0];
    return x ?? null;
  };
  const picked: Tile[] = [];
  for (const t of [...last.tiles].sort((a, b) => b.share * b.meanM - a.share * a.meanM)) {
    if (picked.length >= 4) break;
    if (picked.every(p => metres(p.lat, p.lng, t.lat, t.lng) > 3000)) picked.push(t);
  }
  let land = 0;
  for (let i = 0; i < sea.length; i++) if (!sea[i]) land += cellKm2(d, i);
  return {
    tileDeg: TILE * d.stepDeg,
    steps,
    excessMm: Math.round(Math.max(0, s.rainMmHr - s.drainMmHr * (1 - s.blockagePct / 100)) * s.hours),
    km2: last.km2,
    squares: last.tiles.filter(t => t.share >= 0.1).length,
    landKm2: Math.round(land),
    roads: [...km.values()]
      .sort((a, b) => b.km - a.km)
      .slice(0, 8)
      .map(r => ({ ...r, km: Math.round(r.km * 10) / 10 })),
    bridges: s.bridges === 'open' ? [] : crossings(d).map(({ name, lat, lng }) => ({ name, lat, lng })),
    places: places.slice(0, 200),
    placeTotals,
    standby: picked.map(t => ({
      lat: t.lat,
      lng: t.lng,
      km2: Math.round(t.share * 12.1) / 10,
      station: near('fire_station', t),
      hospital: near('hospital', t),
    })),
  };
}
/** What depth sensors at four well-known places would report in the scenario: the modelled depth, averaged over the 300 m around. Made by the model above; no device exists. */
export function virtualSensors(d: TwinData, s: StudioInput): SensorSeries[] {
  const { sea } = spreadFromSea(d, 0),
    mins = Array.from({ length: 13 }, (_, i) => Math.round(i * s.hours * 5)),
    runs = mins.map(m => (m ? pond(d, sea, s, m / 60) : null));
  return PLACES.map((p, k) => {
    const mid = cellAt(d, p.lat, p.lng),
      around: number[] = [];
    for (let y = -3; y <= 3; y++)
      for (let x = -3; x <= 3; x++) {
        const i = mid + y * d.width + x;
        if (i >= 0 && i < d.grid.length && !sea[i]) around.push(i);
      }
    return {
      id: `SIM-${k + 1}`,
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      groundM: d.grid[mid] / 10,
      readings: mins.map((min, i) => ({
        min,
        depthM:
          Math.round(
            (around.reduce((a, c) => a + (runs[i]?.[c] ?? 0), 0) / Math.max(1, around.length)) * 100,
          ) / 100,
      })),
    };
  });
}
