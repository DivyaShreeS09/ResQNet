import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { AREA, ID, admin, bearer, buildApp, resetFixtures } from '../helpers/env';

let app: Express;
let close: () => Promise<void>;
const H: Record<string, Record<string, string>> = {};
beforeAll(async () => {
  ({ app, close } = await buildApp());
  for (const k of [
    'citizen1',
    'citizen2',
    'responderA',
    'responderB',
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
});
beforeEach(async () => {
  await resetFixtures();
});
const q1 = async <T = any>(s: string, p: unknown[] = []) => (await admin(c => c.query(s, p))).rows as T[];
const post = (p: string, who: string, b: object = {}) => request(app).post(`/api${p}`).set(H[who]).send(b),
  get = (p: string, who: string) => request(app).get(`/api${p}`).set(H[who]),
  patch = (p: string, who: string, b: object) => request(app).patch(`/api${p}`).set(H[who]).send(b);
const base = { title: 'TEST incident', hazardType: 'flood', priority: 'high' };
const open = async (who = 'responderA', over: object = {}) =>
  (await post('/incidents', who, { ...base, areaId: AREA.distA, ...over }).expect(201)).body.id as string;
const report = async (over: object = {}) =>
  (
    await request(app)
      .post('/api/reports')
      .send({
        hazardType: 'flood',
        severity: 'high',
        description: 'TEST water',
        locationText: 'TEST street',
        ...over,
      })
      .expect(201)
  ).body.id as string;
const stock = async (n: number, area: string = AREA.distA) =>
  (
    await q1(
      `INSERT INTO resources (area_id, label, kind, quantity, unit) VALUES ($1,'TEST boats','boat',$2,'boat') RETURNING id`,
      [area, n],
    )
  )[0].id as string;

describe('incidents stay inside the jurisdiction', () => {
  it('only staff of the area can open, see or change an incident; others are told it does not exist', async () => {
    const id = await open();
    expect((await get('/incidents', 'responderA')).body.data).toHaveLength(1);
    expect((await get('/incidents', 'stateAuth')).body.data).toHaveLength(1);
    expect((await get('/incidents', 'responderB')).body.data).toHaveLength(0);
    expect((await get(`/incidents/${id}`, 'responderB')).status).toBe(404);
    expect((await patch(`/incidents/${id}`, 'responderB', { version: 1, priority: 'low' })).status).toBe(404);
    expect((await post('/incidents', 'responderB', { ...base, areaId: AREA.distA })).status).toBe(403);
    for (const w of ['citizen1', 'volunteerA', 'admin1'])
      expect((await get('/incidents', w)).status, w).toBe(403);
    expect((await request(app).get('/api/incidents')).status).toBe(401);
  });
  it('can be assigned only to someone with a role in that area', async () => {
    const id = await open();
    const people = (await get(`/incidents/assignees?areaId=${AREA.distA}`, 'responderA')).body.data;
    expect(people.map((p: any) => p.id)).toContain(ID.distAuthA);
    expect(people.map((p: any) => p.id)).not.toContain(ID.responderB);
    expect(JSON.stringify(people)).not.toMatch(/@/);
    expect(
      (await patch(`/incidents/${id}`, 'responderA', { version: 1, assignedTo: ID.responderB })).body.error
        .code,
    ).toBe('not_assignable');
    expect(
      (await patch(`/incidents/${id}`, 'responderA', { version: 1, assignedTo: ID.distAuthA })).status,
    ).toBe(200);
    const d = (await get(`/incidents/${id}`, 'distAuthA')).body.data;
    expect(d).toMatchObject({ assignedToMe: true, version: 2 });
    expect(d.updates).toHaveLength(2);
  });
  it('two people changing it at once: one succeeds, the other is told', async () => {
    const id = await open();
    const r = await Promise.all(
      ['low', 'critical'].map((priority, i) =>
        patch(`/incidents/${id}`, i ? 'responderA' : 'distAuthA', { version: 1, priority }),
      ),
    );
    expect(r.map(x => x.status).sort()).toEqual([200, 409]);
    expect((await q1('SELECT version FROM incidents'))[0].version).toBe(2);
  });
  it('the history cannot be rewritten, even by the database owner', async () => {
    await open();
    await expect(q1(`UPDATE incident_updates SET note='x'`)).rejects.toThrow();
    await expect(q1('DELETE FROM incident_updates')).rejects.toThrow();
  });
});

describe('from a citizen report to closure', () => {
  it('an unverified boundary never routes a report; staff who hold no authority there cannot place it', async () => {
    await q1(`UPDATE admin_areas SET geom=ST_Multi(ST_MakeEnvelope(80,12.9,80.4,13.2,4326)) WHERE id=$1`, [
      AREA.distA,
    ]);
    const id = await report({ location: { lat: 13, lng: 80.2 } });
    expect((await q1('SELECT area_id FROM reports'))[0].area_id).toBeNull();
    expect(
      (await post('/incidents', 'responderA', { ...base, reportId: id, areaId: AREA.distA })).status,
    ).toBe(404);
    expect((await get('/reports', 'responderB')).body.data).toEqual([]);
  });
  it('opens from a report, links another, and closing needs a note, resolves both reports and tells the sender only the status', async () => {
    const code = 'a'.repeat(32),
      a = await report({ trackingCode: code }),
      b = await report(),
      other = await report();
    await q1('UPDATE reports SET area_id=$1', [AREA.distA]);
    const id = await open('responderA', { reportId: a, areaId: undefined });
    expect((await post(`/incidents/${id}/reports`, 'responderA', { reportId: b })).status).toBe(200);
    expect((await post('/incidents', 'responderA', { ...base, reportId: a })).body.error.code).toBe(
      'already_linked',
    );
    expect((await patch(`/incidents/${id}`, 'responderA', { version: 1, status: 'closed' })).status).toBe(
      422,
    );
    expect(
      (
        await patch(`/incidents/${id}`, 'responderA', {
          version: 1,
          status: 'closed',
          note: 'TEST internal remark',
        })
      ).status,
    ).toBe(200);
    expect(
      (await q1('SELECT id, status FROM reports'))
        .filter(r => r.status === 'resolved')
        .map(r => r.id)
        .sort(),
    ).toEqual([a, b].sort());
    expect((await q1('SELECT status FROM reports WHERE id=$1', [other]))[0].status).toBe('submitted');
    const t = await request(app).post('/api/reports/track').send({ trackingCode: code });
    expect(t.body.data.status).toBe('resolved');
    expect(JSON.stringify(t.body)).not.toMatch(/internal remark|TEST incident/);
    expect(
      (await patch(`/incidents/${id}`, 'responderA', { version: 2, status: 'open', note: 'again' })).status,
    ).toBe(200);
    expect((await q1('SELECT closed_at FROM incidents'))[0].closed_at).toBeNull();
    expect((await q1(`SELECT count(*)::int n FROM audit_log WHERE action LIKE 'incident.%'`))[0].n).toBe(4);
  });
});

describe('stock can never be promised twice', () => {
  it('twelve simultaneous requests for five boats give exactly five', async () => {
    const id = await open('distAuthA'),
      res = await stock(5);
    const r = await Promise.all(
      Array.from({ length: 12 }, () =>
        post(`/incidents/${id}/allocations`, 'distAuthA', { resourceId: res, quantity: 1 }),
      ),
    );
    expect(r.filter(x => x.status === 201)).toHaveLength(5);
    expect(r.filter(x => x.status === 409 && x.body.error.code === 'not_enough_stock')).toHaveLength(7);
    expect(r[0].body.notice ?? r.find(x => x.status === 201)!.body.notice).toMatch(/not/i);
    expect(
      (await patch(`/incidents/${id}`, 'distAuthA', { version: 1, status: 'closed', note: 'done' })).body
        .error.code,
    ).toBe('allocations_open');
    expect((await patch(`/resources/${res}`, 'distAuthA', { quantity: 4 })).status).toBe(409);
  });
  it('returning stock records what was used up, once', async () => {
    const id = await open('distAuthA'),
      res = await stock(5);
    const a = (await post(`/incidents/${id}/allocations`, 'distAuthA', { resourceId: res, quantity: 4 })).body
      .id;
    expect((await post(`/incidents/allocations/${a}/release`, 'distAuthA', { consumed: 9 })).status).toBe(
      422,
    );
    const twice = await Promise.all(
      [1, 2].map(() => post(`/incidents/allocations/${a}/release`, 'distAuthA', { consumed: 3 })),
    );
    expect(twice.map(x => x.status).sort()).toEqual([200, 404]);
    expect((await q1('SELECT quantity FROM resources'))[0].quantity).toBe(2);
  });
  it('another district cannot take the stock', async () => {
    const id = await open('distAuthB', { areaId: AREA.distB }),
      res = await stock(5);
    expect(
      (await post(`/incidents/${id}/allocations`, 'distAuthB', { resourceId: res, quantity: 1 })).status,
    ).toBeGreaterThanOrEqual(403);
    expect(await q1('SELECT 1 FROM resource_allocations')).toHaveLength(0);
  });
});

describe('separate allowances', () => {
  it('a citizen running out does not block staff, status checks or another person; each has its own limit', async () => {
    const w = { windowMs: 60_000 };
    const x = await buildApp({
      limits: {
        global: { ...w, max: 1000 },
        reports: { ...w, max: 2 },
        track: { ...w, max: 3 },
        staff: { ...w, max: 4 },
      },
    });
    try {
      const send = () => request(x.app).post('/api/reports').send({}),
        track = () =>
          request(x.app)
            .post('/api/reports/track')
            .send({ trackingCode: 'b'.repeat(32) }),
        staff = (k: string) => request(x.app).get('/api/reports').set(H[k]);
      for (const s of [422, 422, 429]) expect((await send()).status).toBe(s);
      for (const s of [404, 404, 404, 429]) expect((await track()).status).toBe(s);
      for (const s of [200, 200, 200, 200, 429]) expect((await staff('responderA')).status).toBe(s);
      expect((await request(x.app).get('/api/incidents').set(H.responderA)).status).toBe(429);
      expect((await staff('responderB')).status).toBe(200);
      expect((await request(x.app).post('/api/reports').set(H.citizen1).send({})).status).toBe(429);
      expect(
        (await request(x.app).post('/api/reports').set({ Authorization: 'Bearer forged' }).send({})).status,
      ).toBe(401);
    } finally {
      await x.close();
    }
  });
});

describe('photo ownership', () => {
  it('another signed-in person can neither add to nor read a report they did not send', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    );
    const id = (
      await post('/reports', 'citizen1', {
        hazardType: 'flood',
        severity: 'low',
        description: 'TEST mine',
        locationText: 'x',
      })
    ).body.id;
    const add = (who: string) =>
      request(app)
        .post(`/api/reports/${id}/photos`)
        .set({ ...H[who], 'Content-Type': 'image/png' })
        .send(png);
    expect((await add('citizen2')).status).toBeGreaterThanOrEqual(403);
    expect((await add('citizen1')).status).toBe(201);
    const ph = (await q1('SELECT id FROM report_attachments'))[0].id;
    for (const w of ['citizen2', 'responderB', 'volunteerA'])
      expect((await get(`/reports/${id}/photos/${ph}`, w)).status, w).toBeGreaterThanOrEqual(403);
    expect((await request(app).get(`/api/reports/${id}/photos/${ph}`)).status).toBe(401);
  });
});

