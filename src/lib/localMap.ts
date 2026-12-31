import L from 'leaflet';
import { api } from './api';
import { nice, onLang, t, type Lang } from './i18n';
import type { Look, Streets } from './streets';
import { isDark as siteDark, onTheme } from './prefs';

type FC = GeoJSON.FeatureCollection;
const get = (k: string) => api<FC>(`/basemap/${k}`, { auth: false });
const ROAD: Record<string, number> = { motorway: 2.6, trunk: 2.2, primary: 1.6, secondary: 1, tertiary: 0.5 };
const INK = {
  light: {
    land: '#eef3ec',
    border: '#a3b8c9',
    coast: '#1693b8',
    river: '#3b93c4',
    lake: '#9fd0e8',
    road: '#c99a45',
    town: '#3f5a74',
    photoRoad: '#ffd894',
    photoWater: '#8fd8f2',
  },
  dark: {
    land: '#0f2233',
    border: '#2b4a66',
    coast: '#27c4e8',
    river: '#1f8fb8',
    lake: '#124766',
    road: '#8d713f',
    town: '#9ab0c8',
    photoRoad: '#f4b247',
    photoWater: '#27c4e8',
  },
};
interface Photo {
  date: string;
  credit: string;
  wide: { file: string; bounds: L.LatLngBoundsLiteral };
  detail: { file: string; bounds: L.LatLngBoundsLiteral };
}
/** Date of the satellite photo behind the Chennai maps, or null when this server does not hold one. */
export const loadPhoto = () => api<Photo>('/basemap/satellite', { auth: false }).catch(() => null);
export type MapStyle = 'auto' | 'light' | 'dark';
let style: MapStyle = 'auto';
const restyle = new Set<() => void>();
/** The map can be light or dark on its own, as in the original map styles. */
/** Leaflet ends a zoom 250 ms later even when the map is gone, which is a script error. */
export const removeMap = (m: L.Map) => {
  m.stop();
  (m as unknown as { _animatingZoom: boolean })._animatingZoom = false;
  m.remove();
};
export const setMapStyle = (s: MapStyle) => {
  style = s;
  restyle.forEach(f => f());
};
const isDark = () => (style === 'auto' ? siteDark() : style === 'dark');
const ink = () => INK[isDark() ? 'dark' : 'light'];
/** Colour for records drawn on the map, readable on either background. */
export const mark = () => (isDark() ? '#5fd6f2' : '#0b5f8f');
/** Thin dark edge that keeps any dot visible on light and dark land. */
export const EDGE = '#0a1b2d';

// Leaflet 1.9 can redraw a canvas in the frame after its map was closed, which throws. A closed map has nothing to draw.
const canvasClass = L.Canvas.prototype as unknown as { _ctx?: unknown; _redraw(): void };
const redraw = canvasClass._redraw;
canvasClass._redraw = function () {
  if (this._ctx) redraw.call(this);
};

export interface StreetInfo {
  minZoom: number;
  maxZoom: number;
  bounds: [number, number, number, number];
  dataTime: string | null;
  attribution: string;
}
/** Used when the server does not say in time. The street map is part of every installation; without it the pieces fail and the older layers stay. */
const ASSUMED: StreetInfo = {
  minZoom: 0,
  maxZoom: 14,
  bounds: [76.1, 7.9, 80.5, 13.7],
  dataTime: null,
  attribution: '© OpenMapTiles © OpenStreetMap contributors (ODbL)',
};
let info: Promise<StreetInfo | null> | null = null;
const askInfo = (left: number): Promise<StreetInfo | null> =>
  api<{ data: StreetInfo | null }>('/basemap/tiles/info', { auth: false }).then(
    r => r.data,
    async () => {
      if (!left) {
        info = null; // asked again by the next map
        return ASSUMED;
      }
      await new Promise(r => setTimeout(r, 2000)); // the free server may be waking up
      return askInfo(left - 1);
    },
  );
