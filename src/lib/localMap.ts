import L from 'leaflet';
import { api } from './api';
import { nice } from './i18n';
import { isDark as siteDark, onTheme } from './theme';

type FC = GeoJSON.FeatureCollection;
const get = (k: string) => api<FC>(`/basemap/${k}`, { auth: false });
const ROAD: Record<string, number> = { motorway: 2.6, trunk: 2.2, primary: 1.6, secondary: 1, tertiary: 0.5 };
const INK = {
  light: { land: '#f5f7f4', border: '#a9bac8', coast: '#7990a5', river: '#5b9cc9', lake: '#a9cfe6', road: '#9fadb9', town: '#5b7085' },
  dark: { land: '#141b23', border: '#33414e', coast: '#5f7486', river: '#3a80ab', lake: '#1d4560', road: '#4b5b69', town: '#8995a1' },
};
export type MapStyle = 'auto' | 'light' | 'dark';
let style: MapStyle = 'auto'; const restyle = new Set<() => void>();
/** The map can be light or dark on its own, as in the original map styles. */
/** Leaflet ends a zoom 250 ms later even when the map is gone, which is a script error. */
export const removeMap = (m: L.Map) => { m.stop(); (m as unknown as { _animatingZoom: boolean })._animatingZoom = false; m.remove(); };
export const setMapStyle = (s: MapStyle) => { style = s; restyle.forEach(f => f()); };
const isDark = () => (style === 'auto' ? siteDark() : style === 'dark');
const ink = () => INK[isDark() ? 'dark' : 'light'];
/** Colour for records drawn on the map, readable on either background. */
export const mark = () => (isDark() ? '#74b0e0' : '#1d5f96');
/** Thin dark edge that keeps any dot visible on light and dark land. */
export const EDGE = '#0a1b2d';

// Leaflet 1.9 can redraw a canvas in the frame after its map was closed, which throws. A closed map has nothing to draw.
const canvasClass = L.Canvas.prototype as unknown as { _ctx?: unknown; _redraw(): void }; const redraw = canvasClass._redraw;
canvasClass._redraw = function () { if (this._ctx) redraw.call(this); };

/** Draws map layers stored on the ResQNet server. No tile server is contacted. Rejects when the layers are not installed. */
export async function addLocalLayers(m: L.Map, chennai = false): Promise<void> {
  const pane = (name: string, z: string) => { const p = m.createPane(name); p.style.zIndex = z; p.style.pointerEvents = 'none'; return L.canvas({ padding: 0.3, pane: name }); };   // below the markers, so they cannot swallow their clicks
  const ground = pane('land', '330'), lines = pane('base', '350');   // terrain shading goes between the two
  const [states, lakes, rivers, coast, places] = await Promise.all(['states', 'lakes', 'rivers', 'coast', 'places'].map(get));
  if (!m.getPane('base')) return;   // the page was left while the layers were loading
  const drawn: [L.GeoJSON, () => L.StyleFunction | L.PathOptions][] = [];
  const add = (g: FC, renderer: L.Renderer, style: () => L.PathOptions | L.StyleFunction) => { drawn.push([L.geoJSON(g, { style: style(), interactive: false, renderer } as L.GeoJSONOptions).addTo(m), style]); };
  m.attributionControl.setPrefix(false).addAttribution('Natural Earth (public domain, generalised; not verified boundaries)');
  add(states, ground, () => ({ color: ink().border, weight: 0.8, fillColor: ink().land, fillOpacity: 1 }));
  add(lakes, lines, () => ({ color: ink().river, weight: 0.5, fillColor: ink().lake, fillOpacity: 1 })); add(rivers, lines, () => ({ color: ink().river, weight: 1 })); add(coast, lines, () => ({ color: ink().coast, weight: 1 }));
  const towns = () => ({ color: ink().town, fillColor: ink().town, fillOpacity: 1, weight: 1 });
  drawn.push([L.geoJSON(places, { pointToLayer: (_f, ll) => L.circleMarker(ll, { ...towns(), radius: 2, interactive: false, renderer: lines }), interactive: false }).addTo(m), towns]);
  const redo = () => drawn.forEach(([l, s]) => l.setStyle(s())), off = onTheme(redo); restyle.add(redo); m.on('unload', () => { off(); restyle.delete(redo); });
  if (!chennai) return;
  // The state map still works when the Chennai street layers are not installed.
  const street = await Promise.allSettled(['osm-waterbodies', 'osm-waterways', 'osm-roads'].map(get));
  if (!m.getPane('base')) return;
  const [bodies, ways, roads] = street.map(s => (s.status === 'fulfilled' ? s.value : null));
  if (bodies) add(bodies, lines, () => ({ color: ink().river, weight: 0.5, fillColor: ink().lake, fillOpacity: 1 }));
  if (ways) add(ways, lines, () => ({ color: ink().river, weight: 1 }));
  if (roads) add(roads, lines, () => f => ({ color: ink().road, weight: ROAD[f?.properties?.c] ?? 0.5 }));
  if (roads || ways || bodies) m.attributionControl.addAttribution('Chennai roads and water © OpenStreetMap contributors (ODbL)');
}

/** An incident on a map. A labelled button, not a coloured dot, so it can be read and reached with the keyboard. */
export const incidentMarker = (i: { number: number; title: string; priority: string; status: string; lat: number | null; lng: number | null }, open: () => void) => {
  const el = document.createElement('span'); el.className = `incident-pin ${i.priority}`; el.textContent = `${i.priority === 'critical' ? '! ' : ''}#${i.number}`; const name = `#${i.number} ${i.title} (${nice(i.priority)}, ${nice(i.status)})`; const tip = document.createElement('span'); tip.textContent = name;
  return L.marker([i.lat!, i.lng!], { alt: name, icon: L.divIcon({ className: '', html: el, iconSize: [0, 0] }) }).bindTooltip(tip, { offset: [0, -14], direction: 'top' }).on('click', e => { L.DomEvent.stopPropagation(e); open(); }).on('keypress', e => { if ((e as L.LeafletKeyboardEvent).originalEvent.key === 'Enter') open(); });
};
