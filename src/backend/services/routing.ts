import { z } from 'zod';
import { loadTwin } from './twinData.js';
import { type Avoid } from './roadGraph.js';
import { type TwinData } from '../../shared/simulation.js';

interface RouteResult {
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
  /** Driving time from each start to one place, on open and dry roads. Null where no road joins them. */
  times?(
    from: [number, number][],
    to: [number, number],
    signal: AbortSignal,
  ): Promise<({ minutes: number; km: number } | null)[]>;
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

const leg = z.object({
  shape: z.string(),
  summary: z.object({ length: z.number(), time: z.number() }),
  maneuvers: z.array(
    z.object({
      type: z.number(),
      length: z.number(),
      street_names: z.array(z.string()).optional(),
      begin_shape_index: z.number(),
      end_shape_index: z.number(),
    }),
  ),
});
const trip = z.object({
  legs: z.array(leg).min(1),
  summary: z.object({ length: z.number(), time: z.number() }),
});
const reply = z.object({ trip, alternates: z.array(z.object({ trip })).optional() });
/** Encoded polyline with six decimals, as this engine writes it. Returns [lng, lat]. */
function decode6(s: string): [number, number][] {
  const out: [number, number][] = [];
  let i = 0,
    lat = 0,
    lng = 0;
  const next = () => {
    let b,
      shift = 0,
      v = 0;
    do {
      b = s.charCodeAt(i++) - 63;
      v |= (b & 31) << shift;
      shift += 5;
    } while (b >= 32);
    return v & 1 ? ~(v >> 1) : v >> 1;
  };
  while (i < s.length) {
    lat += next();
    lng += next();
    out.push([lng / 1e6, lat / 1e6]);
  }
  return out;
}
const RIGHT = new Set([9, 10, 11, 18, 20, 23, 37]),
  LEFT = new Set([14, 15, 16, 19, 21, 24, 38]),
  rad = Math.PI / 180;
const metres = (a: [number, number], b: [number, number]) =>
  Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * rad), b[1] - a[1]) * rad * 6371008.8;
/** Facts about the ground under a line. Only the Chennai terrain window is held; elsewhere they are unknown, not zero. */
function ground(d: TwinData | null, line: [number, number][]) {
  let low = 0,
    wet = 0,
    inside = 0,
    total = 0,
    min: number | null = null;
  for (let i = 1; i < line.length; i++) {
    const m = metres(line[i - 1], line[i]),
      x = (line[i][0] + line[i - 1][0]) / 2,
      y = (line[i][1] + line[i - 1][1]) / 2;
    total += m;
    if (!d) continue;
    const c = Math.floor((x - d.west) / d.stepDeg),
      r = Math.floor((d.north - y) / d.stepDeg);
    if (c < 0 || r < 0 || c >= d.width || r >= d.height) continue;
    inside += m;
    const h = d.grid[r * d.width + c] / 10;
    if (h < 3) low += m;
    if (min === null || h < min) min = h;
    const k = d.radar2015;
    if (k) {
      const cc = Math.floor((x - d.west) / k.stepDeg),
        rr = Math.floor((d.north - y) / k.stepDeg);
      if (cc >= 0 && rr >= 0 && cc < k.width && rr < k.height && k.mask[rr * k.width + cc]) wet += m;
    }
  }
  const known = total > 0 && inside / total > 0.95,
    km = (m: number) => Math.round(m / 100) / 10;
  return {
    lowKm: known ? km(low) : 0,
    radar2015Km: known && d?.radar2015 ? km(wet) : null,
    lowestGroundM: known ? min : null,
  };
}
const circle = (a: Avoid) =>
  Array.from({ length: 17 }, (_, i) => {
    const t = (i / 16) * 2 * Math.PI;
    return [
      a.lng + (a.radiusM * Math.cos(t)) / (111320 * Math.cos(a.lat * rad)),
      a.lat + (a.radiusM * Math.sin(t)) / 110574,
    ];
  });
type Travel = 'auto' | 'motor_scooter' | 'pedestrian';

