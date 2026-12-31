import L from 'leaflet';
import {
  createPropertyExpression,
  featureFilter,
  latest,
  type LayerSpecification,
} from '@maplibre/maplibre-gl-style-spec';
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { streetStyle, type Photo } from './streetStyle';
import { FONTS, fontsReady, type Look, type Picked, type Streets } from './streets';

/**
 * The same street map for browsers without WebGL 2: remote desktops, old phones, locked-down computers.
 * It reads the same map pieces and the same style as the graphics card version and draws them on ordinary canvases.
 */
const SIZE = 512,
  DEEPEST = 14;
type Evaluate = (zoom: number, f?: Shape) => any;
interface Shape {
  type: 0 | 1 | 2 | 3;
  properties: Record<string, any>;
  id?: number;
}
interface Drawn {
  id: string;
  type: LayerSpecification['type'];
  from: string;
  min: number;
  max: number;
  takes: (zoom: number, f: Shape) => boolean;
  of: (name: string) => any;
  at: (name: string, zoom: number, f?: Shape) => any;
}
/** Turns the layers of the style into functions of zoom and feature, with the interpreter MapLibre itself uses. */
function compile(layers: LayerSpecification[]): Drawn[] {
  return layers.map(l => {
    const made = new Map<string, Evaluate>(),
      spec = latest as unknown as Record<string, Record<string, any>>,
      given = { ...(l as any).layout, ...(l as any).paint };
    const make = (name: string): Evaluate => {
      const s = spec[`paint_${l.type}`]?.[name] ?? spec[`layout_${l.type}`]?.[name];
      if (given[name] === undefined) return () => s?.default;
      if (!s?.expression) return () => given[name];
      const r = createPropertyExpression(given[name], name, s);
      if (r.result === 'error') return () => s.default;
      return (zoom, f) => r.value.evaluate({ zoom }, f as never, {});
    };
    const filter = featureFilter((l as any).filter, 'filter');
    return {
      id: l.id,
      type: l.type,
      from: (l as any)['source-layer'] ?? '',
      min: (l as any).minzoom ?? 0,
      max: (l as any).maxzoom ?? 24,
      takes: (zoom, f) => filter.filter({ zoom }, f as never),
      of: name => given[name],
      at: (name, zoom, f) => {
        let e = made.get(name);
        if (!e) made.set(name, (e = make(name)));
        return e(zoom, f);
      },
    };
  });
}
interface Label {
  text: string;
  layer: string;
  properties: Record<string, any>;
  lat: number;
  lng: number;
}
const pictures = new Map<string, Promise<HTMLImageElement | null>>();
const picture = (url: string) => {
  let p = pictures.get(url);
  if (!p) {
    p = new Promise(ok => {
      const i = new Image();
      i.onload = () => ok(i);
      i.onerror = () => {
        pictures.delete(url);
        ok(null);
      };
      i.src = url;
    });
    pictures.set(url, p);
  }
  return p;
};
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
/** One map piece. A failed one is asked for again, because its square would stay empty. */
async function piece(z: number, x: number, y: number, alive: () => boolean): Promise<ArrayBuffer | null> {
  for (let i = 0; ; i++) {
    const r = await fetch(`/api/basemap/tiles/${z}/${x}/${y}`).catch(() => null);
    if (r?.status === 204) return null;
    if (r?.ok) return r.arrayBuffer();
    if (r && r.status < 500 && r.status !== 429) return null;
    if (i >= 6 || !alive()) throw new Error('map piece missing');
    await wait(1000 * 2 ** i);
  }
}

