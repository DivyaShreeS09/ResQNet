import { crc32, deflateSync } from 'node:zlib';
import { fromUrl } from 'geotiff';
import { z } from 'zod';
import { log } from '../logger.js';
import { OpenDataError, type OpenCache } from './cache.js';
import { type Scene, type SceneChange, type SceneView, type ViewKey, VIEWS } from '../../shared/satellite.js';

/** Smallest useful PNG writer: 8-bit RGBA, no filter. */
function png(rgba: Uint8Array, w: number, h: number): Buffer {
  const rows = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++)
    Buffer.from(rgba.buffer, rgba.byteOffset + y * w * 4, w * 4).copy(rows, y * (w * 4 + 1) + 1);
  const chunk = (type: string, data: Buffer) => {
    const b = Buffer.concat([Buffer.from(type, 'latin1'), data]),
      out = Buffer.alloc(b.length + 8);
    out.writeUInt32BE(data.length, 0);
    b.copy(out, 4);
    out.writeUInt32BE(crc32(b) >>> 0, b.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(w, 0);
  head.writeUInt32BE(h, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(rows, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const HOST = 'sentinel-cogs.s3.us-west-2.amazonaws.com',
  API = 'https://earth-search.aws.element84.com/v1';
export const SCENE_ID = /^S2[ABC]_\d{2}[A-Z]{3}_\d{8}_\d_L2A$/;
const itemSchema = z.object({
  id: z.string().regex(SCENE_ID),
  properties: z
    .object({
      datetime: z.string(),
      'eo:cloud_cover': z.number(),
      'proj:code': z.string().optional(),
      'proj:epsg': z.number().nullish(),
      'earthsearch:boa_offset_applied': z.boolean().optional(),
      's2:processing_baseline': z.string().optional(),
    })
    .loose(),
  assets: z.record(z.string(), z.any()),
});
type Item = z.infer<typeof itemSchema>;
const scene = (i: Item): Scene => ({
  id: i.id,
  at: i.properties.datetime,
  cloudPct: Math.round(i.properties['eo:cloud_cover'] * 10) / 10,
  satellite: `Sentinel-2${i.id[2]}`,
  tile: i.id.slice(4, 9),
});

/** Longitude and latitude (WGS84) to UTM metres, northern hemisphere. Standard series; error well under a metre inside a zone. */
export function toUtm(lat: number, lng: number, zone: number): [number, number] {
  const a = 6378137,
    f = 1 / 298.257223563,
    k0 = 0.9996,
    e2 = f * (2 - f),
    n = e2 / (1 - e2),
    r = Math.PI / 180,
    p = lat * r,
    l = (lng - (zone * 6 - 183)) * r,
    s = Math.sin(p),
    c = Math.cos(p),
    t = Math.tan(p) ** 2,
    C = n * c * c,
    A = c * l,
    N = a / Math.sqrt(1 - e2 * s * s);
  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * p -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * p) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * p) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * p));
  return [
    500000 +
      k0 * N * (A + ((1 - t + C) * A ** 3) / 6 + ((5 - 18 * t + t * t + 72 * C - 58 * n) * A ** 5) / 120),
    k0 *
      (M +
        N *
          Math.tan(p) *
          ((A * A) / 2 +
            ((5 - t + 9 * C + 4 * C * C) * A ** 4) / 24 +
            ((61 - 58 * t + t * t + 600 * C - 330 * n) * A ** 6) / 720)),
  ];
}
export const index = (a: number, b: number) => (a + b > 0 ? (a - b) / (a + b) : NaN);
/** Scene classes that can be used: vegetation, bare ground, water. Shadow, cloud, haze, snow and faults are left out. */
const CLEAR = new Set([4, 5, 6, 7]);
const RAMP: Record<Exclude<ViewKey, 'truecolour'>, [number, [number, number, number]][]> = {
  ndvi: [
    [-0.3, [60, 110, 170]],
    [0, [214, 200, 160]],
    [0.25, [205, 205, 110]],
    [0.5, [95, 165, 70]],
    [0.85, [12, 82, 34]],
  ],
  ndwi: [
    [-0.6, [120, 96, 60]],
    [-0.15, [222, 208, 172]],
    [0, [205, 228, 236]],
    [0.25, [62, 150, 206]],
    [0.7, [8, 48, 128]],
  ],
  mndwi: [
    [-0.6, [120, 96, 60]],
    [-0.15, [222, 208, 172]],
    [0, [205, 228, 236]],
    [0.25, [62, 150, 206]],
    [0.7, [8, 48, 128]],
  ],
};
const shade = (ramp: [number, [number, number, number]][], v: number) => {
  if (v <= ramp[0][0]) return ramp[0][1];
  for (let i = 1; i < ramp.length; i++)
    if (v <= ramp[i][0]) {
      const [x0, c0] = ramp[i - 1],
        [x1, c1] = ramp[i],
        k = (v - x0) / (x1 - x0);
      return c0.map((c, j) => c + k * (c1[j] - c)) as [number, number, number];
    }
  return ramp.at(-1)![1];
};

