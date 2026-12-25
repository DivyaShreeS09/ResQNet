import type { TwinData } from '../shared/simulation.js';
import {
  FRAMES,
  type Asset,
  type AssetKind,
  type AssetStatus,
  type CascadeInput,
  type CascadeResult,
  type Dependency,
  type Impact,
  type Link,
  type Reason,
  type Strategy,
  type StrategyKey,
} from '../shared/cascade.js';
import { metres, spreadFromSea } from './scenario.js';
import { cellAt, crossings, pond } from './water.js';

type Node = Pick<Asset, 'id' | 'kind' | 'name' | 'lat' | 'lng' | 'groundM' | 'assumed'> & {
  line?: [number, number][];
};
interface Edge extends Link {
  effect: 'FAILED' | 'DISRUPTED' | null;
} // null: the place is only put at risk
interface Hit {
  atMin: number;
  reason: Reason;
}
const HORIZON = 1440,
  ORDER: Record<string, 1 | 2 | 3> = {
    hospital: 1,
    fire_station: 1,
    power_substation: 1,
    relief: 2,
    bridge: 2,
    road: 2,
    water: 2,
    police: 2,
    station: 2,
    telecom: 2,
    drain: 3,
    power_plant: 3,
  };

/** Real mapped places around the chosen point, plus three services that are not mapped and are marked as assumed. */
function build(d: TwinData, s: CascadeInput): { nodes: Node[]; edges: Edge[] } {
  const far = (p: { lat: number; lng: number }) => metres(s.at.lat, s.at.lng, p.lat, p.lng),
    r = s.radiusKm * 1000,
    ground = (lat: number, lng: number) => {
      const i = cellAt(d, lat, lng);
      return i < 0 ? null : d.grid[i] / 10;
    };
  const pick = (
    kind: AssetKind,
    from: { id: string; name: string | null; lat: number; lng: number }[],
    n: number,
    limit = r,
  ): Node[] => {
    const seen = new Set<string>();
    return from
      .map(p => ({ p, m: far(p) }))
      .filter(x => x.m <= limit)
      .sort((a, b) => Number(!a.p.name) - Number(!b.p.name) || a.m - b.m)
      .filter(x => !x.p.name || (!seen.has(x.p.name) && seen.add(x.p.name)))
      .slice(0, n)
      .map(({ p }) => ({
        id: p.id,
        kind,
        name: p.name,
        lat: p.lat,
        lng: p.lng,
        groundM: ground(p.lat, p.lng),
        assumed: false,
      }));
  };
  const of = (k: string) => d.places.filter(p => p.kind === k),
    byName = new Map<string, { km: number; line: [number, number][] }>();
  for (const x of d.roads)
    if (x.n && x.c !== 'tertiary') {
      const pts = x.line.filter(([ln, la]) => far({ lat: la, lng: ln }) <= r);
      if (pts.length > 1) {
        const e = byName.get(x.n) ?? { km: 0, line: [] };
        e.km += metres(pts[0][1], pts[0][0], pts.at(-1)![1], pts.at(-1)![0]);
        e.line.push(...pts);
        byName.set(x.n, e);
      }
    }
  const roads: Node[] = [...byName]
    .sort((a, b) => b[1].km - a[1].km)
    .slice(0, 4)
    .map(([name, e]) => {
      const p = e.line.reduce((a, b) =>
        far({ lat: a[1], lng: a[0] }) <= far({ lat: b[1], lng: b[0] }) ? a : b,
      );
      return {
        id: `road/${name}`,
        kind: 'road',
        name,
        lat: p[1],
        lng: p[0],
        groundM: ground(p[1], p[0]),
        assumed: false,
        line: e.line,
      };
    });
  const bridges: Node[] = crossings(d)
    .filter(c => roads.some(x => x.name === c.name) && far(c) <= r)
    .slice(0, 2)
    .map(c => ({
      id: `bridge/${c.name}`,
      kind: 'bridge',
      name: c.name,
      lat: c.lat,
      lng: c.lng,
      groundM: ground(c.lat, c.lng),
      assumed: false,
    }));
  const subs = pick('power_substation', of('power_substation'), 4, Math.max(r, 6000)),
    plants = pick(
      'power_plant',
      of('power_plant').filter(p => p.name && !/solar|wind/i.test(p.name)),
      1,
      60_000,
    ),
    hosp = pick('hospital', of('hospital'), 6),
    pol = pick('police', of('police'), 2),
    fire = pick('fire_station', of('fire_station'), 1, Math.max(r, 8000)),
    relief = pick('relief', d.buildings ?? [], 2, Math.max(r, 6000));
  const assumed = (kind: AssetKind): Node => ({
      id: `assumed/${kind}`,
      kind,
      name: null,
      ...s.at,
      groundM: null,
      assumed: true,
    }),
    site = (kind: AssetKind, k: string) =>
      pick(
        kind,
        (d.sites ?? []).filter(p => p.kind === k),
        1,
        12_000,
      )[0] ?? assumed(kind),
    tel = site('telecom', 'telecom'),
    wat = site('water', 'waterworks'),
    rail = pick(
      'station',
      (d.sites ?? []).filter(p => p.kind === 'rail'),
      2,
    ),
    drain = assumed('drain');
  const edges: Edge[] = [],
    near = (p: Node, from: Node[]) =>
      from.length
        ? from.reduce((a, b) =>
            metres(p.lat, p.lng, a.lat, a.lng) <= metres(p.lat, p.lng, b.lat, b.lng) ? a : b,
          )
        : null;
  const link = (from: Node | null, to: Node, kind: Dependency, hours: number, effect: Edge['effect']) => {
    if (from) edges.push({ from: from.id, to: to.id, kind, bufferMin: Math.round(hours * 60), effect });
  };
  for (const x of subs) link(plants[0] ?? null, x, 'feed', 0, null);
  for (const x of [...hosp, ...pol, ...fire, ...relief]) {
    link(
      near(x, subs),
      x,
      'power',
      x.kind === 'hospital' ? s.backupHours : x.kind === 'relief' ? 0 : 2,
      x.kind === 'hospital' ? 'FAILED' : 'DISRUPTED',
    );
    link(near(x, roads), x, 'access', 0, 'DISRUPTED');
    if (x.kind !== 'relief') link(tel, x, 'telecom', 0, 'DISRUPTED');
    if (x.kind === 'hospital' || x.kind === 'relief')
      link(wat, x, 'water', x.kind === 'hospital' ? 12 : 6, 'DISRUPTED');
  }
  for (const x of rail) {
    link(near(x, subs), x, 'power', 1, 'FAILED');
    link(near(x, roads), x, 'access', 0, 'DISRUPTED');
  }
  link(near(tel, subs), tel, 'power', 4, 'FAILED');
  link(near(wat, subs), wat, 'power', 0, 'FAILED');
  link(near(drain, subs), drain, 'power', 0, 'FAILED');
  if (s.hazard === 'flood' || s.hazard === 'cyclone') {
    const low = [...roads].sort((a, b) => (a.groundM ?? 99) - (b.groundM ?? 99))[0];
    if (low) link(drain, low, 'drainage', 1, 'DISRUPTED');
  }
  for (const b of bridges)
    link(
      b,
      roads.find(x => x.name === b.name)!,
      'crossing',
      0,
      'DISRUPTED',
    );
  return {
    nodes: [
      ...subs,
      ...plants,
      ...bridges,
      ...roads,
      ...rail,
      tel,
      wat,
      drain,
      ...hosp,
      ...fire,
      ...pol,
      ...relief,
    ],
    edges,
  };
}

