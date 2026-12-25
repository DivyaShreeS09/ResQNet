import type { TwinData } from './twin.js';

const R = 6371008.8,
  rad = Math.PI / 180;
/** Straight-line distance on a sphere. */
export function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const s =
    Math.sin(((bLat - aLat) * rad) / 2) ** 2 +
    Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
/** Index of the ground-height cell that holds a point, or -1 outside the held area. */
export const cellAt = (d: TwinData, lat: number, lng: number) => {
  const x = Math.floor((lng - d.west) / d.stepDeg),
    y = Math.floor((d.north - lat) / d.stepDeg);
  return x < 0 || y < 0 || x >= d.width || y >= d.height ? -1 : y * d.width + x;
};