interface Grid {
  size: number;
  bounds: [[number, number], [number, number]];
  metres: number;
  km2: number;
}
export function sentinel(c: OpenCache) {
  const item = async (id: string) => {
    if (!SCENE_ID.test(id)) throw new OpenDataError('bad_scene');
    return (
      await c.json('sentinel', `${API}/collections/sentinel-2-l2a/items/${id}`, 43_200, x =>
        itemSchema.parse(x),
      )
    ).data;
  };
  const grid = (lat: number, lng: number, km: number): Grid => {
    const size = 480,
      h = km / 2 / 110.574,
      w = km / 2 / (111.32 * Math.cos((lat * Math.PI) / 180));
    return {
      size,
      bounds: [
        [lat - h, lng - w],
        [lat + h, lng + w],
      ],
      metres: Math.round((km * 1000) / size),
      km2: (km / size) ** 2,
    };
  };
  /** One band, read only where it is needed and laid on a north-up grid by nearest pixel. */
  async function read(i: Item, name: string, g: Grid): Promise<Float32Array> {
    const a = i.assets[name],
      href = new URL(String(a?.href ?? 'x:'));
    if (href.protocol !== 'https:' || href.hostname !== HOST) throw new OpenDataError('host_not_allowed');
    const tif = await fromUrl(href.href, {}, AbortSignal.timeout(45_000)),
      full = await tif.getImage(0),
      [x0, y0, x1, y1] = full.getBoundingBox(),
      zone = Number(/(\d{2})$/.exec(String(i.properties['proj:code'] ?? i.properties['proj:epsg']))?.[1]),
      [[s, w], [n, e]] = g.bounds;
    const corners = [toUtm(n, w, zone), toUtm(n, e, zone), toUtm(s, w, zone), toUtm(s, e, zone)],
      bx = [
        Math.min(...corners.map(p => p[0])),
        Math.min(...corners.map(p => p[1])),
        Math.max(...corners.map(p => p[0])),
        Math.max(...corners.map(p => p[1])),
      ],
      q = [Math.max(x0, bx[0]), Math.max(y0, bx[1]), Math.min(x1, bx[2]), Math.min(y1, bx[3])];
    if (q[2] - q[0] < 100 || q[3] - q[1] < 100) throw new OpenDataError('outside_scene');
    const W = Math.max(8, Math.round((q[2] - q[0]) / g.metres)),
      H = Math.max(8, Math.round((q[3] - q[1]) / g.metres));
    const r = (await tif.readRasters({
      bbox: q,
      width: W,
      height: H,
      resampleMethod: 'nearest',
      signal: AbortSignal.timeout(60_000),
    })) as unknown as ArrayLike<number>[];
    const src = r[0],
      out = new Float32Array(g.size * g.size).fill(NaN);
    // Values stay in reflectance. Newer processing adds an offset; this archive says whether it has already been taken off.
    const cal =
      name === 'scl'
        ? { k: 1, o: 0 }
        : {
            k: 0.0001,
            o:
              i.properties['earthsearch:boa_offset_applied'] === false &&
              Number(i.properties['s2:processing_baseline'] ?? 0) >= 4
                ? -0.1
                : 0,
          };
    for (let y = 0; y < g.size; y++)
      for (let x = 0; x < g.size; x++) {
        const [ux, uy] = toUtm(n - ((y + 0.5) / g.size) * (n - s), w + ((x + 0.5) / g.size) * (e - w), zone),
          cx = Math.floor(((ux - q[0]) / (q[2] - q[0])) * W),
          cy = Math.floor(((q[3] - uy) / (q[3] - q[1])) * H);
        if (cx < 0 || cy < 0 || cx >= W || cy >= H) continue;
        const v = src[cy * W + cx];
        if (v > 0) out[y * g.size + x] = name === 'scl' ? v : Math.max(0, v * cal.k + cal.o);
      }
    return out;
  }
  /** Three reads at a time, so that a small server is not swamped; the same band is read once and shared by the pictures and the comparison. */
  let free = 3;
  const queue: (() => void)[] = [],
    bands = new Map<string, Promise<Float32Array>>();
  const inTurn = async <T>(f: () => Promise<T>): Promise<T> => {
    if (free > 0) free--;
    else await new Promise<void>(go => queue.push(go));
    try {
      return await f();
    } finally {
      const next = queue.shift();
      if (next) next();
      else free++;
    }
  };
  function band(i: Item, name: string, g: Grid): Promise<Float32Array> {
    const k = [i.id, name, ...g.bounds.flat(), g.metres].join(' ');
    let p = bands.get(k);
    if (!p) {
      p = inTurn(() =>
        read(i, name, g).catch(e => {
          if (e instanceof OpenDataError) throw e;
          return read(i, name, g); // a dropped connection is common on files this large; ask once more
        }),
      ).catch(e => {
        bands.delete(k);
        if (e instanceof OpenDataError) throw e;
        const slow = /timeout|abort/i.test(`${(e as Error).name} ${(e as Error).message}`);
        log.warn('satellite_band_failed', {
          scene: i.id,
          band: name,
          why: String((e as Error).message).slice(0, 160),
        });
        throw new OpenDataError(slow ? 'image_too_slow' : 'image_read_failed');
      });
      bands.set(k, p);
      if (bands.size > 12) bands.delete(bands.keys().next().value!);
    }
    return p;
  }
  const url = (rgba: Uint8Array, g: Grid) =>
    `data:image/png;base64,${png(rgba, g.size, g.size).toString('base64')}`;
  const held = new Map<string, Promise<any>>();
  const once = <T>(k: string, f: () => Promise<T>): Promise<T> => {
    let p = held.get(k);
    if (!p) {
      p = f().catch(e => {
        held.delete(k);
        throw e instanceof OpenDataError ? e : new OpenDataError('image_read_failed');
      });
      held.set(k, p);
      if (held.size > 60) held.delete(held.keys().next().value!);
    }
    return p;
  };
  const km2 = (n: number, g: Grid) => Math.round(n * g.km2 * 100) / 100;
  return {
    async scenes(lat: number, lng: number, from: string, to: string, maxCloud: number) {
      const la = Math.round(lat * 20) / 20,
        ln = Math.round(lng * 20) / 20;
      return c.json(
        'sentinel',
        `${API}/search`,
        360,
        x =>
          (x.features as unknown[])
            .map(f => itemSchema.parse(f))
            .map(scene)
            .sort((a, b) => (a.at < b.at ? 1 : -1)),
        {
          collections: ['sentinel-2-l2a'],
          intersects: { type: 'Point', coordinates: [ln, la] },
          datetime: `${from}T00:00:00Z/${to}T23:59:59Z`,
          query: { 'eo:cloud_cover': { lte: maxCloud } },
          sortby: [{ field: 'properties.datetime', direction: 'desc' }],
          limit: 60,
        },
      );
    },
    view: (id: string, view: ViewKey, lat: number, lng: number, km: number): Promise<SceneView> =>
      once(`${id}${view}${lat}${lng}${km}`, async () => {
        const i = await item(id),
          g = grid(lat, lng, km),
          [scl, ...b] = await Promise.all(['scl', ...VIEWS[view].needs].map(n => band(i, n, g))),
          rgba = new Uint8Array(g.size * g.size * 4);
        let seen = 0,
          clear = 0,
          sum = 0,
          water = 0;
        for (let k = 0; k < scl.length; k++) {
          const o = k * 4;
          if (Number.isNaN(b[0][k])) continue;
          seen++;
          const ok = CLEAR.has(scl[k]);
          if (ok) clear++;
          if (view === 'truecolour') {
            for (let j = 0; j < 3; j++)
              rgba[o + j] = Math.min(255, 255 * Math.pow(Math.max(0, b[j][k]) / 0.32, 0.8));
            rgba[o + 3] = 255;
            continue;
          }
          if (!ok) {
            const v = (k + Math.floor(k / g.size)) % 6 < 2 ? 150 : 190;
            rgba.set([v, v, v, 210], o);
            continue;
          } // hatched grey: hidden by cloud or shadow
          const v = index(b[0][k], b[1][k]);
          if (Number.isNaN(v)) continue;
          sum += v;
          if (view !== 'ndvi' && v > 0) water++;
          rgba.set(shade(RAMP[view], v), o);
          rgba[o + 3] = 255;
        }
        return {
          scene: scene(i),
          view,
          image: url(rgba, g),
          bounds: g.bounds,
          metres: Math.max(g.metres, view === 'mndwi' ? 20 : 10),
          clearPct: seen ? Math.round((100 * clear) / seen) : 0,
          stats: {
            mean: view === 'truecolour' || !clear ? null : Math.round((1000 * sum) / clear) / 1000,
            waterKm2: view === 'ndwi' || view === 'mndwi' ? km2(water, g) : null,
            areaKm2: km2(seen, g),
          },
        };
      }),
    /** Water (MNDWI above zero) in one scene and not in the other, only where both are clear. */
    change: (before: string, after: string, lat: number, lng: number, km: number): Promise<SceneChange> =>
      once(`${before}${after}${lat}${lng}${km}`, async () => {
        const [i, j] = await Promise.all([item(before), item(after)]),
          g = grid(lat, lng, km),
          [ga, sa, ca, gb, sb, cb] = await Promise.all([
            band(i, 'green', g),
            band(i, 'swir16', g),
            band(i, 'scl', g),
            band(j, 'green', g),
            band(j, 'swir16', g),
            band(j, 'scl', g),
          ]),
          rgba = new Uint8Array(g.size * g.size * 4);
        let both = 0,
          more = 0,
          less = 0,
          same = 0;
        for (let k = 0; k < ga.length; k++) {
          const o = k * 4;
          if (!CLEAR.has(ca[k]) || !CLEAR.has(cb[k])) {
            rgba.set([150, 150, 150, 120], o);
            continue;
          }
          both++;
          const a = index(ga[k], sa[k]) > 0,
            b = index(gb[k], sb[k]) > 0;
          if (a && b) {
            same++;
            rgba.set([70, 130, 190, 200], o);
          } else if (b) {
            more++;
            rgba.set([225, 60, 130, 235], o);
          } else if (a) {
            less++;
            rgba.set([230, 170, 50, 235], o);
          }
        }
        return {
          before: scene(i),
          after: scene(j),
          image: url(rgba, g),
          bounds: g.bounds,
          metres: Math.max(20, g.metres),
          comparedPct: Math.round((100 * both) / ga.length),
          comparedKm2: km2(both, g),
          newWaterKm2: km2(more, g),
          lostWaterKm2: km2(less, g),
          sameWaterKm2: km2(same, g),
        };
      }),
  };
}
