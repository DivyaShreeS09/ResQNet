import { generateKeyPair, SignJWT, type CryptoKey as JoseKey } from 'jose';
import pg from 'pg';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import { loadConfig, type AppConfig } from '../../src/backend/config.js';
import { createApp, type Overrides } from '../../src/backend/app.js';
import { createDb, type Db } from '../../src/backend/db/db.js';
import { createVerifier } from '../../src/backend/auth/verifier.js';
import { setLogSilent } from '../../src/backend/logger.js';

export const ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ??
  'postgres://postgres:resqnet_local_only@127.0.0.1:55440/resqnet_test';
export const INGEST_URL =
  process.env.TEST_INGEST_DATABASE_URL ??
  'postgres://resqnet_ingest:resqnet_ingest_local_only@127.0.0.1:55440/resqnet_test';
export const API_URL =
  process.env.TEST_DATABASE_URL ??
  'postgres://resqnet_api:resqnet_api_local_only@127.0.0.1:55440/resqnet_test';

// A throw-away issuer that exists only inside the test process. Never used outside tests/.
export const ISSUER = 'https://test-issuer.invalid/auth/v1';
export const AUDIENCE = 'authenticated';
let keys: { publicKey: JoseKey; privateKey: JoseKey; other: JoseKey };
export async function initKeys() {
  if (!keys) {
    const a = await generateKeyPair('ES256');
    const b = await generateKeyPair('ES256');
    keys = { publicKey: a.publicKey, privateKey: a.privateKey, other: b.privateKey };
  }
  return keys;
}

export const ID = {
  citizen1: '10000000-0000-4000-8000-000000000001',
  citizen2: '10000000-0000-4000-8000-000000000002',
  responderA: '20000000-0000-4000-8000-00000000000a',
  responderB: '20000000-0000-4000-8000-00000000000b',
  volunteerA: '20000000-0000-4000-8000-0000000000a1',
  stateAuth: '30000000-0000-4000-8000-000000000001',
  distAuthA: '30000000-0000-4000-8000-0000000000a1',
  distAuthB: '30000000-0000-4000-8000-0000000000b1',
  admin1: '40000000-0000-4000-8000-000000000001',
  admin2: '40000000-0000-4000-8000-000000000002',
  nobody: '50000000-0000-4000-8000-000000000001',
};
export const AREA = {
  state: 'a0000000-0000-4000-8000-000000000001',
  distA: 'a0000000-0000-4000-8000-00000000000a',
  distB: 'a0000000-0000-4000-8000-00000000000b',
  wardA1: 'a0000000-0000-4000-8000-0000000a0001',
};

export interface TokenOpts {
  sub?: string;
  iss?: string;
  aud?: string;
  exp?: number | string;
  role?: string;
  extra?: Record<string, unknown>;
  signWithOther?: boolean;
}
export async function token(sub: string, o: TokenOpts = {}) {
  const k = await initKeys();
  const jwt = new SignJWT({
    role: o.role ?? 'authenticated',
    email: `${sub.slice(0, 8)}@test.invalid`,
    ...(o.extra ?? {}),
  })
    .setProtectedHeader({ alg: 'ES256' })
    .setSubject(o.sub ?? sub)
    .setIssuer(o.iss ?? ISSUER)
    .setAudience(o.aud ?? AUDIENCE)
    .setIssuedAt();
  jwt.setExpirationTime(o.exp ?? '10m');
  return jwt.sign(o.signWithOther ? k.other : k.privateKey);
}
export const bearer = async (sub: string, o?: TokenOpts) => ({
  Authorization: `Bearer ${await token(sub, o)}`,
});

export function testConfig(over: Record<string, string> = {}): AppConfig {
  return loadConfig({
    NODE_ENV: 'test',
    DATABASE_URL: API_URL,
    AUTH_ISSUER: ISSUER,
    AUTH_AUDIENCE: AUDIENCE,
    ...over,
  } as NodeJS.ProcessEnv);
}

const BIG = {
  global: { windowMs: 60_000, max: 100000 },
  reports: { windowMs: 60_000, max: 100000 },
  track: { windowMs: 60_000, max: 100000 },
  staff: { windowMs: 60_000, max: 100000 },
  routing: { windowMs: 60_000, max: 100000 },
  ai: { windowMs: 60_000, max: 100000 },
  admin: { windowMs: 60_000, max: 100000 },
};
export async function buildApp(
  over: Overrides = {},
  env: Record<string, string> = {},
): Promise<{ app: Express; db: Db; close: () => Promise<void> }> {
  setLogSilent(true);
  const k = await initKeys();
  const config = testConfig(env);
  const db = over.db ?? createDb(config.databaseUrl);
  const { app } = createApp(config, {
    db,
    verifier: createVerifier(config.auth, {
      key: k.publicKey,
      algorithms: ['ES256'],
      allowAnonymous: config.demo,
    }),
    ai: null,
    routing: null,
    limits: BIG,
    ...over,
  });
  return { app, db, close: () => db.close() };
}

