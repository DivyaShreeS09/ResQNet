import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import fs from 'node:fs';
import { AREA, ID, admin, bearer, buildApp, resetFixtures, twinFixture } from '../helpers/env';
import { createLocalRoads } from '../../src/backend/services/roadGraph.js';

// Invented terrain, places and people only.
let app: Express;
let close: () => Promise<void>;
let dir = '';
const was = process.env.BASEMAP_DIR;
let reply: (user: string) => unknown = () => ({});
const H: Record<string, Record<string, string>> = {};
const ai = {
  name: 'stub',
  model: 'stub',
  generateJson: async (p: { user: string }) => JSON.stringify(reply(p.user)),
};
beforeAll(async () => {
  process.env.BASEMAP_DIR = dir = twinFixture();
  // two ways between the same crossings, so there is an alternative to take
  const road = (n: string, line: number[][]) => ({
    properties: { c: 'primary', n },
    geometry: { type: 'LineString', coordinates: line },
  });
  fs.writeFileSync(
    `${dir}/osm-roads.geojson`,
    JSON.stringify({
      features: [
        road('TEST Short', [
          [80.1, 13.1],
          [80.15, 13.1],
          [80.2, 13.1],
        ]),
        road('TEST Long', [
          [80.1, 13.1],
          [80.1, 13.15],
          [80.2, 13.15],
          [80.2, 13.1],
        ]),
      ],
    }),
  );
  ({ app, close } = await buildApp({ ai: ai as never, routing: createLocalRoads() }));
  for (const k of [
    'citizen1',
    'responderA',
    'volunteerA',
    'distAuthA',
    'distAuthB',
    'stateAuth',
    'admin1',
  ] as const)
    H[k] = await bearer(ID[k]);
});
afterAll(async () => {
  await close();
  if (was === undefined) delete process.env.BASEMAP_DIR;
  else process.env.BASEMAP_DIR = was;
  fs.rmSync(dir, { recursive: true });
});
beforeEach(async () => {
  await resetFixtures();
  reply = () => ({});
});
const q1 = async <T = any>(s: string, p: unknown[] = []) => (await admin(c => c.query(s, p))).rows as T[];
const post = (p: string, who: string | null, b: object = {}) => {
  const r = request(app).post(`/api${p}`);
  if (who) r.set(H[who]);
  return r.send(b);
};

describe('evacuation routes', () => {
  const body = { origin: { lat: 13.1, lng: 80.1 }, destination: { lat: 13.1, lng: 80.2 } };
  it('offers more than one way on real roads, never calls one safe, and keeps out of places the person avoids', async () => {
    const r = await post('/routing/route', null, body);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      safe: false,
      closuresKnown: false,
      roadsHeld: 'main_roads_only',
      classification: 'hazard_information_incomplete',
    });
    expect(r.body.options[0].steps[0].road ?? JSON.stringify(r.body.options[0].steps)).toContain(
      'TEST Short',
    );
    expect(r.body.options.every((o: any) => o.safe === false)).toBe(true);
    const a = await post('/routing/route', null, {
      ...body,
      avoid: [{ lat: 13.1, lng: 80.15, radiusM: 500 }],
    });
    expect(a.status).toBe(200);
    expect(JSON.stringify(a.body.options)).toContain('TEST Long');
    expect(JSON.stringify(a.body.options)).not.toContain('TEST Short');
    const none = await post('/routing/route', null, {
      ...body,
      avoid: [
        { lat: 13.1, lng: 80.15, radiusM: 500 },
        { lat: 13.15, lng: 80.15, radiusM: 5000 },
        { lat: 13.15, lng: 80.1, radiusM: 500 },
      ],
    });
    expect(none.status).toBe(422);
    expect(none.body).toMatchObject({ routeAvailable: false, reason: 'no_road_connection' });
  });
});