/** What the hazard itself does to each place, and when. */
function strike(
  d: TwinData,
  s: CascadeInput,
  nodes: Node[],
): { hits: Map<string, Hit>; derived: CascadeResult['derived'] } {
  const hits = new Map<string, Hit>();
  let derived: CascadeResult['derived'] = null;
  const here = nodes.filter(n => !n.assumed);
  const cells = (n: Node) =>
    (n.line ?? [[n.lng, n.lat] as [number, number]]).map(([ln, la]) => cellAt(d, la, ln)).filter(i => i >= 0);
  const wet = (n: Node, test: (i: number) => boolean) => {
    const c = cells(n),
      k = c.filter(test).length;
    return c.length && k / c.length >= (n.line ? 0.1 : 1e-9) ? Math.round((100 * k) / c.length) : 0;
  };
  if (s.hazard === 'flood') {
    const { sea } = spreadFromSea(d, 0);
    for (const t of FRAMES) {
      if (t === 0) continue;
      const depth = pond(
        d,
        sea,
        { rainMmHr: s.a, releaseM3s: s.b, blockagePct: 50, highTide: false, drainMmHr: 25, channelM3s: 800 },
        Math.min(t / 60, 6),
      );
      for (const n of here)
        if (!hits.has(n.id)) {
          const w = wet(n, i => depth[i] >= 0.3);
          if (w)
            hits.set(n.id, {
              atMin: t,
              reason: n.line ? { k: 'road_pond', v: [w] } : { k: 'pond', v: [n.groundM ?? '?'] },
            });
        }
    }
  } else if (s.hazard === 'tsunami' || s.hazard === 'cyclone') {
    const { sea, joined } = spreadFromSea(d, s.hazard === 'tsunami' ? s.a : s.b),
      at = s.hazard === 'tsunami' ? s.b : 180;
    for (const n of here) {
      if (wet(n, i => !sea[i] && joined[i] === 1))
        hits.set(n.id, { atMin: at, reason: { k: 'surge', v: [n.groundM ?? '?'] } });
      else if (s.hazard === 'cyclone' && n.kind === 'power_substation' && s.a >= 120)
        hits.set(n.id, { atMin: 60, reason: { k: 'wind', v: [120] } });
    }
  } else if (s.hazard === 'earthquake') {
    const intensity = Math.round((1.5 * s.a - 3.5 * Math.log10(Math.hypot(s.b, 10)) + 3) * 10) / 10;
    derived = { k: 'intensity', v: intensity }; // Shebalin form, generic coefficients, 10 km deep
    const limit: Partial<Record<AssetKind, number>> = {
      power_substation: 7.5,
      bridge: 7.5,
      hospital: 8,
      relief: 8,
      road: 9,
    };
    for (const n of here)
      if (intensity >= (limit[n.kind] ?? 8.5))
        hits.set(n.id, { atMin: 0, reason: { k: 'shake', v: [intensity] } });
  } else if (s.hazard === 'wildfire') {
    const reach = Math.round(s.a * (1 + s.b / 50));
    derived = { k: 'reach', v: reach }; // assumed: 50 km/h of wind doubles the reach in three hours
    for (const n of here) {
      const m = metres(s.at.lat, s.at.lng, n.lat, n.lng);
      if (m <= reach) hits.set(n.id, { atMin: m <= s.a ? 0 : 180, reason: { k: 'fire', v: [reach] } });
    }
  } else {
    const limit = Math.round(s.b * (1 - (0.3 * s.a) / 100) * 10) / 10;
    derived = { k: 'slope', v: limit };
    const run = d.stepDeg * 111_195; // assumed: fully wet soil moves on slopes 30% gentler
    const steep = (i: number) =>
      [1, -1, d.width, -d.width].some(
        o =>
          i + o >= 0 &&
          i + o < d.grid.length &&
          (Math.atan(Math.abs(d.grid[i + o] - d.grid[i]) / 10 / run) * 180) / Math.PI >= limit,
      );
    for (const n of here)
      if (cells(n).some(steep)) hits.set(n.id, { atMin: 30, reason: { k: 'slope', v: [limit] } });
  }
  return { hits, derived };
}

