// Runs each engine on the installed terrain and roads with changed inputs, and re-calculates the results a second, independent way.
//   BASEMAP_DIR=... SCIENCE_DIR=... npx tsx scripts/evaluation/engine-check.mts <out.json>
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { loadTwin } from '../../src/backend/services/twinData';
import { buildGraph, planRoutes } from '../../src/backend/services/roadGraph';
import { runCascade } from '../../src/simulation/cascade';
import { runStudio, virtualSensors } from '../../src/simulation/studio';
import { spreadFromSea, metres } from '../../src/simulation/scenario';
import { pond } from '../../src/simulation/water';
import { matchEvents } from '../../src/backend/services/match';
import { command, rank } from '../../src/backend/services/agents';
import { DRILLS } from '../../src/simulation/drills';
import { CONTROLS, DISASTERS, HILLS, PLACES, type CascadeInput } from '../../src/shared/cascade';
import { STUDIO_START } from '../../src/shared/simulation';
import { PRESETS } from '../../src/shared/agents';

const d = (await loadTwin())!;
if (!d) throw new Error('BASEMAP_DIR has no terrain');
const out: any = {},
  bad: string[] = [];
const sha = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 12);
const need = (ok: boolean, what: string) => {
  console.log(ok ? 'ok  ' : 'FAIL', what);
  if (!ok) bad.push(what);
};
const rises = (xs: number[]) => xs.every((x, i) => !i || x >= xs[i - 1]) && xs.at(-1)! > xs[0];

// Simulation Studio
const st = (x: object) => runStudio(d, { ...STUDIO_START, ...x });
const start = st({});
out.studio = {
  start: { km2: start.km2, squares: start.squares, excessMm: start.excessMm, sha: sha(start) },
  rain: [20, 60, 110, 160, 200].map(v => [v, st({ rainMmHr: v }).km2]),
  blockage: [0, 25, 50, 75, 100].map(v => [v, st({ blockagePct: v }).km2]),
  hours: [1, 3, 6, 12].map(v => [v, st({ hours: v }).km2]),
  release: [100, 800, 1500, 2500, 3500].map(v => [v, st({ releaseM3s: v }).km2]),
  tide: [st({ highTide: false }).km2, start.km2],
};
need(sha(st({})) === out.studio.start.sha, 'studio: the same input gives the same result');
for (const k of ['rain', 'blockage', 'hours', 'release'])
  need(rises(out.studio[k].map((x: number[]) => x[1])), `studio: more ${k} never gives less water`);
{
  // water put in = water found, summed from the depth map
  const { sea } = spreadFromSea(d, 0),
    hours = 3,
    r = { ...STUDIO_START, highTide: false, releaseM3s: 100 },
    depth = pond(d, sea, r, hours);
  let land = 0,
    vol = 0;
  for (let i = 0; i < depth.length; i++)
    if (!sea[i]) {
      land++;
      vol += depth[i];
    }
  const put = (land * (r.rainMmHr - r.drainMmHr * (1 - r.blockagePct / 100)) * hours) / 1000;
  out.studio.volume = { put: Math.round(put), found: Math.round(vol) };
  need(Math.abs(vol / put - 1) < 1e-3, 'studio: no water is created or lost');
}
out.sensors = virtualSensors(d, STUDIO_START).map(s => [s.name, s.readings.at(-1)!.depthM]);

