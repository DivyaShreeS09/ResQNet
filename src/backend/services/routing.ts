import { z } from 'zod';

export interface RouteResult { geometry: { type: 'LineString'; coordinates: [number, number][] }; distanceM: number; durationS: number }
export interface RoutingProvider { name: string; route(from: [number, number], to: [number, number], signal: AbortSignal): Promise<RouteResult> }

const osrmSchema = z.object({
  code: z.string(),
  routes: z.array(z.object({
    distance: z.number().nonnegative(), duration: z.number().nonnegative(),
    geometry: z.object({ type: z.literal('LineString'), coordinates: z.array(z.tuple([z.number(), z.number()])).min(2) }),
  })).min(1),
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
      return { geometry: best.geometry as RouteResult['geometry'], distanceM: best.distance, durationS: best.duration };
    },
  };
}