export async function addStreets(m: L.Map, look: Look): Promise<Streets> {
  await fontsReady();
  let now = look,
    layers = compile(streetStyle({ ...now, origin: '' }).layers);
  const labels = new Map<HTMLCanvasElement, Label[]>();
  (m.getPane('streets') ?? m.createPane('streets')).style.zIndex = '345';

  const grid = new L.GridLayer({ tileSize: SIZE, pane: 'streets', updateWhenZooming: false, keepBuffer: 1 });
  (grid as unknown as { createTile: unknown }).createTile = (c: L.Coords, done: L.DoneCallback) => {
    const el = document.createElement('canvas'),
      k = Math.min(2, window.devicePixelRatio || 1);
    el.width = el.height = SIZE * k;
    el.setAttribute('aria-hidden', 'true');
    const z = c.z - 1, // these pieces are 512 pixels wide, so they belong to one zoom step less
      deeper = Math.max(0, z - DEEPEST),
      part = 2 ** deeper,
      n = 2 ** (z - deeper),
      px = Math.floor(c.x / part),
      py = Math.floor(c.y / part);
    const alive = () => Boolean((grid as unknown as { _map: L.Map | null })._map);
    void (async () => {
      const raw = z < 0 || py < 0 || py >= n ? null : await piece(z - deeper, ((px % n) + n) % n, py, alive),
        under =
          now.photo &&
          (await Promise.all([
            picture(now.photo.wide.url),
            now.photo.detail && picture(now.photo.detail.url),
          ]));
      const g = el.getContext('2d')!;
      g.scale(k, k);
      labels.set(
        el,
        paint(g, layers, raw && raw.byteLength ? new VectorTile(new PbfReader(raw)) : null, {
          zoom: Math.max(0, z),
          part,
          dx: c.x - px * part,
          dy: c.y - py * part,
          col: c.x,
          row: c.y,
          photos:
            under && now.photo
              ? {
                  wide: [under[0], now.photo.wide],
                  ...(now.photo.detail && { detail: [under[1], now.photo.detail] }),
                }
              : null,
        }),
      );
    })().then(
      () => done(undefined, el),
      e => done(e as Error, el),
    );
    return el;
  };
  grid.on('tileunload', e => labels.delete((e as L.TileEvent).tile as unknown as HTMLCanvasElement));
  grid.addTo(m);
  let key = JSON.stringify(look);
  return {
    remove: () => void grid.remove(),
    redo(l) {
      const s = JSON.stringify(l);
      if (s === key) return;
      key = s;
      now = l;
      layers = compile(streetStyle({ ...l, origin: '' }).layers);
      grid.redraw();
    },
    pick(at) {
      const p = m.latLngToContainerPoint(at);
      let best: { l: Label; d: number } | null = null;
      for (const l of [...labels.values()].flat()) {
        const poi = /^(poi|vital)/.test(l.layer);
        if (!poi && !/^(place|street)/.test(l.layer)) continue;
        const d = m.latLngToContainerPoint([l.lat, l.lng]).distanceTo(p) + (poi ? 0 : 6);
        if (d <= 18 && (!best || d < best.d)) best = { l, d };
      }
      if (!best) return null;
      const { layer, properties: q, lat, lng } = best.l;
      return {
        name: String(q['name:en'] ?? q['name:latin'] ?? q.name),
        nameTa: q['name:ta'] ?? null,
        kind: String(q.subclass ?? q.class ?? ''),
        layer: /^(poi|vital)/.test(layer) ? 'poi' : layer.startsWith('place') ? 'place' : 'street',
        lat,
        lng,
      } satisfies Picked;
    },
    labels: () => [...new Set([...labels.values()].flat().map(l => l.text.split('\n')[0]))],
  };
}