function spread(nodes: Node[], edges: Edge[], hits: Map<string, Hit>, s: CascadeInput) {
  const shield = new Set(s.protect),
    by = new Map(nodes.map(n => [n.id, n])),
    label = (id: string) => by.get(id)?.name ?? id;
  const fail = new Map<string, { at: number; level: number }>(),
    upset = new Map<string, number[]>(),
    impacts: Impact[] = [],
    queue: Impact[] = [];
  const add = (x: Omit<Impact, 'priority'>) => {
    if (x.atMin <= HORIZON && !shield.has(x.to))
      queue.push({ ...x, priority: ORDER[by.get(x.to)!.kind] ?? 3 });
  };
  for (const id of s.offline)
    if (by.has(id))
      add({
        from: null,
        to: id,
        kind: null,
        atMin: 0,
        effect: 'FAILED',
        level: 1,
        reason: { k: 'forced', v: [] },
      });
  for (const [id, h] of hits)
    add({ from: null, to: id, kind: null, atMin: h.atMin, effect: 'FAILED', level: 1, reason: h.reason });
  while (queue.length) {
    queue.sort((a, b) => a.atMin - b.atMin || a.level - b.level);
    const x = queue.shift()!;
    if (fail.has(x.to)) continue;
    impacts.push(x);
    if (x.effect === 'DISRUPTED') {
      upset.set(x.to, [...(upset.get(x.to) ?? []), x.atMin]);
      continue;
    }
    fail.set(x.to, { at: x.atMin, level: x.level });
    for (const e of edges)
      if (e.from === x.to && e.effect)
        add({
          from: x.to,
          to: e.to,
          kind: e.kind,
          atMin: x.atMin + e.bufferMin,
          effect: e.effect,
          level: x.level + 1,
          reason: { k: e.kind, v: [label(x.to), e.bufferMin / 60] },
        });
  }
  const status = (n: Node, t: number): AssetStatus => {
    const f = fail.get(n.id);
    if (f && f.at <= t) return 'FAILED';
    const u = (upset.get(n.id) ?? []).filter(m => m <= t).length;
    if (u >= 2 && n.kind === 'hospital') return 'CRITICAL';
    if (u) return 'DISRUPTED';
    return edges.some(e => e.to === n.id && !shield.has(n.id) && (fail.get(e.from)?.at ?? Infinity) <= t)
      ? 'AT_RISK'
      : 'OPERATIONAL';
  };
  // Hours of lost service in 24 hours: a failed place counts fully, a disrupted one half. Every place counts the same.
  let loss = 0;
  for (const n of nodes) {
    const f = fail.get(n.id)?.at ?? HORIZON,
      u = Math.min(f, ...(upset.get(n.id) ?? [HORIZON]));
    loss += (HORIZON - f + (f - u) / 2) / 60;
  }
  return { fail, upset, impacts, status, loss: Math.round(loss * 10) / 10 };
}

