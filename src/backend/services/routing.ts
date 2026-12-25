import { z } from 'zod';

export interface RouteResult {
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  distanceM: number;
  durationS: number;
}
export interface RouteStep {
  turn: 'start' | 'on' | 'left' | 'right';
  road: string | null;
  c: string;
  km: number;
  at?: [number, number];
}
export interface RouteOption extends RouteResult {
  kind: 'quickest' | 'higher' | 'other';
  lowKm: number;
  radar2015Km: number | null;
  lowestGroundM: number | null;
  steps: RouteStep[];
}
export interface RoutePlan {
  options: RouteOption[];
  startGapM: number;
  endGapM: number;
  roads?: 'all_streets' | 'main_roads_only';
}
export interface RoutingProvider {
  name: string;
  route(from: [number, number], to: [number, number], signal: AbortSignal): Promise<RouteResult>;
  /** Several routes with turn-by-turn steps, keeping out of circles the person drew. Null when no road joins the two places. */
  plan?(
    from: [number, number],
    to: [number, number],
    avoid: { lat: number; lng: number; radiusM: number }[],
    travel?: 'auto' | 'motor_scooter' | 'pedestrian',
  ): Promise<RoutePlan | null>;
  /** Area that can be reached within each number of minutes on open roads. */
  reach?(
    at: [number, number],
    minutes: number[],
    travel?: 'auto' | 'motor_scooter' | 'pedestrian',
  ): Promise<GeoJSON.FeatureCollection>;
}

const osrmSchema = z.object({
  code: z.string(),
  routes: z
    .array(
      z.object({
        distance: z.number().nonnegative(),
        duration: z.number().nonnegative(),
        geometry: z.object({
          type: z.literal('LineString'),
          coordinates: z.array(z.tuple([z.number(), z.number()])).min(2),
        }),
      }),
    )
    .min(1),
});

/** Plain OSRM HTTP API. The base URL comes only from server configuration (never from a request: no SSRF). */
export function createOsrmProvider(baseUrl: string): RoutingProvider {
  return {
    name: 'osrm',
    async route([fromLat, fromLng], [toLat, toLng], signal) {
      const url = new URL(`/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}`, baseUrl);
      url.search = 'overview=full&geometries=geojson&steps=false';
      const r = await fetch(url, { signal });
      if (!r.ok) throw new Error(`osrm_http_${r.status}`);
      const parsed = osrmSchema.parse(await r.json());
      if (parsed.code !== 'Ok') throw new Error(`osrm_${parsed.code}`);
      const best = parsed.routes[0];
      return {
        geometry: best.geometry as RouteResult['geometry'],
        distanceM: best.distance,
        durationS: best.duration,
      };
    },
  };
}