/** The street map this server holds, or null. Asked once for each visit. */
export const streetInfo = () => (info ??= askInfo(2));
const canDraw = () => {
  try {
    const c = document.createElement('canvas').getContext('webgl2');
    c?.getExtension('WEBGL_lose_context')?.loseContext();
    return Boolean(c);
  } catch {
    return false;
  }
};
export interface LocalLayers {
  date: string | null;
  show: (on: boolean) => void;
  streets: Streets | null;
}
/** Streets, buildings, shops and names for all of Tamil Nadu. A browser without WebGL 2 gets the same map on plain canvases. Null when the file is not installed; the older layers are used then. */
async function addStreetLayers(
  m: L.Map,
  chennai: boolean,
  plain: () => Promise<LocalLayers | null>,
): Promise<LocalLayers | null> {
  const x = await Promise.race([streetInfo(), new Promise<StreetInfo>(r => setTimeout(r, 5000, ASSUMED))]);
  if (!x) return null;
  const flat = () => import('./canvasMap'),
    photo = chennai ? await loadPhoto() : null;
  let lib: { addStreets(m: L.Map, look: Look, lost: () => void): Promise<Streets> } | null = await (
    canDraw() ? import('./streetMap').catch(flat) : flat()
  ).catch(() => null);
  if (!lib || !m.getPane('mapPane')?.isConnected) return null;
  let shown = Boolean(photo);
  const pic = photo && {
    wide: {
      url: `${location.origin}/api/basemap/${photo.wide.file}`,
      bounds: photo.wide.bounds as [[number, number], [number, number]],
    },
    detail: {
      url: `${location.origin}/api/basemap/${photo.detail.file}`,
      bounds: photo.detail.bounds as [[number, number], [number, number]],
    },
  };
  let sharp = false; // the 1.6 MB photo is fetched when somebody zooms in to where it is drawn, and then stays
  const look = () => ({
    dark: isDark(),
    lang: document.documentElement.lang as Lang,
    photo:
      shown && pic && m.getBounds().intersects(pic.wide.bounds)
        ? { ...pic, detail: (sharp ||= m.getZoom() >= 13.5) ? pic.detail : null }
        : null, // elsewhere the names would stand on a photo that is not there
  });
  let s: Streets | null = null,
    simple: LocalLayers | null = null,
    rebuilt = 0;
  // A browser takes graphics contexts back when a tab sleeps or too many are open. Without this the map stayed white for good.
  const lost = async () => {
    s?.remove();
    s = null;
    if (!m.getPane('mapPane')?.isConnected) return;
    try {
      if (rebuilt++ >= 2) lib = await flat(); // the graphics card keeps failing: draw without it
      s = await lib!.addStreets(m, look(), () => void lost());
    } catch {
      delete m.getContainer().dataset.streets;
      simple = await plain().catch(() => null);
      simple?.show(shown);
    }
  };
  try {
    s = await lib.addStreets(m, look(), () => void lost());
  } catch {
    try {
      s = await (await flat()).addStreets(m, look());
    } catch {
      return null;
    }
  }
  m.attributionControl.setPrefix(false).addAttribution(x.attribution);
  const credit = photo && t('Satellite photo of {0}: {1}', [photo.date, photo.credit]);
  if (credit) m.attributionControl.addAttribution(credit);
  const redo = () => {
      m.getContainer().classList.toggle('map-dark', isDark());
      s?.redo(look());
    },
    off = [onTheme(redo), onLang(redo)];
  restyle.add(redo);
  if (photo) m.on('moveend', redo);
  m.on('unload', () => {
    off.forEach(f => f());
    restyle.delete(redo);
  });
  m.getContainer().dataset.streets = 'on';
  redo();
  return {
    date: photo?.date ?? null,
    get streets() {
      return s;
    },
    show: on => {
      if (credit && on !== shown) m.attributionControl[on ? 'addAttribution' : 'removeAttribution'](credit);
      shown = on && Boolean(pic);
      simple?.show(on);
      redo();
    },
  };
}
/** Draws map layers stored on the ResQNet server. No tile server is contacted. Rejects when the layers are not installed. */
export async function addLocalLayers(m: L.Map, chennai = false): Promise<LocalLayers | null> {
  // the menu, a fold or a wider column changes the size without a window resize
  const size = new ResizeObserver(() => m.invalidateSize({ animate: false }));
  size.observe(m.getContainer());
  m.on('unload', () => size.disconnect());
  const plain = () => addSimpleLayers(m, chennai);
  return (await addStreetLayers(m, chennai, plain)) ?? plain();
}
/** The older, simpler layers: outlines, rivers, main roads and town names. They need no graphics card. */
async function addSimpleLayers(m: L.Map, chennai: boolean): Promise<LocalLayers | null> {
  if (!m.getPane('mapPane')?.isConnected) return null;
  const pane = (name: string, z: string) => {
    const p = m.createPane(name);
    p.style.zIndex = z;
    p.style.pointerEvents = 'none';
    return L.canvas({ padding: 0.3, pane: name });
  }; // below the markers, so they cannot swallow their clicks
  const ground = pane('land', '330');
  m.createPane('photo').style.zIndex = '335';
  const lines = pane('base', '350'); // terrain shading goes between the two
  const [states, lakes, rivers, coast, places] = await Promise.all(
    ['states', 'lakes', 'rivers', 'coast', 'places'].map(get),
  );
  if (!m.getPane('base')) return null; // the page was left while the layers were loading
  let shown = false;
  const drawn: [L.GeoJSON, () => L.StyleFunction | L.PathOptions][] = [];
  const add = (g: FC, renderer: L.Renderer, style: () => L.PathOptions | L.StyleFunction) => {
    drawn.push([
      L.geoJSON(g, { style: style(), interactive: false, renderer } as L.GeoJSONOptions).addTo(m),
      style,
    ]);
  };
  m.attributionControl
    .setPrefix(false)
    .addAttribution('Natural Earth (public domain, generalised; not verified boundaries)');
  add(states, ground, () => ({ color: ink().border, weight: 0.8, fillColor: ink().land, fillOpacity: 1 }));
  add(lakes, lines, () => ({ color: ink().river, weight: 0.5, fillColor: ink().lake, fillOpacity: 1 }));
  add(rivers, lines, () => ({ color: ink().river, weight: 1 }));
  add(coast, lines, () => ({ color: ink().coast, weight: 1.2, opacity: shown ? 0 : 1 })); // too coarse to lie on a photo
  const towns = () => ({ color: ink().town, fillColor: ink().town, fillOpacity: 1, weight: 1 });
  drawn.push([
    L.geoJSON(places, {
      pointToLayer: (_f, ll) =>
        L.circleMarker(ll, { ...towns(), radius: 2, interactive: false, renderer: lines }),
      interactive: false,
    }).addTo(m),
    towns,
  ]);
  const redo = () => {
      m.getContainer().classList.toggle('map-dark', isDark());
      drawn.forEach(([l, s]) => l.setStyle(s()));
    },
    off = onTheme(redo);
  restyle.add(redo);
  m.on('unload', () => {
    off();
    restyle.delete(redo);
  });
  redo();
  if (!chennai) return null;
  // The state map still works when the Chennai street layers are not installed.
  const [photo, ...street] = await Promise.all([
    loadPhoto(),
    ...['osm-waterbodies', 'osm-waterways', 'osm-roads'].map(k => get(k).catch(() => null)),
  ]);
  if (!m.getPane('base')) return null;
  const [bodies, ways, roads] = street;
  if (bodies)
    add(bodies, lines, () => ({
      color: shown ? ink().photoWater : ink().river,
      weight: 0.5,
      fillColor: ink().lake,
      fillOpacity: shown ? 0.12 : 1,
    }));
  if (ways)
    add(ways, lines, () => ({
      color: shown ? ink().photoWater : ink().river,
      weight: 1,
      opacity: shown ? 0.7 : 1,
    }));
  if (roads)
    add(roads, lines, () => f => ({
      color: shown ? ink().photoRoad : ink().road,
      weight: ROAD[f?.properties?.c] ?? 0.5,
      opacity: shown ? (f?.properties?.c === 'tertiary' ? 0.45 : 0.85) : 1,
    }));
  if (roads || ways || bodies)
    m.attributionControl.addAttribution('Chennai roads and water © OpenStreetMap contributors (ODbL)');
  if (!photo) return null;
  // A dated satellite photo under the roads. The sharp one is fetched only when somebody zooms in.
  const pic = (x: Photo['wide']) => {
    const l = L.imageOverlay(`/api/basemap/${x.file}`, x.bounds, {
      pane: 'photo',
      className: 'map-photo',
      interactive: false,
      attribution: t('Satellite photo of {0}: {1}', [photo.date, photo.credit]),
    });
    l.on('add', () => l.getElement()!.classList.remove('leaflet-image-layer'));
    return l;
  };
  const wide = pic(photo.wide),
    fine = pic(photo.detail);
  const near = () => {
    if (shown && m.getZoom() >= 13.5) fine.addTo(m);
    else fine.remove();
  };
  m.on('zoomend', near);
  const show = (on: boolean) => {
    shown = on;
    m.getContainer().classList.toggle('map-sea', on);
    if (on) wide.addTo(m);
    else wide.remove();
    near();
    redo();
  };
  show(true);
  return { date: photo.date, show, streets: null };
}

/** An incident on a map. A labelled button, not a coloured dot, so it can be read and reached with the keyboard. */
export const incidentMarker = (
  i: {
    number: number;
    title: string;
    priority: string;
    status: string;
    lat: number | null;
    lng: number | null;
  },
  open: () => void,
) => {
  const el = document.createElement('span');
  el.className = `incident-pin ${i.priority}`;
  el.textContent = `${i.priority === 'critical' ? '! ' : ''}#${i.number}`;
  const name = `#${i.number} ${i.title} (${nice(i.priority)}, ${nice(i.status)})`;
  const tip = document.createElement('span');
  tip.textContent = name;
  return L.marker([i.lat!, i.lng!], {
    alt: name,
    icon: L.divIcon({ className: '', html: el, iconSize: [0, 0] }),
  })
    .bindTooltip(tip, { offset: [0, -14], direction: 'top' })
    .on('click', e => {
      L.DomEvent.stopPropagation(e);
      open();
    })
    .on('keypress', e => {
      if ((e as L.LeafletKeyboardEvent).originalEvent.key === 'Enter') open();
    });
};
