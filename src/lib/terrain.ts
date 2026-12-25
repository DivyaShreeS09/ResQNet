import { api } from './api';
import { t as tr } from './i18n';

export interface Terrain {
  width: number;
  height: number;
  west: number;
  north: number;
  stepDeg: number;
  hillshadeBounds: [[number, number], [number, number]];
  source: string;
  note: string;
  grid: Int16Array;
}
let once: Promise<Terrain> | null = null;
/** Terrain heights stored on the ResQNet server (decimetres above sea level). */
export function loadTerrain(): Promise<Terrain> {
  return (once ??= Promise.all([
    api<Omit<Terrain, 'grid'>>('/basemap/terrain', { auth: false }),
    fetch('/api/basemap/terrain-grid.bin').then(r => {
      if (!r.ok) throw new Error(tr('Terrain is not installed on this server.'));
      return r.arrayBuffer();
    }),
  ])
    .then(([t, b]) => ({ ...t, grid: new Int16Array(b) }))
    .catch(e => {
      once = null;
      throw e;
    }));
}
export function heightAt(t: Terrain, lat: number, lng: number): number | null {
  const x = Math.floor((lng - t.west) / t.stepDeg),
    y = Math.floor((t.north - lat) / t.stepDeg);
  return x < 0 || y < 0 || x >= t.width || y >= t.height ? null : t.grid[y * t.width + x] / 10;
}
/** Every layer the map and the 3D view need. Fetching them once lets the service worker keep a copy. */
export const OFFLINE_LAYERS = [
  'states',
  'lakes',
  'rivers',
  'coast',
  'places',
  'osm-roads',
  'osm-waterways',
  'osm-waterbodies',
  'osm-districts',
  'osm-rail',
  'osm-footprints',
  'osm-infrastructure',
  'terrain',
  'terrain-grid.bin',
  'terrain-hillshade.png',
  'satellite',
  'satellite-chennai.webp',
];
