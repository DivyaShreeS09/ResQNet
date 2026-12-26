import fs from 'node:fs/promises';
import path from 'node:path';
import type { TwinData } from '../../shared/simulation.js';

/** Radar outlines from 2015 painted on a grid of about 22 m, so a road can be compared with them quickly. Undefined when the study is not installed. */
async function radarMask(west: number, north: number, w: number, h: number): Promise<TwinData['radar2015']> {
  const dir = process.env.SCIENCE_DIR;
  if (!dir) return undefined;
  const step = 0.0002,
    width = Math.round(w / step),
    height = Math.round(h / step),
    mask = new Uint8Array(width * height);
  try {
    for (const day of ['2015-11-12', '2015-11-24', '2015-12-06'])
      for (const f of JSON.parse(await fs.readFile(path.join(dir, `s1-${day}-newwater.geojson`), 'utf8'))
        .features)
        for (const poly of f.geometry.type === 'Polygon'
          ? [f.geometry.coordinates]
          : f.geometry.coordinates) {
          await new Promise(setImmediate); // lets waiting requests through between two shapes
          const ring = poly as [number, number][][];
          const ys = ring[0].map(p => (north - p[1]) / step);
          const y0 = Math.max(0, Math.ceil(Math.min(...ys) - 0.5)),
            y1 = Math.min(height - 1, Math.floor(Math.max(...ys) - 0.5));
          for (let y = y0; y <= y1; y++) {
            const la = north - (y + 0.5) * step,
              xs: number[] = [];
            for (const r of ring)
              for (let i = 1; i < r.length; i++) {
                const [ax, ay] = r[i - 1],
                  [bx, by] = r[i];
                if (ay > la !== by > la) xs.push(ax + ((la - ay) / (by - ay)) * (bx - ax));
              }
            xs.sort((a, b) => a - b);
            for (let i = 1; i < xs.length; i += 2)
              mask.fill(
                1,
                y * width + Math.max(0, Math.ceil((xs[i - 1] - west) / step - 0.5)),
                y * width + Math.min(width, Math.max(0, Math.floor((xs[i] - west) / step - 0.5) + 1)),
              );
          }
        }
    return { width, height, stepDeg: step, mask };
  } catch {
    return undefined;
  }
}
let cached: { dir: string; data: Promise<TwinData | null> } | null = null;
/** Terrain, places and roads from BASEMAP_DIR. Null when they are not installed; nothing is substituted. */
export async function loadTwin(): Promise<TwinData | null> {
  const dir = process.env.BASEMAP_DIR;
  if (!dir) return null;
  if (cached?.dir !== dir) {
    const mine = { dir, data: read(dir) }; // kept while it is being read, so ten visitors do not read it ten times
    cached = mine;
    void mine.data.then(d => !d && cached === mine && (cached = null));
  }
  return cached!.data;
}
async function read(dir: string): Promise<TwinData | null> {
  try {
    const json = async (n: string) => JSON.parse(await fs.readFile(path.join(dir, `${n}.geojson`), 'utf8'));
    const some = (n: string) => json(n).catch(() => ({ features: [] }));
    const [t, p, r, b, fp, ww] = await Promise.all([
      json('terrain'),
      json('osm-infrastructure'),
      json('osm-roads'),
      fs.readFile(path.join(dir, 'terrain-grid.bin')),
      some('osm-footprints'),
      some('osm-waterways'),
    ]);
    const grid = new Int16Array(new Uint8Array(b).buffer);
    if (grid.length !== t.width * t.height) return null;
    return {
      width: t.width,
      height: t.height,
      west: t.west,
      north: t.north,
      stepDeg: t.stepDeg,
      grid,
      places: p.features.map((f: any) => ({
        id: f.properties.id,
        kind: f.properties.k,
        name: f.properties.n,
        lat: f.geometry.coordinates[1],
        lng: f.geometry.coordinates[0],
      })),
      roads: r.features.map((f: any) => ({
        c: f.properties.c,
        n: f.properties.n,
        line: f.geometry.coordinates,
      })),
      buildings: fp.features
        .filter((f: any) => ['community_centre', 'school'].includes(f.properties.k) && f.properties.n)
        .map((f: any, i: number) => {
          const ring =
            f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
          return {
            id: `building/${i}`,
            kind: f.properties.k,
            name: f.properties.n,
            lat: ring[0][1],
            lng: ring[0][0],
          };
        }),
      adyar: ww.features
        .filter((f: any) => /^Adyar River/.test(f.properties.n ?? ''))
        .map((f: any) => f.geometry.coordinates),
      radar2015: await radarMask(t.west, t.north, t.width * t.stepDeg, t.height * t.stepDeg),
    };
  } catch {
    return null;
  }
}