/** Writes a tiny invented terrain and map, so scenario tests need no installed data. The east column is sea, the west half is 10 m high. */
export function twinFixture(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resqnet-twin-'));
  const w = 40,
    h = 20,
    grid = new Int16Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const x = i % w;
    grid[i] = x >= 38 ? 0 : x >= 20 ? 20 : 100;
  }
  const pt = (id: string, k: string, n: string, lng: number, lat: number) => ({
    type: 'Feature',
    properties: { id, k, n },
    geometry: { type: 'Point', coordinates: [lng, lat] },
  });
  fs.writeFileSync(path.join(dir, 'terrain-grid.bin'), Buffer.from(grid.buffer));
  fs.writeFileSync(
    path.join(dir, 'terrain.geojson'),
    JSON.stringify({ width: w, height: h, west: 80, north: 13.2, stepDeg: 0.01 }),
  );
  fs.writeFileSync(
    path.join(dir, 'osm-infrastructure.geojson'),
    JSON.stringify({
      features: [
        pt('node/1', 'hospital', 'TEST low hospital', 80.255, 13.105),
        pt('node/2', 'hospital', 'TEST high hospital', 80.055, 13.105),
        pt('node/3', 'power_substation', 'TEST substation', 80.065, 13.105),
        pt('node/4', 'power_substation', 'TEST far substation', 80.265, 13.105),
      ],
    }),
  );
  fs.writeFileSync(
    path.join(dir, 'osm-roads.geojson'),
    JSON.stringify({
      features: [
        {
          properties: { c: 'primary' },
          geometry: {
            type: 'LineString',
            coordinates: [
              [80.25, 13.1],
              [80.26, 13.1],
            ],
          },
        },
      ],
    }),
  );
  return dir;
}

/** Superuser connection used only to arrange/inspect fixtures in the isolated test database. */
export async function admin<T>(fn: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  await c.connect();
  try {
    return await fn(c);
  } finally {
    await c.end();
  }
}

/** Fictional, test-only jurisdictions. These never appear outside the test database. */
export async function resetFixtures() {
  await admin(async c => {
    await c
      .query(
        `TRUNCATE audit_log, notification_events, notifications, reports, facilities, resources, data_records, ingest_quarantine,
      user_role_assignments, profiles, admin_areas, data_sources, dataset_definitions, ingestion_runs, raw_payloads, data_quality_issues, official_alerts, import_batches, dataset_evidence, hazard_events, incidents, simulation.runs RESTART IDENTITY CASCADE`,
      )
      .catch(async () => {
        // audit_log has a TRUNCATE guard trigger; lift it only inside the test database.
        await c.query(
          'ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_truncate; ALTER TABLE notification_events DISABLE TRIGGER notification_events_no_update',
        );
        await c.query(`TRUNCATE audit_log, notification_events, notifications, reports, facilities, resources, data_records, ingest_quarantine,
        user_role_assignments, profiles, admin_areas, data_sources, dataset_definitions, ingestion_runs, raw_payloads, data_quality_issues, official_alerts, import_batches, dataset_evidence, hazard_events, incidents, simulation.runs RESTART IDENTITY CASCADE`);
        await c.query(
          'ALTER TABLE audit_log ENABLE TRIGGER audit_log_no_truncate; ALTER TABLE notification_events ENABLE TRIGGER notification_events_no_update',
        );
      });
    await c.query(
      `INSERT INTO admin_areas (id, level, parent_id, name) VALUES
      ($1,'state',NULL,'TEST State'), ($2,'district',$1,'TEST District A'), ($3,'district',$1,'TEST District B'), ($4,'ward',$2,'TEST Ward A1')`,
      [AREA.state, AREA.distA, AREA.distB, AREA.wardA1],
    );
    for (const [id, email] of Object.entries(ID))
      await c.query('INSERT INTO profiles (id, email) VALUES ($1,$2)', [
        (ID as Record<string, string>)[id],
        `${id}@test.invalid`,
      ]);
    const assign = (
      user: string,
      role: string,
      area: string | null,
      createdBy = ID.admin1,
      verifiedBy = ID.admin2,
    ) =>
      c.query(
        `INSERT INTO user_role_assignments (user_id, role_key, area_id, status, created_by, verified_by, verified_at, verification_note)
       VALUES ($1,$2,$3,'active',$4,$5,now(),'test fixture: verified out of band')`,
        [user, role, area, createdBy, verifiedBy],
      );
    await assign(ID.responderA, 'emergency_responder', AREA.distA);
    await assign(ID.responderB, 'emergency_responder', AREA.distB);
    await assign(ID.volunteerA, 'verified_volunteer', AREA.distA);
    await assign(ID.stateAuth, 'state_authority', AREA.state);
    // Same ROLE as stateAuth (so it holds data.import / data.verify / ingest.run) but only over ONE district: must not act statewide.
    await assign(ID.distAuthA, 'state_authority', AREA.distA);
    await assign(ID.distAuthB, 'state_authority', AREA.distB);
    await assign(ID.admin1, 'system_admin', null, ID.admin2, ID.admin2);
    await assign(ID.admin2, 'system_admin', null, ID.admin1, ID.admin1);
  });
}