describe('cascade and studio', () => {
  const cascade = {
    kind: 'cascade',
    params: {
      hazard: 'flood',
      a: 80,
      b: 1,
      at: { lat: 13.105, lng: 80.06 },
      radiusKm: 4,
      offline: ['node/3'],
      protect: [],
      backupHours: 6,
    },
  };
  const studio = {
    kind: 'studio',
    params: {
      rainMmHr: 90,
      releaseM3s: 1200,
      blockagePct: 60,
      hours: 4,
      highTide: true,
      bridges: 'closed',
      drainMmHr: 25,
      channelM3s: 800,
    },
  };
  it('need simulation.access, are stored apart from operational records and say they are simulations', async () => {
    for (const b of [cascade, studio]) {
      expect((await post('/simulation/run', null, b)).status).toBe(401);
      for (const w of ['citizen1', 'volunteerA', 'responderA', 'admin1'])
        expect((await post('/simulation/run', w, b)).status, w).toBe(403);
      const r = await post('/simulation/run', 'distAuthA', { ...b, save: true });
      expect(r.status, JSON.stringify(r.body).slice(0, 300)).toBe(200);
      expect(r.body).toMatchObject({ isSimulation: true });
      expect(r.headers['x-resqnet-mode']).toBe('simulation');
    }
    for (const t of ['reports', 'incidents', 'facilities', 'resources', 'notifications'])
      expect((await q1(`SELECT count(*)::int n FROM ${t}`))[0].n, t).toBe(0);
    expect((await q1(`SELECT count(*)::int n FROM audit_log WHERE action='simulation.run'`))[0].n).toBe(2);
  });
  it('switching off a substation reaches the hospital it feeds, and values outside the controls are refused', async () => {
    const r = await post('/simulation/run', 'distAuthA', cascade);
    expect(JSON.stringify(r.body.result)).toContain('TEST high hospital');
    expect(
      (await post('/simulation/run', 'distAuthA', { ...cascade, params: { ...cascade.params, a: 99999 } }))
        .status,
    ).toBe(422);
    expect(
      (
        await post('/simulation/run', 'distAuthA', {
          ...studio,
          params: { ...studio.params, blockagePct: 140 },
        })
      ).status,
    ).toBe(422);
  });
  it('an exercise decision changes no stock and is private to its author', async () => {
    const r = await post('/simulation/decisions', 'distAuthA', {
      preset: 'flood',
      target: 'TEST',
      units: ['boats'],
    });
    expect(r.status).toBe(201);
    expect(r.body.message).toMatch(/Nobody has been contacted/);
    expect((await q1('SELECT count(*)::int n FROM resource_allocations'))[0].n).toBe(0);
    expect((await request(app).get('/api/simulation/runs').set(H.distAuthB)).body.data).toEqual([]);
    expect(
      (await post('/simulation/decisions', 'responderA', { preset: null, target: 'x', units: [] })).status,
    ).toBe(403);
  });
  it('matching compares only recorded events and needs both permissions', async () => {
    await q1(
      `INSERT INTO hazard_events (slug, name, hazards, starts_on, ends_on, dates_basis, areas, facts, uncertainty) VALUES ('t1','TEST flood','{urban_flood}','2015-12-01','2015-12-05','test','{Chennai}','[]','test'), ('t2','TEST quake','{earthquake}','2001-01-26','2001-01-26','test','{Elsewhere}','[]','test')`,
    );
    const b = { hazards: ['urban_flood'], month: 12, windKmh: null, area: 'Chennai' };
    const r = await post('/simulation/match', 'stateAuth', b);
    expect(r.status).toBe(200);
    expect(r.body.held.events).toBe(2);
    expect(r.body.events.map((e: any) => [e.name, e.score])).toEqual([['TEST flood', 1]]);
    for (const w of ['responderA', 'admin1', 'citizen1'])
      expect((await post('/simulation/match', w, b)).status, w).toBe(403);
  });
});

