import L from 'leaflet';
import * as gl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { MaplibreGL } from '@maplibre/maplibre-gl-leaflet';
import { streetStyle, type Photo } from './streetStyle';

gl.setWorkerUrl(workerUrl);
interface Layer {
  _map: L.Map | null;
  _glMap: gl.Map & { _actualCanvas: HTMLElement };
  _resizeContainer(): void;
  _zoomEnd(): void;
}
// The plugin finishes a zoom or resize one frame later and throws when the map was closed in between. Same steps, with that check.
(MaplibreGL as unknown as { include(x: object): void }).include({
  _transitionEnd(this: Layer) {
    L.Util.requestAnimFrame(() => {
      const m = this._map;
      if (!m) return;
      this._resizeContainer();
      L.DomUtil.setTransform(
        this._glMap._actualCanvas,
        m.latLngToContainerPoint(m.getBounds().getNorthWest()),
        1,
      );
      this._glMap.jumpTo({ center: m.getCenter(), zoom: m.getZoom() - 1 });
      this._zoomEnd();
    });
  },
});
export const FONTS = "'Inter Variable','Noto Sans Tamil Variable','Nirmala UI',sans-serif";
/** Labels are drawn by the browser's own text engine, so Tamil letters and their marks join correctly. The fonts have to be there first. */
export const fontsReady = () =>
  Promise.allSettled([
    document.fonts.load("500 13px 'Inter Variable'", 'Ab'),
    document.fonts.load("500 13px 'Noto Sans Tamil Variable'", 'அகி'),
  ]);
export interface Picked {
  name: string;
  nameTa: string | null;
  kind: string;
  layer: 'poi' | 'street' | 'place';
  lat: number;
  lng: number;
}
export interface Look {
  dark: boolean;
  lang: 'en' | 'ta';
  photo: { wide: Photo; detail: Photo } | null;
}
export interface Streets {
  remove(): void;
  redo(l: Look): void;
  pick(at: L.LatLng): Picked | null;
  labels(): string[];
}

/** Maplibre never asks again for a map piece that failed, so its square would stay empty. It has to be named: a general refresh only waits for the request that already failed. Returns a function that stops it. */
export function retryPieces(g: gl.Map) {
  let again = 0,
    tries = 0;
  const failed = new Map<string, { x: number; y: number; z: number }>();
  g.on('error', e => {
    const { sourceId: id, tile } = e as {
      sourceId?: string;
      tile?: { tileID: { canonical: { x: number; y: number; z: number } } };
    };
    if (!id || !tile) return;
    const { x, y, z } = tile.tileID.canonical;
    failed.set(`${z}/${x}/${y}`, { x, y, z });
    if (again || tries >= 6) return;
    again = window.setTimeout(
      () => {
        again = 0;
        const ask = [...failed.values()];
        failed.clear();
        if (g.getSource(id)) g.refreshTiles(id, ask);
      },
      1500 * 2 ** tries++,
    );
  });
  g.on('idle', () => {
    if (!failed.size) tries = 0;
  });
  return () => clearTimeout(again);
}

/** Adds the street map under the records of a Leaflet map. Throws when this browser cannot draw it. `lost` is called when the browser took the graphics context away and did not give it back within two seconds. */
export async function addStreets(m: L.Map, look: Look, lost: () => void): Promise<Streets> {
  await fontsReady();
  if ((m as unknown as { _animatingZoom?: boolean })._animatingZoom)
    await new Promise(r => {
      m.once('zoomend unload', r);
    }); // a layer added during a zoom stays in the wrong place
  const style = (l: Look) => streetStyle({ ...l, origin: location.origin });
  (m.getPane('streets') ?? m.createPane('streets')).style.zIndex = '345';
  const layer = new MaplibreGL({
    style: style(look),
    pane: 'streets',
    interactive: false,
    localIdeographFontFamily: FONTS,
    attributionControl: false,
    fadeDuration: 0,
    maxTileCacheSize: 120,
  } as never);
  layer.addTo(m);
  const g = (layer as unknown as { getMaplibreMap(): gl.Map }).getMaplibreMap();
  g.getCanvas().setAttribute('aria-hidden', 'true');
  g.getCanvas().tabIndex = -1;
  let gone = 0;
  const forget = () => {
    clearTimeout(gone);
    stop();
  };
  m.on('unload', forget);
  g.on('webglcontextlost', () => {
    clearTimeout(gone);
    gone = window.setTimeout(lost, 2000);
  });
  g.on('webglcontextrestored', () => clearTimeout(gone));
  const stop = retryPieces(g);
  let key = JSON.stringify(look);
  return {
    remove() {
      forget();
      m.off('unload', forget);
      layer.remove();
    },
    redo(l) {
      const k = JSON.stringify(l);
      if (k === key) return;
      key = k;
      g.setStyle(style(l), { diff: false });
    },
    /** The mapped thing under a click: a place first, then a street. */
    pick(at) {
      const p = g.project([at.lng, at.lat]),
        box = (r: number): [gl.PointLike, gl.PointLike] => [
          [p.x - r, p.y - r],
          [p.x + r, p.y + r],
        ],
        have = (ids: string[]) => ids.filter(i => g.getLayer(i));
      const f = g
          .queryRenderedFeatures(box(9), { layers: have(['vital-dot', 'poi-dot', 'vital-name', 'poi-name']) })
          .find(x => x.properties.name),
        s = f
          ? null
          : g.queryRenderedFeatures(box(7), {
              layers: have(['street-name', 'place-small', 'place-town']),
            })[0];
      const x = f ?? s;
      if (!x) return null;
      const q = x.properties,
        at0 = x.geometry.type === 'Point' ? x.geometry.coordinates : [at.lng, at.lat];
      return {
        name: String(q['name:en'] ?? q['name:latin'] ?? q.name),
        nameTa: (q['name:ta'] as string) ?? null,
        kind: String(q.subclass ?? q.class ?? ''),
        layer: f ? 'poi' : x.sourceLayer === 'place' ? 'place' : 'street',
        lat: at0[1],
        lng: at0[0],
      };
    },
    labels: () => [
      ...new Set(
        g
          .queryRenderedFeatures()
          .filter(x => /name/.test(x.layer.id))
          .map(x =>
            String(
              x.properties['name:ta'] && look.lang === 'ta' ? x.properties['name:ta'] : x.properties.name,
            ),
          ),
      ),
    ],
  };
}
