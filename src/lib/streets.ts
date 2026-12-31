import type L from 'leaflet';
import type { Photo } from './streetStyle';

/** What both ways of drawing the street map share: on the graphics card (streetMap.ts) and on a plain canvas (canvasMap.ts). */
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
  photo: { wide: Photo; detail: Photo | null } | null;
}
export interface Streets {
  remove(): void;
  redo(l: Look): void;
  pick(at: L.LatLng): Picked | null;
  labels(): string[];
}