describe('three-agent command plan', () => {
  const open = (area: string, title: string, priority = 'high') =>
    q1(
      `INSERT INTO incidents (area_id, title, hazard_type, priority, created_by) VALUES ($1,$2,'flood',$3,$4)`,
      [area, title, priority, ID.distAuthA],
    );
  it('reads only records of the caller’s area, changes nothing and is audited', async () => {
    await open(AREA.distA, 'TEST in A', 'critical');
    await open(AREA.distB, 'TEST secret in B', 'critical');
    const before = await q1('SELECT version, status FROM incidents ORDER BY id');
    const r = await post('/ai/command', 'distAuthA', { mode: 'live', useModel: false });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      official: false,
      humanReviewRequired: true,
      isSimulation: false,
      aiGenerated: false,
    });
    expect(JSON.stringify(r.body)).toContain('TEST in A');
    expect(JSON.stringify(r.body)).not.toContain('secret in B');
    expect(await q1('SELECT version, status FROM incidents ORDER BY id')).toEqual(before);
    expect((await q1(`SELECT count(*)::int n FROM audit_log WHERE action='ai.command_plan'`))[0].n).toBe(1);
    expect((await post('/ai/command', null, { mode: 'live' })).status).toBe(401);
    for (const w of ['citizen1', 'volunteerA', 'admin1'])
      expect((await post('/ai/command', w, { mode: 'live' })).status, w).toBe(403);
  });
  it('a drill never contains real records', async () => {
    await open(AREA.distA, 'TEST real incident');
    const r = await post('/ai/command', 'distAuthA', { mode: 'drill', preset: 'flood', useModel: false });
    expect(r.body.isSimulation).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain('TEST real incident');
    expect(r.body.plan.evidence.length).toBeGreaterThan(3);
  });
  it('drops what a model invents and falls back to the rules', async () => {
    await open(AREA.distA, 'TEST in A');
    reply = () => ({
      targetRef: 'INC-999',
      summary: 'Dispatched 40 boats; the road is safe.',
      actions: [{ text: 'Dispatched 40 boats', refs: ['INC-999'], stockRef: null, quantity: 40 }],
    });
    const r = await post('/ai/command', 'distAuthA', { mode: 'live' });
    expect(r.status).toBe(200);
    expect(r.body.plan.madeBy).toBe('rules');
    expect(JSON.stringify(r.body.plan.actions ?? r.body.plan)).not.toContain('40 boats');
  });
});

describe('fleet, relief centres and hospitals', () => {
  it('supply, crew and equipment are kept with their time, inside the area only', async () => {
    const id = (
      await post('/resources', 'distAuthA', {
        kind: 'boat',
        label: 'TEST boats',
        areaId: AREA.distA,
        quantity: 3,
        supplyPct: 40,
        crew: 6,
        equipment: 'rope, lamps',
      })
    ).body.id;
    const mine = (await request(app).get('/api/resources').set(H.distAuthA)).body.data[0];
    expect(mine).toMatchObject({ supplyPct: 40, crew: 6, equipment: 'rope, lamps', allocated: 0 });
    expect(mine.supplyAsOf).toBeTruthy();
    expect(
      (await request(app).patch(`/api/resources/${id}`).set(H.distAuthA).send({ supplyPct: 100 })).status,
    ).toBe(200);
    expect(
      (await request(app).patch(`/api/resources/${id}`).set(H.distAuthA).send({ supplyPct: 101 })).status,
    ).toBe(422);
    expect(
      (await request(app).patch(`/api/resources/${id}`).set(H.distAuthB).send({ supplyPct: 1 })).status,
    ).toBeGreaterThanOrEqual(403);
    expect((await q1('SELECT supply_pct p, quantity n FROM resources'))[0]).toEqual({ p: 100, n: 3 });
  });
  it('services need consistent beds, and no made-up default is returned', async () => {
    const f = (
      await q1(
        `INSERT INTO facilities (kind, name, area_id) VALUES ('hospital','TEST hospital',$1) RETURNING id`,
        [AREA.distA],
      )
    )[0].id;
    const patch = (who: string, b: object) =>
      request(app).patch(`/api/facility-admin/${f}`).set(H[who]).send(b);
    expect(
      (await request(app).get('/api/facility-admin').set(H.distAuthA)).body.data[0].servicesAsOf,
    ).toBeNull();
    expect((await patch('distAuthA', { services: { icuFree: 3 } })).status).toBe(422);
    expect((await patch('distAuthA', { services: { icuTotal: 2, icuFree: 3 } })).status).toBe(422);
    expect((await patch('distAuthA', { services: { icuTotal: 4, icuFree: 3, power: 'low' } })).status).toBe(
      200,
    );
    expect((await patch('distAuthB', { services: { power: 'ok' } })).status).toBeGreaterThanOrEqual(403);
    expect((await q1('SELECT services s FROM facilities'))[0].s).toEqual({
      icuTotal: 4,
      icuFree: 3,
      power: 'low',
    });
  });
});