/** Every mapped street of Tamil Nadu, through a routing engine run by this deployment. The address comes only from configuration. */
export function createStreets(base: string, spare: RoutingProvider | null): RoutingProvider {
  async function ask(
    from: [number, number],
    to: [number, number],
    avoid: Avoid[],
    travel: Travel,
    signal: AbortSignal,
  ): Promise<RoutePlan | null> {
    const r = await fetch(new URL('/route', base), {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        locations: [from, to].map(([lat, lon]) => ({ lat, lon, radius: 50, search_cutoff: 3000 })),
        costing: travel,
        alternates: 2,
        units: 'kilometers',
        ...(avoid.length ? { exclude_polygons: avoid.map(circle) } : {}),
      }),
    });
    if (r.status === 400) return null;
    if (!r.ok) throw new Error(`streets_http_${r.status}`); // 400: no road there, or none that keeps out of the circles
    const x = reply.parse(await r.json()),
      d = await loadTwin().catch(() => null);
    const make = (t: z.infer<typeof trip>, i: number): RouteOption => {
      const l = t.legs[0],
        line = decode6(l.shape),
        steps: RouteStep[] = [];
      for (const m of l.maneuvers) {
        if (m.type >= 4 && m.type <= 6) continue;
        const road = m.street_names?.[0] ?? null,
          turn = !steps.length ? 'start' : RIGHT.has(m.type) ? 'right' : LEFT.has(m.type) ? 'left' : 'on',
          last = steps.at(-1);
        if (last && turn === 'on' && last.road === road) {
          last.km = Math.round((last.km + m.length) * 100) / 100;
          continue;
        }
        steps.push({
          turn,
          road,
          c: 'street',
          km: Math.round(m.length * 100) / 100,
          at: line[m.begin_shape_index],
        });
      }
      return {
        kind: i ? 'other' : 'quickest',
        geometry: { type: 'LineString', coordinates: line },
        distanceM: t.summary.length * 1000,
        durationS: t.summary.time,
        ...ground(d, line),
        steps,
      };
    };
    const options = [x.trip, ...(x.alternates ?? []).map(a => a.trip)].map(make),
      ends = options[0].geometry.coordinates;
    if (options.length > 1 && options[0].lowestGroundM !== null) {
      const worst = (o: RouteOption) => o.lowKm + 2 * (o.radar2015Km ?? 0),
        best = options.slice(1).sort((a, b) => worst(a) - worst(b))[0];
      if (worst(best) < worst(options[0]) - 0.2) best.kind = 'higher';
    }
    return {
      options,
      startGapM: Math.round(metres([from[1], from[0]], ends[0])),
      endGapM: Math.round(metres([to[1], to[0]], ends.at(-1)!)),
      roads: 'all_streets',
    };
  }
  return {
    name: 'local_streets',
    async plan(from, to, avoid, travel = 'auto') {
      try {
        return await ask(from, to, avoid, travel, AbortSignal.timeout(8000));
      } catch (e) {
        if (!spare?.plan) throw e;
        const p = await spare.plan(from, to, avoid);
        return p && { ...p, roads: 'main_roads_only' };
      }
    }, // the built-in main-road engine answers when the street engine is down
    async route(from, to, signal) {
      const p = await ask(from, to, [], 'auto', signal);
      if (!p) throw new Error('no_route');
      return p.options[0];
    },
    async times(from, to, signal) {
      const at = ([lat, lon]: [number, number]) => ({ lat, lon, radius: 50, search_cutoff: 3000 });
      const r = await fetch(new URL('/sources_to_targets', base), {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sources: from.map(at),
          targets: [at(to)],
          costing: 'auto',
          units: 'kilometers',
        }),
      });
      if (!r.ok) throw new Error(`streets_http_${r.status}`);
      const x = z
        .object({
          sources_to_targets: z.array(
            z.array(z.object({ time: z.number().nullable(), distance: z.number().nullable() })).length(1),
          ),
        })
        .parse(await r.json()).sources_to_targets;
      if (x.length !== from.length) throw new Error('streets_short_answer');
      return x.map(([c]) =>
        c.time === null || c.distance === null ? null : { minutes: c.time / 60, km: c.distance },
      );
    },
    async reach(at, minutes, travel = 'auto') {
      const r = await fetch(new URL('/isochrone', base), {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          locations: [{ lat: at[0], lon: at[1] }],
          costing: travel,
          contours: minutes.map(time => ({ time })),
          polygons: true,
          denoise: 0.5,
          generalize: 40,
        }),
      });
      if (!r.ok) throw new Error(`streets_http_${r.status}`);
      return z
        .object({ type: z.literal('FeatureCollection'), features: z.array(z.any()) })
        .parse(await r.json()) as unknown as GeoJSON.FeatureCollection;
    },
  };
}
