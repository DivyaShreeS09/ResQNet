import { loadTwin } from './twinData.js';
import type { RoutePlan, RouteOption, RouteStep, RoutingProvider } from './routing.js';
import type { TwinData } from '../../shared/simulation.js';

/** Assumed average speeds in km/h. The map holds no speeds, so times are rough. */
const SPEED: Record<string, number> = { motorway: 60, trunk: 45, primary: 35, secondary: 30, tertiary: 25 },
  FAST = 60;
const LOW_M = 3,
  R = 6371008.8,
  rad = Math.PI / 180;
interface Edge {
  to: number;
  m: number;
  road: number;
  wet: boolean;
  low: boolean;
}
interface Graph {
  d: TwinData;
  pts: [number, number][];
  adj: Edge[][];
  main: Uint8Array;
}
export interface Avoid {
  lat: number;
  lng: number;
  radiusM: number;
}
const dist = (a: [number, number], b: [number, number]) =>
  Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * rad), b[1] - a[1]) * rad * R; // exact enough at city scale
const groundM = (d: TwinData, [x, y]: [number, number]) => {
  const c = Math.floor((x - d.west) / d.stepDeg),
    r = Math.floor((d.north - y) / d.stepDeg);
  return c < 0 || r < 0 || c >= d.width || r >= d.height ? null : d.grid[r * d.width + c] / 10;
};

export function buildGraph(d: TwinData): Graph {
  const ids = new Map<string, number>(),
    pts: [number, number][] = [],
    adj: Edge[][] = [],
    node = (p: [number, number]) => {
      const k = `${p[0]},${p[1]}`;
      let i = ids.get(k);
      if (i === undefined) {
        i = pts.length;
        ids.set(k, i);
        pts.push(p);
        adj.push([]);
      }
      return i;
    };
  const seen2015 = ([x, y]: [number, number]) => {
    const k = d.radar2015;
    if (!k) return false;
    const c = Math.floor((x - d.west) / k.stepDeg),
      r = Math.floor((d.north - y) / k.stepDeg);
    return c >= 0 && r >= 0 && c < k.width && r < k.height && k.mask[r * k.width + c] === 1;
  };
  d.roads.forEach((r, road) => {
    for (let i = 1; i < r.line.length; i++) {
      const a = node(r.line[i - 1]),
        b = node(r.line[i]);
      if (a === b) continue;
      const mid: [number, number] = [(pts[a][0] + pts[b][0]) / 2, (pts[a][1] + pts[b][1]) / 2],
        m = dist(pts[a], pts[b]),
        wet = seen2015(mid),
        h = groundM(d, mid),
        low = h !== null && h < LOW_M;
      adj[a].push({ to: b, m, road, wet, low });
      adj[b].push({ to: a, m, road, wet, low });
    }
  });
  const main = new Uint8Array(pts.length),
    done = new Uint8Array(pts.length);
  let best: number[] = []; // only the largest connected part is offered as a start or end
  for (let i = 0; i < pts.length; i++)
    if (!done[i]) {
      const part = [i];
      done[i] = 1;
      for (let k = 0; k < part.length; k++)
        for (const e of adj[part[k]])
          if (!done[e.to]) {
            done[e.to] = 1;
            part.push(e.to);
          }
      if (part.length > best.length) best = part;
    }
  best.forEach(i => {
    main[i] = 1;
  });
  return { d, pts, adj, main };
}
const nearest = (g: Graph, p: [number, number]) => {
  let best = -1,
    m = Infinity;
  for (let i = 0; i < g.pts.length; i++)
    if (g.main[i]) {
      const x = dist(p, g.pts[i]);
      if (x < m) {
        m = x;
        best = i;
      }
    }
  return { i: best, m };
};

