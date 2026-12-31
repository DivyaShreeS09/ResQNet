import { describe, expect, it } from 'vitest';
import { buildGraph, planRoutes } from '../../src/backend/services/roadGraph';
import { command, rank, verify } from '../../src/backend/services/agents';
import { fillLevel, pond } from '../../src/simulation/water';
import { runCascade } from '../../src/simulation/cascade';
import { runStudio, virtualSensors } from '../../src/simulation/studio';
import { matchEvents, matchStorms } from '../../src/backend/services/match';
import { nearArea } from '../../src/shared/places';
import { DRILLS } from '../../src/simulation/drills';
import { cascadeSchema, CONTROLS, DISASTERS, FRAMES, type CascadeInput } from '../../src/shared/cascade';
import { STUDIO_START, type PastEvent, type TwinData } from '../../src/shared/simulation';

// Invented land around the real Velachery coordinates: a flat plain at 10 m with a low strip, sea on the east edge.
const W = 60,
  H = 60,
  west = 80.19,
  north = 13.01,
  grid = new Int16Array(W * H).fill(100);
for (let y = 0; y < H; y++) {
  grid[y * W + W - 1] = 0;
  for (let x = 28; x < 34; x++) grid[y * W + x] = 20;
}
const d: TwinData = {
  width: W,
  height: H,
  west,
  north,
  stepDeg: 0.001,
  grid,
  adyar: [
    [
      [80.19, 12.99],
      [80.249, 12.99],
    ],
  ],
  buildings: [{ id: 'building/0', kind: 'school', name: 'Test School', lat: 12.976, lng: 80.215 }],
  places: [
    { id: 'node/1', kind: 'power_substation', name: 'Low Sub', lat: 12.978, lng: 80.2205 },
    { id: 'node/2', kind: 'hospital', name: 'High Hospital', lat: 12.98, lng: 80.21 },
    { id: 'node/3', kind: 'police', name: 'Police', lat: 12.975, lng: 80.212 },
    { id: 'node/4', kind: 'fire_station', name: 'Fire', lat: 12.972, lng: 80.21 },
  ],
  roads: [
    {
      c: 'primary',
      n: 'North Road',
      line: [
        [80.2, 12.98],
        [80.21, 12.985],
        [80.23, 12.98],
      ],
    },
    {
      c: 'primary',
      n: 'South Road',
      line: [
        [80.2, 12.98],
        [80.215, 12.965],
        [80.23, 12.98],
      ],
    },
    {
      c: 'primary',
      n: 'Bridge Road',
      line: [
        [80.23, 12.98],
        [80.23, 13.0],
      ],
    },
    {
      c: 'tertiary',
      n: 'Island Lane',
      line: [
        [80.195, 12.955],
        [80.196, 12.955],
      ],
    },
  ],
};

