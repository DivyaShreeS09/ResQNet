import fs from 'node:fs';
import type { Express } from 'express';
import request from 'supertest';
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { Db } from '../../src/backend/db.js';
import { admin, bearer, buildApp, ID, resetFixtures } from '../helpers/env.js';
import { addRecovery } from '../../scripts/practice-data.mjs';

const VISITOR = '60000000-0000-4000-8000-000000000001';
const OTHER = '60000000-0000-4000-8000-000000000002';
const anonymous = { extra: { is_anonymous: true, email: '' } };
let app: Express, db: Db, close: () => Promise<void>;

beforeAll(async () => {
  await resetFixtures();
  await admin(async c => {
    await c.query(
      `INSERT INTO profiles (id, display_name, status, deactivated_at) VALUES (gen_random_uuid(), 'Practice desk (nobody)', 'deactivated', now())`,
    );
    await c.query(`INSERT INTO admin_areas (level, name) VALUES ('state', 'DEMO State (made up)')`);
    await c.query(
      `INSERT INTO admin_areas (level, name, parent_id) SELECT 'district', 'DEMO North (made up)', id FROM admin_areas WHERE name = 'DEMO State (made up)'`,
    );
  });
  ({ app, db, close } = await buildApp({}, { DEMO_MODE: 'true' }));
});
afterAll(async () => {
  await admin(c =>
    c.query('DROP FUNCTION IF EXISTS app.demo_reset(boolean); DROP SCHEMA IF EXISTS demo_seed CASCADE'),
  );
  await close();
});

const choose = async (id: string, role: string) =>
  request(app)
    .post('/api/demo/role')
    .set(await bearer(id, anonymous))
    .send({ role });
const rolesOf = async (id: string) =>
  (
    await request(app)
      .get('/api/me')
      .set(await bearer(id, anonymous))
  ).body.assignments.map((a: { roleKey: string }) => a.roleKey);

it('gives a visitor one practice role at a time, which ends by itself', async () => {
  expect((await request(app).post('/api/demo/role').send({ role: 'state' })).status).toBe(401);
  expect(await rolesOf(VISITOR)).toEqual([]);
  expect((await choose(VISITOR, 'state')).status).toBe(201);
  expect(await rolesOf(VISITOR)).toEqual(['state_authority']);
  expect((await choose(VISITOR, 'responder')).status).toBe(201);
  expect(await rolesOf(VISITOR)).toEqual(['emergency_responder']);
  expect((await choose(VISITOR, 'owner')).status).toBe(422);
  await admin(c =>
    c.query(
      `UPDATE user_role_assignments SET valid_from = now() - interval '5 hours', valid_until = now() - interval '1 hour' WHERE user_id = $1`,
      [VISITOR],
    ),
  );
  expect(await rolesOf(VISITOR)).toEqual([]);
});

it('lets the demo administrator look, but not change anybody', async () => {
  await choose(OTHER, 'admin');
  const as = await bearer(OTHER, anonymous);
  expect((await request(app).get('/api/admin/assignments').set(as)).status).toBe(200);
  const change = await request(app)
    .post('/api/admin/assignments')
    .set(as)
    .send({ userId: VISITOR, roleKey: 'system_admin' });
  expect(change.status).toBe(403);
  expect(change.body.error.code).toBe('demo_read_only');
});

it('does not exist outside a demonstration, where anonymous sessions are refused', async () => {
  const full = await buildApp();
  try {
    const signedIn = await bearer(ID.citizen1);
    expect(
      (await request(full.app).post('/api/demo/role').set(signedIn).send({ role: 'admin' })).status,
    ).toBe(404);
    const nameless = await bearer(VISITOR, anonymous);
    expect((await request(full.app).get('/api/me').set(nameless)).status).toBe(401);
  } finally {
    await full.close();
  }
});

it('puts the made-up records back, but not while somebody is working', async () => {
  const count = async () => Number((await admin(c => c.query('SELECT count(*) FROM reports'))).rows[0].count);
  const reset = async (evenIfBusy: boolean) =>
    (
      await db.withContext({ kind: 'service' }, q =>
        q.query('SELECT app.demo_reset($1) AS done', [evenIfBusy]),
      )
    ).rows[0].done;
  await admin(async c => {
    const by = (await c.query('SELECT id FROM profiles LIMIT 1')).rows[0].id;
    await c.query(
      `INSERT INTO incidents (area_id, title, hazard_type, priority, created_by) SELECT id, 'EXERCISE: families on a roof', 'flood', 'high', $1 FROM admin_areas WHERE name = 'DEMO North (made up)'`,
      [by],
    );
    await addRecovery(c, by);
    await c.query(fs.readFileSync('scripts/demo/reset.sql', 'utf8'));
    await c.query("UPDATE demo_seed.recovery_updates SET at = at - interval '90 days'");
    await c.query("UPDATE demo_seed.recovery_items SET created_at = created_at - interval '90 days'");
  });
  const before = await count();
  const sent = await request(app).post('/api/reports').send({
    hazardType: 'flood',
    severity: 'low',
    description: 'x',
    locationText: 'y',
    demoAcknowledged: true,
  });
  expect(sent.status).toBe(201);
  expect(await count()).toBe(before + 1);
  expect(await reset(false)).toBe(false);
  expect(await reset(true)).toBe(true);
  expect(await count()).toBe(before);
  const kept = await admin(c =>
    c.query(
      "SELECT count(*)::int AS n, max(now() - created_at) < interval '7 days' AS fresh, (SELECT count(*)::int FROM recovery_updates) AS notes FROM recovery_items",
    ),
  );
  expect(kept.rows[0]).toEqual({ n: 3, fresh: true, notes: 3 });
});
