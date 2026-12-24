import fs from 'node:fs/promises';
import path from 'node:path';
import type { TwinData } from '../../shared/twin.js';

let cached: { dir: string; data: TwinData } | null = null;
/** Terrain, places and roads from BASEMAP_DIR. Null when they are not installed; nothing is substituted. */
export async function loadTwin(): Promise<TwinData | null> {
  const dir = process.env.BASEMAP_DIR; if (!dir) return null; if (cached?.dir === dir) return cached.data;
  try {
    const json = async (n: string) => JSON.parse(await fs.readFile(path.join(dir, `${n}.geojson`), 'utf8'));
    const [t, p, r, b] = await Promise.all([json('terrain'), json('osm-infrastructure'), json('osm-roads'), fs.readFile(path.join(dir, 'terrain-grid.bin'))]);
    const grid = new Int16Array(new Uint8Array(b).buffer); if (grid.length !== t.width * t.height) return null;
    cached = { dir, data: { width: t.width, height: t.height, west: t.west, north: t.north, stepDeg: t.stepDeg, grid,
      places: p.features.map((f: any) => ({ id: f.properties.id, kind: f.properties.k, name: f.properties.n, lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0] })),
      roads: r.features.map((f: any) => ({ c: f.properties.c, line: f.geometry.coordinates })) } };
    return cached.data;
  } catch { return null; }
}
