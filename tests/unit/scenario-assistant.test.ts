import { describe, it, expect } from 'vitest';
import { metres, runScenario } from '../../src/simulation/scenario';
import { scenarioSchema, type Scenario, type TwinData } from '../../src/shared/simulation';
import {
  evidenceSchema,
  groundBrief,
  groundStatements,
  selectFacts,
  type Fact,
} from '../../src/backend/services/evidence';

// Invented 6 x 3 terrain: sea on the east edge, a low strip beside it, a ridge, then a low hollow that the sea cannot reach.
const d: TwinData = {
  width: 6,
  height: 3,
  west: 80,
  north: 13.03,
  stepDeg: 0.01,
  grid: Int16Array.from([10, 90, 90, 20, 20, 0, 10, 90, 90, 20, 20, 0, 10, 90, 90, 20, 20, 0]),
  places: [
    { id: 'node/1', kind: 'hospital', name: 'Coast', lat: 13.015, lng: 80.035 },
    { id: 'node/2', kind: 'hospital', name: 'Hollow', lat: 13.015, lng: 80.005 },
    { id: 'node/3', kind: 'police', name: 'Ridge', lat: 13.015, lng: 80.015 },
    { id: 'node/4', kind: 'power_substation', name: 'Sub', lat: 13.015, lng: 80.025 },
  ],
  roads: [
    {
      c: 'primary',
      line: [
        [80.031, 13.015],
        [80.039, 13.015],
      ],
    },
    {
      c: 'primary',
      line: [
        [80.011, 13.015],
        [80.019, 13.015],
      ],
    },
  ],
};
const s = (x: Partial<Scenario>): Scenario => ({
  name: 't',
  waterLevelM: null,
  zones: [],
  offline: [],
  teams: [],
  ...x,
});

describe('scenario engine', () => {
  it('separates low ground joined to the sea from a hollow, and leaves high ground out', () => {
    const r = runScenario(d, s({ waterLevelM: 3 }));
    expect(r.places.map(p => [p.name, p.why[0]])).toEqual([
      ['Coast', 'on low ground joined to the sea'],
      ['Hollow', 'on low ground'],
    ]);
    expect(r.lowGround!.shareOfLand).toBeCloseTo(9 / 15, 5);
    expect(r.lowGround!.joinedToSeaKm2).toBeLessThan(r.lowGround!.km2);
    expect(r.roads).toEqual([
      { c: 'primary', km: Math.round(metres(13.015, 80.031, 13.015, 80.039) / 100) / 10 },
    ]);
  });
  it('a switched-off substation reaches the places nearest to it, and distances are straight lines', () => {
    const r = runScenario(
      d,
      s({
        offline: ['node/4'],
        zones: [{ kind: 'fire', radiusM: 200, lat: 13.015, lng: 80.015 }],
        teams: [{ label: 'T', lat: 13.015, lng: 80.025 }],
      }),
    );
    expect(r.powerFollowOn.map(p => p.name)).toEqual(['Coast', 'Hollow']);
    expect(r.zones[0]).toMatchObject({ places: 1, nearestTeam: { label: 'T', km: 1.1 } });
    expect(r.lowGround).toBeNull();
  });
  it('output never carries a score, depth, casualty or damage field, and an empty scenario is refused', () => {
    expect(JSON.stringify(Object.keys(runScenario(d, s({ waterLevelM: 1 }))))).not.toMatch(
      /score|depth|casualt|damage|safe/i,
    );
    expect(scenarioSchema.safeParse(s({})).success).toBe(false);
    expect(
      scenarioSchema.safeParse(
        s({ waterLevelM: 3, zones: [{ kind: 'fire', radiusM: 100, lat: 28, lng: 77 }] }),
      ).success,
    ).toBe(false);
  });
});

const F = (id: string, topic: string, text: string, source = 'x'): Fact => ({ id, topic, text, source });
describe('assistant evidence', () => {
  it('picks the relevant facts, always keeps coverage, and keeps ids', () => {
    const facts = [
      F('F1', 'river levels', 'River gauge Alpha: newest reading 2 m'),
      F('F2', 'climate', 'Madurai average yearly rain 900 mm'),
      F('F3', 'coverage', 'No data for lightning'),
    ];
    expect(selectFacts('How much rain falls in Madurai?', facts).map(f => f.id)).toEqual(['F2', 'F3']);
  });
  it.each([
    ['The bridge is safe.'],
    ['Boats were dispatched.'],
    ['The river will flood.'],
    ['The IMD said 5.'],
    ['7 people died.'],
  ])('drops "%s"', t => {
    expect(
      groundStatements({ statements: [{ text: t, factIds: ['F1'] }], notAnswerable: null }, [
        F('F1', 'a', '5 people died'),
      ]).kept,
    ).toEqual([]);
  });
  it('one malformed entry is dropped, the rest is still checked', () => {
    const p = evidenceSchema.parse({
      statements: [
        { text: 'ok', factIds: 'F1' },
        'notAnswerable',
        { text: 'cites everything', factIds: Array.from({ length: 13 }, (_, i) => `F${i}`) },
      ],
    });
    expect(p.statements).toEqual([{ text: 'ok', factIds: ['F1'] }]);
  });
  it('an incident summary keeps only cited, number-matching sentences', () => {
    const r = groundBrief(
      {
        summary: 'Two records.',
        items: [
          { statement: 'Water is 1 m deep', evidenceReportIds: ['INC-1'], uncertainty: 'unverified' },
          { statement: 'Water is 3 m deep', evidenceReportIds: ['INC-1'], uncertainty: 'u' },
          { statement: 'Fire', evidenceReportIds: ['INC-9'], uncertainty: 'u' },
        ],
      },
      [{ ref: 'INC-1', text: 'water 1 m deep' }],
    );
    expect(r.items).toHaveLength(1);
    expect(r.removed).toBe(2);
  });
});
