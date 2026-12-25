import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { PMTiles, type Source } from 'pmtiles';

/** The street map of Tamil Nadu: one file made with Planetiler from OpenStreetMap (docs/DATA.md). Null when it is not installed. */
export function createTiles(dir: string | undefined) {
  let open: Promise<PMTiles | null> | null = null;
  const file = () => (open ??= (async () => { if (!dir) return null; const name = path.join(dir, 'tamilnadu-osm.pmtiles'); try { const f = await fs.open(name, 'r'); const source: Source = { getKey: () => name, getBytes: async (offset, length) => { const b = new Uint8Array(length), { bytesRead } = await f.read(b, 0, length, offset); return { data: b.buffer.slice(0, bytesRead) as ArrayBuffer }; } }; const p = new PMTiles(source); await p.getHeader(); return p; } catch { return null; } })());
  return {
    async info() { const p = await file(); if (!p) return null; const h = await p.getHeader(), m = await p.getMetadata() as Record<string, unknown>; return { minZoom: h.minZoom, maxZoom: h.maxZoom, bounds: [h.minLon, h.minLat, h.maxLon, h.maxLat], dataTime: (m['planetiler:osm:osmosisreplicationtime'] as string | undefined) ?? null, attribution: '© OpenMapTiles © OpenStreetMap contributors (ODbL)' }; },
    async tile(z: number, x: number, y: number) { const p = await file(); if (!p) return null; const t = await p.getZxy(z, x, y); if (!t) return Buffer.alloc(0); const b = Buffer.from(t.data); return b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b; },
  };
}