// Cascading impact: every failure must follow from the hazard, a switch, or an earlier failure plus its delay
const base = (h: (typeof DISASTERS)[number]): CascadeInput => ({
  hazard: h,
  a: CONTROLS[h][0].start,
  b: CONTROLS[h][1].start,
  at: h === 'landslide' ? { lat: HILLS.lat, lng: HILLS.lng } : { lat: PLACES[0].lat, lng: PLACES[0].lng },
  radiusKm: 3,
  offline: [],
  protect: [],
  backupHours: 8,
});
out.cascade = {};
for (const h of DISASTERS) {
  const [A, B] = CONTROLS[h],
    run = (x: Partial<CascadeInput>) => runCascade(d, { ...base(h), ...x }),
    r = run({});
  const loss = (k: 'a' | 'b', c: typeof A) =>
    [0, 0.25, 0.5, 0.75, 1].map(f => {
      const v = Math.round((c.min + f * (c.max - c.min)) * 10) / 10;
      return [v, run({ [k]: v }).baselineLossHours];
    });
  out.cascade[h] = {
    places: r.assets.length,
    failed: r.failed,
    loss: r.baselineLossHours,
    byA: loss('a', A),
    byB: loss('b', B),
    places4: [...PLACES, HILLS].map(p => [p.key, run({ at: { lat: p.lat, lng: p.lng } }).baselineLossHours]),
    best: r.strategies.map(s => [s.key, s.avoidedHours]),
  };
  need(sha(run({})) === sha(r), `cascade ${h}: repeatable`);
  const failsAt = new Map(r.assets.map(a => [a.id, a.failsAt]));
  need(
    r.impacts.every(
      i =>
        i.from === null ||
        r.links.some(
          l =>
            l.from === i.from &&
            l.to === i.to &&
            l.kind === i.kind &&
            failsAt.get(i.from!) !== null &&
            i.atMin === failsAt.get(i.from!)! + l.bufferMin,
        ),
    ),
    `cascade ${h}: each knock-on has a failed cause and the right delay`,
  );
  need(
    new Set([...out.cascade[h].byA, ...out.cascade[h].byB, ...out.cascade[h].places4].map((x: any) => x[1]))
      .size > 1,
    `cascade ${h}: inputs change the result`,
  );
  need(
    r.strategies.every(
      s =>
        Math.abs(run({ protect: s.protect, backupHours: s.backupHours }).baselineLossHours - s.lossHours) <
        0.11,
    ),
    `cascade ${h}: a separate run confirms each compared response`,
  );
}
{
  const r0 = runCascade(d, { ...base('earthquake'), a: 4, b: 200 }),
    sub = r0.assets.find(
      a =>
        a.kind === 'power_substation' &&
        r0.links.some(l => l.from === a.id && r0.assets.find(x => x.id === l.to)?.kind === 'hospital'),
    )!,
    off = (h: number) =>
      runCascade(d, { ...base('earthquake'), a: 4, b: 200, offline: [sub.id], backupHours: h });
  const at = (h: number) =>
    off(h)
      .assets.filter(a => a.kind === 'hospital' && a.failsAt !== null)
      .map(a => a.failsAt);
  out.cascade.switchOff = {
    place: sub.name,
    before: r0.baselineLossHours,
    backup2h: at(2),
    backup20h: at(20),
  };
  need(
    r0.baselineLossHours === 0 &&
      at(2).length > 0 &&
      at(2).every(x => x === 120) &&
      at(20).every(x => x === 1200),
    'cascade: with nothing else wrong, a dead substation stops its hospitals exactly when their backup ends',
  );
}

// Routes: compared with a plain Dijkstra written here, on edges rebuilt from the road file
{
  const g = buildGraph(d),
    KMH: Record<string, number> = { motorway: 60, trunk: 45, primary: 35, secondary: 30, tertiary: 25 },
    key = (p: number[]) => `${p[0]},${p[1]}`,
    adj = new Map<string, [string, number][]>(),
    rad = Math.PI / 180;
  for (const r of d.roads)
    for (let i = 1; i < r.line.length; i++) {
      const a = r.line[i - 1],
        b = r.line[i],
        m = Math.hypot((b[0] - a[0]) * Math.cos(((a[1] + b[1]) / 2) * rad), b[1] - a[1]) * rad * 6371008.8,
        s = (m / (KMH[r.c] ?? 25)) * 3.6;
      for (const [x, y] of [
        [a, b],
        [b, a],
      ]) {
        const k = key(x);
        if (!adj.has(k)) adj.set(k, []);
        adj.get(k)!.push([key(y), s]);
      }
    }
  const plain = (from: string, to: string) => {
    const best = new Map([[from, 0]]),
      buckets: string[][] = [[from]];
    for (let b = 0; b < buckets.length; b++)
      for (const n of buckets[b] ?? []) {
        const c = best.get(n)!;
        if (Math.floor(c) !== b) continue;
        for (const [m, s] of adj.get(n) ?? [])
          if (c + s < (best.get(m) ?? Infinity)) {
            best.set(m, c + s);
            (buckets[Math.floor(c + s)] ??= []).push(m);
          }
      }
    return best.get(to);
  };
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let n = 0,
    worst = 0,
    blocked = 0;
  const pairs: any[] = [];
  const main = g.pts.filter((_, i) => g.main[i]);
  while (n < 15) {
    const a = main[Math.floor(rnd() * main.length)],
      b = main[Math.floor(rnd() * main.length)],
      p = planRoutes(g, [a[1], a[0]], [b[1], b[0]]);
    if (!p) continue;
    n++;
    const o = p.options[0],
      v = plain(key(a), key(b))!;
    worst = Math.max(worst, Math.abs(o.durationS / v - 1));
    pairs.push([Math.round(o.distanceM), Math.round(o.durationS), Math.round(v)]);
    const mid = o.geometry.coordinates[Math.floor(o.geometry.coordinates.length / 2)],
      z = { lat: mid[1], lng: mid[0], radiusM: 300 },
      q = planRoutes(g, [a[1], a[0]], [b[1], b[0]], [z]);
    if (!q) {
      blocked++;
      continue;
    }
    if (
      q.options.some(x => x.geometry.coordinates.some(c => metres(c[1], c[0], z.lat, z.lng) < 299)) ||
      q.options[0].durationS < o.durationS - 1e-6
    )
      bad.push('a route entered a closed area or became quicker');
  }
  out.routes = {
    points: g.pts.length,
    pairs: n,
    worstDifference: worst,
    noWayAround: blocked,
    sample: pairs.slice(0, 5),
  };
  need(worst < 1e-6, `routes: ${n} random trips are as quick as an independent search finds`);
  need(
    !bad.some(x => x.startsWith('a route')),
    'routes: closed areas are never entered and never make a trip quicker',
  );
  const demo = planRoutes(g, [12.9785, 80.2205], [13.0067, 80.2117])!;
  out.routes.velacheryToGuindy = demo.options.map(o => ({
    kind: o.kind,
    km: Math.round(o.distanceM / 100) / 10,
    min: Math.round(o.durationS / 60),
    lowKm: o.lowKm,
    radar2015Km: o.radar2015Km,
    turns: o.steps.length,
  }));
}