export function runCascade(d: TwinData, s: CascadeInput): CascadeResult {
  const { nodes, edges } = build(d, s),
    { hits, derived } = strike(d, s, nodes),
    base = spread(nodes, edges, hits, s);
  const reach = (id: string, seen = new Set<string>()): Set<string> => {
    for (const x of base.impacts)
      if (x.from === id && !seen.has(x.to)) {
        seen.add(x.to);
        reach(x.to, seen);
      }
    return seen;
  };
  const assets: Asset[] = nodes.map(({ line: _line, ...n }) => {
    const mine = base.impacts.filter(x => x.to === n.id);
    return {
      ...n,
      reasons: mine.map(x => x.reason),
      failsAt: base.fail.get(n.id)?.at ?? null,
      disruptedAt:
        Math.min(...(base.upset.get(n.id) ?? [Infinity])) === Infinity
          ? null
          : Math.min(...base.upset.get(n.id)!),
      level: mine.length ? Math.min(...mine.map(x => x.level)) : null,
      downstream: reach(n.id).size,
      frames: FRAMES.map(t => base.status(n, t)),
    };
  });
  // Each option is run through the same engine and compared with doing nothing.
  const test = (
    key: StrategyKey,
    v: (string | number)[],
    protect: string[],
    backupHours: number,
  ): Strategy => {
    const alt = { ...s, protect: [...s.protect, ...protect], backupHours },
      e = edges.map(x =>
        x.kind === 'power' && nodes.find(n => n.id === x.to)!.kind === 'hospital'
          ? { ...x, bufferMin: Math.round(backupHours * 60) }
          : x,
      ),
      r = spread(nodes, e, hits, alt);
    return {
      key,
      v,
      protect,
      backupHours,
      lossHours: r.loss,
      avoidedHours: Math.round((base.loss - r.loss) * 10) / 10,
      hospitalsFailed: nodes.filter(n => n.kind === 'hospital' && r.fail.has(n.id)).length,
    };
  };
  const failing = (k: AssetKind) => nodes.filter(n => n.kind === k && base.fail.has(n.id)),
    best = (xs: Strategy[]) => xs.sort((a, b) => b.avoidedHours - a.avoidedHours)[0],
    name = (n: Node) => n.name ?? n.id,
    longer = Math.min(72, s.backupHours + 24);
  const sub = best(
      failing('power_substation').map(n => test('substation', [name(n)], [n.id], s.backupHours)),
    ),
    road = best(failing('road').map(n => test('road', [name(n)], [n.id], s.backupHours))),
    out: Strategy[] = [];
  if (sub) {
    const both = test('combined', [sub.v[0], 24], sub.protect, longer);
    out.push(sub);
    if (both.avoidedHours > sub.avoidedHours) out.push(both);
  }
  if (failing('hospital').length) out.push(test('generators', ['', 24], [], longer));
  if (road) out.push(road);
  const chain: string[] = [];
  let last = [...base.impacts].sort((a, b) => b.level - a.level || a.atMin - b.atMin)[0];
  while (last) {
    chain.unshift(last.to);
    const from = last.from;
    last = base.impacts.find(x => x.to === from && x.effect === 'FAILED')!;
  }
  return {
    assets,
    links: edges.map(({ effect: _effect, ...e }) => e),
    impacts: base.impacts,
    failed: FRAMES.map((_, i) => assets.filter(a => a.frames[i] === 'FAILED').length),
    baselineLossHours: base.loss,
    strategies: out.filter(x => x.avoidedHours > 0).sort((a, b) => b.avoidedHours - a.avoidedHours),
    derived,
    chain,
  };
}