interface Square {
  zoom: number;
  part: number;
  dx: number;
  dy: number;
  col: number;
  row: number;
  photos: Record<string, [HTMLImageElement | null, Photo]> | null;
}
function paint(g: CanvasRenderingContext2D, layers: Drawn[], tile: VectorTile | null, s: Square): Label[] {
  const { zoom } = s,
    world = SIZE * 2 ** zoom,
    placed: [number, number, number, number][] = [],
    out: Label[] = [];
  const shapes = new Map<string, VectorTileFeature[]>();
  const features = (name: string) => {
    let f = shapes.get(name);
    if (!f) {
      const l = tile?.layers[name];
      f = l ? Array.from({ length: l.length }, (_, i) => l.feature(i)) : [];
      shapes.set(name, f);
    }
    return f;
  };
  const lines = (f: VectorTileFeature) => {
    const e = (SIZE * s.part) / f.extent;
    return f.loadGeometry().map(r => r.map(p => ({ x: p.x * e - s.dx * SIZE, y: p.y * e - s.dy * SIZE })));
  };
  const trace = (f: VectorTileFeature, close: boolean) => {
    g.beginPath();
    for (const r of lines(f)) {
      r.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y)));
      if (close) g.closePath();
    }
  };
  const mercator = (lat: number) =>
    ((1 - Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360)) / Math.PI) / 2) * world - s.row * SIZE;
  const geo = (x: number, y: number) => ({
    lng: ((s.col * SIZE + x) / world) * 360 - 180,
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * (s.row * SIZE + y)) / world))) * 180) / Math.PI,
  });
  const free = (b: [number, number, number, number]) =>
    placed.every(o => b[2] < o[0] || b[0] > o[2] || b[3] < o[1] || b[1] > o[3]);
  /** Writes one name if there is room. Names stay inside their square, so none is cut at its edge. */
  const write = (l: Drawn, f: VectorTileFeature, p: { x: number; y: number }, angle = 0, room = Infinity) => {
    const said = l.at('text-field', zoom, f),
      text = String(said ?? '').trim();
    if (!text) return;
    const size = Number(l.at('text-size', zoom, f)),
      widest = angle || room < Infinity ? Infinity : Number(l.at('text-max-width', zoom, f)) * size,
      [ox, oy] = (l.of('text-offset') as [number, number] | undefined) ?? [0, 0];
    g.font = `500 ${size}px ${FONTS}`;
    const rows = text.split('\n').flatMap(row => {
      const o: string[] = [];
      for (const w of row.split(' ')) {
        const longer = o.length ? `${o[o.length - 1]} ${w}` : w;
        if (o.length && g.measureText(longer).width <= widest) o[o.length - 1] = longer;
        else o.push(w);
      }
      return o;
    });
    const w = Math.max(...rows.map(r => g.measureText(r).width)),
      h = rows.length * size * 1.2;
    if (w + 6 > room || w > SIZE - 8) return;
    const top = l.of('text-anchor') === 'top';
    let x = p.x + ox * size,
      y = p.y + oy * size + (top ? h / 2 : 0);
    const bw = Math.abs(Math.cos(angle)) * w + Math.abs(Math.sin(angle)) * h,
      bh = Math.abs(Math.sin(angle)) * w + Math.abs(Math.cos(angle)) * h;
    if (angle) {
      if (x - bw / 2 < 2 || x + bw / 2 > SIZE - 2 || y - bh / 2 < 2 || y + bh / 2 > SIZE - 2) return;
    } else {
      x = Math.min(Math.max(x, w / 2 + 3), SIZE - w / 2 - 3);
      y = Math.min(Math.max(y, h / 2 + 3), SIZE - h / 2 - 3);
    }
    const pad = Number(l.at('text-padding', zoom, f)) || 2,
      box: [number, number, number, number] = [
        x - bw / 2 - pad,
        y - bh / 2 - pad,
        x + bw / 2 + pad,
        y + bh / 2 + pad,
      ];
    if (!free(box)) return;
    placed.push(box);
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    g.strokeStyle = String(l.at('text-halo-color', zoom, f));
    g.lineWidth = Number(l.at('text-halo-width', zoom, f)) * 2;
    g.fillStyle = String(l.at('text-color', zoom, f));
    rows.forEach((r, i) => {
      const v = (i - (rows.length - 1) / 2) * size * 1.2;
      g.strokeText(r, 0, v);
      g.fillText(r, 0, v);
    });
    g.restore();
    out.push({ text, layer: l.id, properties: f.properties, ...geo(p.x, p.y) });
  };
  const shown = layers.filter(l => zoom >= l.min && zoom < l.max);
  for (const l of shown.filter(x => x.type !== 'symbol')) {
    if (l.type === 'background') {
      g.fillStyle = String(l.at('background-color', zoom));
      g.fillRect(0, 0, SIZE, SIZE);
      continue;
    }
    if (l.type === 'raster') {
      const [img, { bounds }] = s.photos?.[l.id === 'photo' ? 'wide' : 'detail'] ?? [null, { bounds: null }];
      if (!img || !bounds) continue;
      const [[south, west], [north, east]] = bounds,
        x = (lng: number) => ((lng + 180) / 360) * world - s.col * SIZE,
        top = mercator(north);
      g.globalAlpha = Number(l.at('raster-opacity', zoom));
      g.drawImage(img, x(west), top, x(east) - x(west), mercator(south) - top);
      g.globalAlpha = 1;
      continue;
    }
    for (const f of features(l.from)) {
      if (!l.takes(zoom, f)) continue;
      if (l.type === 'fill' && f.type === 3) {
        trace(f, true);
        g.globalAlpha = Number(l.at('fill-opacity', zoom, f));
        g.fillStyle = String(l.at('fill-color', zoom, f));
        g.fill('evenodd');
        const edge = l.of('fill-outline-color');
        if (edge) {
          g.lineWidth = 0.7;
          g.setLineDash([]);
          g.strokeStyle = edge;
          g.stroke();
        }
      } else if (l.type === 'line' && f.type !== 1) {
        trace(f, f.type === 3);
        const width = Number(l.at('line-width', zoom, f));
        g.globalAlpha = Number(l.at('line-opacity', zoom, f));
        g.strokeStyle = String(l.at('line-color', zoom, f));
        g.lineWidth = width;
        g.lineCap = l.of('line-cap') ?? 'butt';
        g.lineJoin = l.of('line-join') ?? 'miter';
        g.setLineDash(((l.of('line-dasharray') as number[] | undefined) ?? []).map(d => d * width));
        g.stroke();
      } else if (l.type === 'circle' && f.type === 1) {
        const p = lines(f)[0]?.[0];
        if (!p) continue;
        g.beginPath();
        g.arc(p.x, p.y, Number(l.at('circle-radius', zoom, f)), 0, 7);
        g.setLineDash([]);
        g.fillStyle = String(l.at('circle-color', zoom, f));
        g.fill();
        g.lineWidth = Number(l.at('circle-stroke-width', zoom, f));
        g.strokeStyle = String(l.at('circle-stroke-color', zoom, f));
        g.stroke();
      }
    }
    g.globalAlpha = 1;
    g.setLineDash([]);
  }
  // Names of larger places first: the last layers of the style matter most and get the room.
  for (const l of shown.filter(x => x.type === 'symbol').reverse()) {
    const along = l.of('symbol-placement') === 'line',
      rank = (f: VectorTileFeature) => Number(l.at('symbol-sort-key', zoom, f) ?? 0),
      written = new Set<string>();
    const list = features(l.from).filter(f => l.takes(zoom, f));
    if (!along) list.sort((a, b) => rank(a) - rank(b));
    for (const f of list) {
      const parts = lines(f);
      if (!along) {
        const p = f.type === 1 ? parts[0]?.[0] : parts[0]?.[Math.floor(parts[0].length / 2)];
        if (p && p.x >= 0 && p.y >= 0 && p.x < SIZE && p.y < SIZE) write(l, f, p);
        continue;
      }
      const name = String(f.properties.name);
      if (written.has(name)) continue;
      let best = { long: 0, a: { x: 0, y: 0 }, b: { x: 0, y: 0 } };
      for (const r of parts)
        for (let i = 1; i < r.length; i++) {
          const long = Math.hypot(r[i].x - r[i - 1].x, r[i].y - r[i - 1].y);
          if (long > best.long) best = { long, a: r[i - 1], b: r[i] };
        }
      let turn = Math.atan2(best.b.y - best.a.y, best.b.x - best.a.x);
      if (turn > Math.PI / 2) turn -= Math.PI;
      if (turn < -Math.PI / 2) turn += Math.PI;
      const before = out.length;
      write(
        l,
        f,
        { x: (best.a.x + best.b.x) / 2, y: (best.a.y + best.b.y) / 2 },
        turn || 1e-6,
        best.long * 1.25,
      );
      if (out.length > before) written.add(name);
    }
  }
  return out;
}
