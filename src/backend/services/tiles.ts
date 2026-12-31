import fs from 'node:fs/promises';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { PMTiles, type Source } from 'pmtiles';

const NAME = 'tamilnadu-osm.pmtiles';

async function fromDisk(dir: string): Promise<Source> {
  const name = path.join(dir, NAME);
  const file = await fs.open(name, 'r');
  return {
    getKey: () => name,
    getBytes: async (offset, length) => {
      const buffer = new Uint8Array(length);
      const { bytesRead } = await file.read(buffer, 0, length, offset);
      return { data: buffer.buffer.slice(0, bytesRead) };
    },
  };
}

/** Free file hosts limit the size of one file, so the map lies there in equal parts. Only the bytes that are needed are fetched. */
async function fromParts(base: string): Promise<Source> {
  const get = async (url: string, headers = {}) => {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`map_http_${res.status}`);
    return res;
  };
  const { size, partSize } = (await (await get(`${base}/${NAME}.json`)).json()) as {
    size: number;
    partSize: number;
  };
  return {
    getKey: () => base,
    getBytes: async (offset, length) => {
      const end = Math.min(offset + length, size);
      const pieces: Promise<ArrayBuffer>[] = [];
      for (let at = offset; at < end;) {
        const part = Math.floor(at / partSize);
        const stop = Math.min(end, (part + 1) * partSize);
        const from = at - part * partSize;
        const to = stop - part * partSize - 1;
        pieces.push(
          get(`${base}/${NAME}.${part}`, { Range: `bytes=${from}-${to}` }).then(async res => {
            if (res.status !== 206) throw new Error('map_range_ignored');
            return res.arrayBuffer();
          }),
        );
        at = stop;
      }
      return { data: await new Blob(await Promise.all(pieces)).arrayBuffer() };
    },
  };
}

/** The street map of Tamil Nadu: one file made with Planetiler from OpenStreetMap (docs/TECHNICAL.md). Null when it is not installed. */
export function createTiles(dir: string | undefined, url?: string) {
  let opened: Promise<PMTiles | null> | null = null;
  const open = async () => {
    if (!dir && !url) return null;
    try {
      const map = new PMTiles(dir ? await fromDisk(dir) : await fromParts(url!));
      await map.getHeader();
      return map;
    } catch {
      if (url) opened = null; // a file host can be away for a moment; the next request tries again
      return null;
    }
  };
  const map = () => (opened ??= open());
  return {
    async info() {
      const m = await map();
      if (!m) return null;
      const header = await m.getHeader();
      const about = (await m.getMetadata()) as Record<string, unknown>;
      const made = about['planetiler:osm:osmosisreplicationtime'] as string | undefined;
      return {
        minZoom: header.minZoom,
        maxZoom: header.maxZoom,
        bounds: [header.minLon, header.minLat, header.maxLon, header.maxLat],
        dataTime: made && made > '2000' ? made : null, // extracts without a date say 1970
        attribution: '© OpenMapTiles © OpenStreetMap contributors (ODbL)',
      };
    },
    async tile(z: number, x: number, y: number) {
      const m = await map();
      if (!m) return null;
      const found = await m.getZxy(z, x, y);
      if (!found) return Buffer.alloc(0);
      const bytes = Buffer.from(found.data);
      const gzipped = bytes[0] === 0x1f && bytes[1] === 0x8b;
      return gzipped ? gunzipSync(bytes) : bytes;
    },
  };
}