// Scenario matching: each score recomputed by hand from its rule
{
  const past = JSON.parse(fs.readFileSync('supabase/seed/hazard-events.json', 'utf8')).events.map(
    (e: any) => ({ ...e, source: null }),
  );
  const run = (hazards: string[], month: number, area: string) =>
    matchEvents({ hazards, month, area, windKmh: null }, past);
  const gap = (m: number, e: any) => {
    let b = 9;
    for (
      let t = new Date(e.startsOn.slice(0, 7) + '-15');
      t <= new Date(e.endsOn.slice(0, 7) + '-28');
      t.setMonth(t.getMonth() + 1)
    ) {
      const x = Math.abs(m - t.getMonth() - 1);
      b = Math.min(b, x, 12 - x);
    }
    return b;
  };
  out.match = {};
  for (const [n, h, m, a] of [
    ['urban flood in December, Chennai', ['urban_flood', 'heavy_rain'], 12, 'Chennai'],
    ['cyclone in November, Cuddalore', ['cyclone'], 11, 'Cuddalore'],
    ['tsunami in June, Nagapattinam', ['tsunami'], 6, 'Nagapattinam'],
  ] as [string, string[], number, string][]) {
    const r = run(h, m, a);
    out.match[n] = r.slice(0, 3).map(x => [x.name, x.score]);
    need(
      r.every(x => {
        const e = past.find((p: any) => p.slug === x.slug),
          s = e.hazards.filter((z: string) => h.includes(z)).length,
          u = new Set([...e.hazards, ...h]).size;
        return (
          Math.abs(
            (0.5 * s) / u +
              0.25 * (1 - gap(m, e) / 6) +
              0.25 * Number(e.areas.some((z: string) => z.toLowerCase().includes(a.toLowerCase()))) -
              x.score,
          ) < 0.011
        );
      }),
      `matching: ${n}, scores recomputed`,
    );
  }
  // Agents: different records give different targets and plans; each agent's own work is shown
  out.agents = {};
  for (const p of PRESETS) {
    const r = await command(DRILLS[p], 'drill', null, 1000, new Date('2026-12-25'), past);
    out.agents[p] = {
      target: r.target,
      points: rank(DRILLS[p])
        .slice(0, 3)
        .map(x => [x.ref, x.points]),
      stream: r.stream.map(s => [s.agent + 1, s.k, ...s.v]),
      actions: r.actions.map(a => [a.rule!.k, ...a.rule!.v]),
      checks: r.checks.map(c => [c.k, c.ok]),
    };
  }
  need(
    new Set(Object.values(out.agents).map((x: any) => JSON.stringify(x.actions))).size === 3,
    'agents: three drills give three different plans',
  );
}
out.failed = bad;
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
console.log(bad.length ? `${bad.length} FAILED` : 'all passed');
process.exit(bad.length ? 1 : 0);