describe('evacuation routes on stored roads', () => {
  const g = buildGraph(d),
    A: [number, number] = [12.98, 80.2],
    B: [number, number] = [12.98, 80.23];
  it('gives the quickest way with named steps, and a really different second way', () => {
    const p = planRoutes(g, A, B)!;
    expect(p.options[0].steps.map(s => s.road)).toEqual(['North Road']);
    expect(p.options[1].steps.map(s => s.road)).toEqual(['South Road']);
    expect(p.options[0].distanceM).toBeGreaterThan(3200);
    expect(p.options[0].distanceM).toBeLessThan(3600);
  });
  it('keeps out of a closed circle, and says so when nothing is left', () => {
    expect(
      planRoutes(g, A, B, [{ lat: 12.985, lng: 80.21, radiusM: 200 }])!.options.map(o => o.steps[0].road),
    ).toEqual(['South Road']);
    expect(planRoutes(g, A, B, [{ lat: 12.98, lng: 80.23, radiusM: 200 }])).toBeNull();
  });
  it('a turn is read from the change of direction', () => {
    expect(planRoutes(g, A, [13.0, 80.23])!.options[0].steps.map(s => s.turn)).toEqual(['start', 'left']);
  });
  it('refuses a start far from any stored road, and never carries a safety score', () => {
    expect(planRoutes(g, [12.8, 80.0], B)).toBeNull();
    expect(JSON.stringify(planRoutes(g, A, B))).not.toMatch(/safe|score/i);
  });
});
describe('rain water model', () => {
  it('fills the lowest ground first and keeps the volume', () => {
    const z = [1, 2, 3, 10],
      l = fillLevel(z, 0.75);
    expect(z.reduce((a, h) => a + Math.max(0, l - h), 0)).toBeCloseTo(3, 9);
    expect(l).toBe(3);
  });
  it('no water stands when the drains carry all the rain; more rain never gives less water', () => {
    const sea = new Uint8Array(W * H),
      r = { ...STUDIO_START, releaseM3s: 100, highTide: false, blockagePct: 0 };
    expect(pond(d, sea, { ...r, rainMmHr: 20 }, 3).some(x => x > 0)).toBe(false);
    expect(runStudio(d, { ...r, rainMmHr: 200 }).km2).toBeGreaterThanOrEqual(
      runStudio(d, { ...r, rainMmHr: 60 }).km2,
    );
  });
  it('the studio lists crossings only when bridges are not open, and its virtual sensors start dry', () => {
    expect(runStudio(d, { ...STUDIO_START, bridges: 'open' }).bridges).toEqual([]);
    expect(runStudio(d, STUDIO_START).bridges.map(b => b.name)).toEqual(['Bridge Road']);
    for (const s of virtualSensors(d, STUDIO_START)) {
      expect(s.id).toMatch(/^SIM-/);
      expect(s.readings[0].depthM).toBe(0);
    }
  });
});
describe('cascading impact', () => {
  const run = (o: Partial<CascadeInput> = {}) =>
      runCascade(d, {
        hazard: 'flood',
        a: 110,
        b: 0,
        at: { lat: 12.9785, lng: 80.2205 },
        radiusKm: 3,
        offline: [],
        protect: [],
        backupHours: 8,
        ...o,
      }),
    of = (r: ReturnType<typeof run>, id: string) => r.assets.find(a => a.id === id)!;
  it('a lost substation reaches the hospital only when its backup runs out', () => {
    const r = run({ hazard: 'landslide', a: 0, b: 40, offline: ['node/1'] }),
      s = of(r, 'node/1'),
      h = of(r, 'node/2');
    expect(s).toMatchObject({ level: 1 });
    expect(h.failsAt).toBe(s.failsAt! + 480);
    expect(h.reasons.some(x => x.k === 'power' && x.v[0] === 'Low Sub')).toBe(true);
    expect(h.frames.at(-1)).toBe('FAILED');
    expect(r.failed).toHaveLength(FRAMES.length);
  });
  it('protecting the substation or switching nothing off changes the outcome as expected', () => {
    const still = { hazard: 'landslide', a: 0, b: 40, offline: ['node/1'] } as const;
    expect(of(run({ ...still, offline: ['node/1'], protect: ['node/1'] }), 'node/2').failsAt).toBeNull();
    const forced = run({ ...still, offline: ['node/1'] });
    expect(of(forced, 'node/1').reasons).toEqual([{ k: 'forced', v: [] }]);
    expect(run({ hazard: 'landslide', a: 0, b: 40 }).baselineLossHours).toBe(0);
  });
  it('options are measured by the same engine, ranked, and never worse than doing nothing', () => {
    const r = run();
    expect(r.strategies[0].key).toMatch(/substation|combined/);
    r.strategies.forEach((s, i) => {
      expect(s.avoidedHours).toBeCloseTo(r.baselineLossHours - s.lossHours, 1);
      if (i) expect(s.avoidedHours).toBeLessThanOrEqual(r.strategies[i - 1].avoidedHours);
    });
  });
  it('unmapped services are marked as assumed and every hazard runs at both ends of its controls', () => {
    expect(
      run()
        .assets.filter(a => a.assumed)
        .map(a => a.kind)
        .sort(),
    ).toEqual(['drain', 'telecom', 'water']);
    for (const h of DISASTERS)
      for (const e of ['min', 'max'] as const)
        expect(run({ hazard: h, a: CONTROLS[h][0][e], b: CONTROLS[h][1][e] }).assets.length).toBeGreaterThan(
          5,
        );
  });
  it('refuses values outside the controls', () => {
    expect(
      cascadeSchema.safeParse({
        hazard: 'flood',
        a: 900,
        b: 0,
        at: { lat: 13, lng: 80.2 },
        radiusKm: 3,
        offline: [],
        protect: [],
        backupHours: 8,
      }).success,
    ).toBe(false);
  });
});
describe('matching with past events', () => {
  const e = (
    slug: string,
    startsOn: string,
    endsOn: string,
    hazards: string[],
    areas: string[],
  ): PastEvent => ({
    slug,
    name: slug,
    startsOn,
    endsOn,
    hazards,
    areas,
    facts: [],
    uncertainty: '',
    source: null,
  });
  it('uses hazards, season across the new year, and place; unrelated hazards are left out', () => {
    const m = matchEvents(
      { hazards: ['urban_flood', 'heavy_rain'], month: 1, windKmh: null, area: 'Chennai' },
      [
        e('a', '2015-12-01', '2015-12-31', ['urban_flood', 'heavy_rain'], ['Chennai']),
        e('b', '2020-06-01', '2020-06-02', ['heavy_rain'], ['Madurai']),
        e('c', '2004-12-26', '2004-12-26', ['tsunami'], ['Chennai']),
      ],
    );
    expect(m.map(x => x.slug)).toEqual(['a', 'b']);
    expect(m[0].parts).toEqual({ hazards: 1, season: 0.83, area: 1 });
    expect(m[0].score).toBeCloseTo(0.96, 2);
  });
  it('a storm without a recorded wind is matched on the rest and says so', () => {
    const s = matchStorms({ hazards: ['cyclone'], month: 12, windKmh: 100, area: 'Chennai' }, [
      { sid: '1', name: 'A', startsOn: '1990-12-01', windKt: null, nearestKm: 100 },
      { sid: '2', name: 'B', startsOn: '1990-12-01', windKt: 54, nearestKm: 0 },
    ]);
    expect(s.map(x => x.parts.wind)).toEqual([1, null]);
  });
});
describe('place of a past event', () => {
  it('counts only when an area the record names is near', () => {
    const floods = ['Chennai', 'Kancheepuram', 'Tiruvallur'];
    expect(nearArea(floods, 13.0827, 80.2707)).toBe(true);
    expect(nearArea(floods, 10.2381, 77.4892)).toBe(false); // Kodaikanal
    expect(nearArea(floods, 11.6643, 78.146)).toBe(false); // Salem
    expect(nearArea(['Kanyakumari'], 8.1833, 77.4119)).toBe(true); // Nagercoil
    expect(nearArea(['Tamil Nadu (districts not stated in the source)'], 13.0827, 80.2707)).toBe(false);
  });
});
describe('three-agent pipeline', () => {
  const act = (
    text: string,
    refs: string[],
    stockRef: string | null = null,
    quantity: number | null = null,
  ) => ({ text, refs, stockRef, quantity });
  const at = new Date('2026-01-01T00:00:00Z'),
    model = (o: unknown) => ({ name: 'stub', model: 'stub-1', generateJson: async () => JSON.stringify(o) });
  it('ranks by visible points: people in danger with nobody assigned come first, and an unchecked report scores half', () => {
    const r = rank(DRILLS.flood);
    expect(r[0]).toMatchObject({ ref: 'INC-1', points: 100 });
    expect(r[0].factors.map(f => f.k)).toEqual(['priority', 'life', 'unassigned', 'reports', 'waiting']);
    expect(r.find(x => x.ref === 'REP-1')!.factors[0]).toMatchObject({ k: 'reported', pts: 20 });
  });
  it('works without a model, passes its own checks, and never over-books stock', async () => {
    const p = await command(DRILLS.flood, 'drill', null, 1000, at);
    expect(p.madeBy).toBe('rules');
    expect(p.target).toBe('INC-1');
    expect(p.checks.every(c => c.ok)).toBe(true);
    expect(p.stream.map(s => s.agent)).toEqual([0, 0, 0, 1, 1, 2]);
    for (const a of p.actions)
      if (a.stockRef)
        expect(a.quantity!).toBeLessThanOrEqual(p.evidence.find(e => e.ref === a.stockRef)!.free!);
  });
  it('the verifier removes what the planner cannot support', async () => {
    const p = await command(
      DRILLS.flood,
      'drill',
      model({
        target: 'INC-1',
        rationale: 'Families are on upper floors.',
        uncertainty: 'Not checked.',
        actions: [
          act('Consider 2 inflatable boats for INC-1.', ['INC-1', 'STK-1'], 'STK-1', 2),
          act('Use 60 boats.', ['STK-1'], 'STK-1', 60),
          act('The route is safe.', ['INC-1']),
          act('Help 900 people.', ['INC-1']),
          act('Call the hospital.', ['HSP-9']),
        ],
      }),
      1000,
      at,
    );
    expect(p.madeBy).toBe('stub-1');
    expect(p.actions.map(a => a.text)).toEqual(['Consider 2 inflatable boats for INC-1.']);
    expect(p.removed).toBe(4);
    expect(p.checks.filter(c => !c.ok).map(c => c.k)).toEqual(['cited', 'numbers', 'stock', 'wording']);
  });
  it('a plan for the wrong target is thrown away and the rules take over', async () => {
    const p = await command(
      DRILLS.flood,
      'drill',
      model({
        target: 'INC-2',
        rationale: 'x',
        uncertainty: 'y',
        actions: [{ text: 'Check INC-2.', refs: ['INC-2'] }],
      }),
      1000,
      at,
    );
    expect(p.madeBy).toBe('rules');
    expect(p.target).toBe('INC-1');
    expect(p.stream.some(s => s.v[0] === 'plan_failed_verification')).toBe(true);
  });
  it('the planning agent brings in the most similar past event, and the verifier never lets a past event stand in for a present record', async () => {
    const past = [
      {
        slug: 'a',
        name: 'TEST city flood',
        startsOn: '2015-11-01',
        endsOn: '2015-12-08',
        hazards: ['urban_flood', 'river_flood', 'heavy_rain'],
        areas: ['Chennai'],
        facts: [{ ref: 'R1', statement: 'It flooded 777 homes.' }],
        uncertainty: '',
        source: 'R1 TEST',
      },
      {
        slug: 'b',
        name: 'TEST wave',
        startsOn: '2004-12-26',
        endsOn: '2004-12-26',
        hazards: ['tsunami'],
        areas: ['Chennai'],
        facts: [],
        uncertainty: '',
        source: null,
      },
    ];
    const p = await command(DRILLS.flood, 'drill', null, 1000, new Date('2026-12-25'), past);
    expect(p.evidence.filter(e => e.kind === 'history').map(e => e.title)).toEqual(['TEST city flood']);
    expect(p.stream.find(s => s.k === 'history')!.v).toEqual([2, 'TEST city flood', 1]);
    expect(p.actions.at(-1)!.refs).toEqual(['INC-1', 'EVT-1']);
    expect(p.checks.every(c => c.ok)).toBe(true);
    expect(DRILLS.flood.some(e => e.kind === 'history')).toBe(false);
    const q = await command(
      DRILLS.flood,
      'drill',
      model({
        target: 'INC-1',
        rationale: 'Water is in 777 homes.',
        uncertainty: 'x',
        actions: [
          act('Prepare for 777 homes.', ['EVT-1']),
          act('Look at the records of the earlier flood.', ['INC-1', 'EVT-1']),
        ],
      }),
      1000,
      at,
      past,
    );
    expect(q.actions.map(a => a.text)).toEqual(['Look at the records of the earlier flood.']);
    expect(q.rationale).toBeNull();
    expect(q.removed).toBe(1);
  });
  it('has nothing to say when there is nothing to act on, and the verifier is independent of the ranking it is given', async () => {
    expect((await command([], 'live', null, 1000, at)).target).toBeNull();
    expect(
      verify(
        { target: 'NOPE', rationale: null, uncertainty: null, actions: [] },
        DRILLS.normal,
        rank(DRILLS.normal),
      )
        .checks.filter(c => !c.ok)
        .map(c => c.k),
    ).toEqual(['target', 'top', 'place']);
  });
});