describe('recovery after a disaster', () => {
  const need = {
    kind: 'need',
    category: 'water',
    title: 'TEST drinking water',
    quantity: 100,
    unit: 'litres',
  };
  it('follows a need from the request to the delivery and keeps every step', async () => {
    const incidentId = await open(),
      id = (await post('/recovery', 'responderA', { ...need, incidentId }).expect(201)).body.id;
    await patch(`/recovery/${id}`, 'responderA', { version: 1, delivered: 40, status: 'in_progress' }).expect(
      200,
    );
    await patch(`/recovery/${id}`, 'responderA', { version: 1, delivered: 50 }).expect(409);
    await patch(`/recovery/${id}`, 'responderA', { version: 2, status: 'done' }).expect(422); // 60 are missing and nobody says why
    await patch(`/recovery/${id}`, 'responderA', { version: 2, delivered: 100, status: 'done' }).expect(200);
    const item = (await get('/recovery', 'distAuthA').expect(200)).body.data.find((x: any) => x.id === id);
    expect(item).toMatchObject({ delivered: 100, status: 'done', incidentId });
    expect(
      (await get(`/recovery/${id}/updates`, 'responderA')).body.data.map((u: any) => u.delivered),
    ).toEqual([0, 40, 100]);
    await expect(q1("UPDATE recovery_updates SET note = 'x'")).rejects.toThrow();
  });
  it('stays inside the area and refuses made-up progress', async () => {
    const id = (await post('/recovery', 'responderA', { ...need, areaId: AREA.distA }).expect(201)).body.id;
    expect((await get('/recovery', 'responderB').expect(200)).body.data.map((x: any) => x.id)).not.toContain(
      id,
    );
    await patch(`/recovery/${id}`, 'responderB', { version: 1, status: 'done' }).expect(404);
    await post('/recovery', 'responderB', { ...need, areaId: AREA.distA }).expect(403);
    await get('/recovery', 'citizen1').expect(403);
    await post('/recovery', 'responderA', {
      kind: 'repair',
      category: 'bridge',
      title: 'TEST',
      quantity: 3,
      unit: '%',
      areaId: AREA.distA,
    }).expect(422);
  });
});