/** A* over the main roads by assumed travel time. `weight` makes a stretch less attractive; Infinity closes it. */
function search(
  g: Graph,
  from: number,
  to: number,
  weight: (a: number, e: Edge) => number,
): { a: number; e: Edge }[] | null {
  const cost = new Float64Array(g.pts.length).fill(Infinity),
    prev = new Map<number, { a: number; e: Edge }>(),
    shut = new Uint8Array(g.pts.length),
    heap: [number, number][] = [];
  const push = (x: [number, number]) => {
    heap.push(x);
    let i = heap.length - 1;
    while (i) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0],
      last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= heap.length) break;
        if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++;
        if (heap[i][0] <= heap[c][0]) break;
        [heap[c], heap[i]] = [heap[i], heap[c]];
        i = c;
      }
    }
    return top;
  };
  const guess = (i: number) => dist(g.pts[i], g.pts[to]) / FAST;
  cost[from] = 0;
  push([guess(from), from]);
  while (heap.length) {
    const [, a] = pop();
    if (a === to) break;
    if (shut[a]) continue;
    shut[a] = 1;
    for (const e of g.adj[a]) {
      const c = cost[a] + (e.m / (SPEED[g.d.roads[e.road].c] ?? 25)) * weight(a, e);
      if (c < cost[e.to]) {
        cost[e.to] = c;
        prev.set(e.to, { a, e });
        push([c + guess(e.to), e.to]);
      }
    }
  }
  if (cost[to] === Infinity) return null;
  const path: { a: number; e: Edge }[] = [];
  for (let i = to; i !== from;) {
    const p = prev.get(i)!;
    path.unshift(p);
    i = p.a;
  }
  return path;
}
function describe(g: Graph, path: { a: number; e: Edge }[], kind: RouteOption['kind']): RouteOption {
  const line = [g.pts[path[0].a], ...path.map(p => g.pts[p.e.to])],
    sum = (f: (e: Edge) => boolean) => path.reduce((m, p) => m + (f(p.e) ? p.e.m : 0), 0),
    km = (m: number) => Math.round(m / 100) / 10;
  const steps: (RouteStep & { m: number; out: number })[] = [];
  const bearing = (a: [number, number], b: [number, number]) =>
    Math.atan2((b[0] - a[0]) * Math.cos(a[1] * rad), b[1] - a[1]) / rad;
  path.forEach((p, i) => {
    const r = g.d.roads[p.e.road],
      last = steps.at(-1),
      dir = bearing(line[i], line[i + 1]);
    if (last && last.road === (r.n ?? null) && (r.n || last.c === r.c)) {
      last.m += p.e.m;
      last.out = dir;
      return;
    }
    const turn = last ? ((dir - last.out + 540) % 360) - 180 : 0;
    steps.push({
      turn: !last ? 'start' : Math.abs(turn) < 30 ? 'on' : turn > 0 ? 'right' : 'left',
      road: r.n ?? null,
      c: r.c,
      m: p.e.m,
      km: 0,
      out: dir,
    });
  });
  const kept: typeof steps = [];
  for (const s of steps) {
    const last = kept.at(-1);
    if (last && s.m < 60) {
      last.m += s.m;
      last.out = s.out;
    } else if (last && last.road === s.road && last.c === s.c) {
      last.m += s.m;
      last.out = s.out;
    } else kept.push(s);
  } // tiny link roads are folded into the road before them
  const heights = line.map(p => groundM(g.d, p)).filter((h): h is number => h !== null);
  return {
    kind,
    geometry: { type: 'LineString', coordinates: line },
    distanceM: sum(() => true),
    durationS: path.reduce((s, p) => s + p.e.m / ((SPEED[g.d.roads[p.e.road].c] ?? 25) / 3.6), 0),
    lowKm: km(sum(e => e.low)),
    radar2015Km: g.d.radar2015 ? km(sum(e => e.wet)) : null,
    lowestGroundM: heights.length ? Math.min(...heights) : null,
    steps: kept.map(({ m, out: _out, ...s }) => ({ ...s, km: Math.round(m / 10) / 100 })),
  };
}
export function planRoutes(
  g: Graph,
  from: [number, number],
  to: [number, number],
  avoid: Avoid[] = [],
): RoutePlan | null {
  const a = nearest(g, [from[1], from[0]]),
    b = nearest(g, [to[1], to[0]]);
  if (a.m > 3000 || b.m > 3000 || a.i === b.i) return null;
  const closed = (e: { a: number; e: Edge }) =>
      avoid.some(
        z =>
          dist(g.pts[e.a], [z.lng, z.lat]) <= z.radiusM || dist(g.pts[e.e.to], [z.lng, z.lat]) <= z.radiusM,
      ),
    shut = (x: number, e: Edge) => (avoid.length && closed({ a: x, e }) ? Infinity : 1);
  const main = search(g, a.i, b.i, shut);
  if (!main) return null;
  const paths: { p: typeof main; kind: RouteOption['kind'] }[] = [{ p: main, kind: 'quickest' }];
  const len = (p: typeof main) => p.reduce((m, x) => m + x.e.m, 0),
    key = (x: { a: number; e: Edge }) => (x.a < x.e.to ? `${x.a}-${x.e.to}` : `${x.e.to}-${x.a}`),
    used = new Map<string, number>();
  const offer = (p: typeof main | null, kind: RouteOption['kind']) => {
    if (!p || len(p) > 2 * len(main)) return;
    if (
      paths.every(q => {
        const s = new Set(q.p.map(key));
        return p.reduce((m, x) => m + (s.has(key(x)) ? x.e.m : 0), 0) / len(p) < 0.75;
      })
    )
      paths.push({ p, kind });
  };
  if (main.some(x => x.e.low || x.e.wet))
    offer(
      search(g, a.i, b.i, (x, e) => shut(x, e) * (e.wet ? 8 : e.low ? 4 : 1)),
      'higher',
    );
  for (let k = 0; k < 4 && paths.length < 3; k++) {
    for (const x of paths.at(-1)!.p) used.set(key(x), (used.get(key(x)) ?? 1) * 1.6);
    offer(
      search(g, a.i, b.i, (x, e) => shut(x, e) * (used.get(key({ a: x, e })) ?? 1)),
      'other',
    );
  } // roads already offered are made less attractive
  return {
    options: paths.map(x => describe(g, x.p, x.kind)),
    startGapM: Math.round(a.m),
    endGapM: Math.round(b.m),
  };
}

/** Routes over the main roads stored on this server. Nothing leaves the machine. */
export function createLocalRoads(load: () => Promise<TwinData | null> = loadTwin): RoutingProvider {
  let g: Promise<Graph | null> | null = null;
  const graph = () => (g ??= load().then(d => (d && d.roads.length ? buildGraph(d) : null)));
  return {
    name: 'local_main_roads',
    plan: async (from, to, avoid) => {
      const x = await graph();
      if (!x) throw new Error('road_layer_not_installed');
      return planRoutes(x, from, to, avoid);
    },
    route: async (from, to) => {
      const x = await graph(),
        r = x && planRoutes(x, from, to)?.options[0];
      if (!r) throw new Error('no_route');
      return r;
    },
  };
}
