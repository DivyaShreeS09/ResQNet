import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import {
  API_URL,
  AREA,
  ID,
  INGEST_URL,
  ADMIN_URL,
  admin,
  bearer,
  buildApp,
  resetFixtures,
} from '../helpers/env';
import { createDb, type Db } from '../../src/backend/db/db.js';
import { runSource } from '../../src/backend/ingest/pipeline.js';
import { seedRegistry } from '../../scripts/seed-source-registry.js';
import { seedEvidence } from '../../scripts/seed-dataset-evidence.js';

// SYNTHETIC FIXTURES ONLY. Fictional jurisdictions (TEST State / District A / District B), fictional codes, *.invalid hosts.
// Nothing below is a government record, and nothing here proves a live government integration.
let app: Express;
let close: () => Promise<void>;
let ingest: Db;
beforeAll(async () => {
  ingest = createDb(INGEST_URL);
  ({ app, close } = await buildApp({ ingestDb: ingest }, { INGEST_DATABASE_URL: INGEST_URL }));
});
afterAll(async () => {
  await close();
  await ingest.close();
});
beforeEach(async () => {
  await resetFixtures();
  await admin(c =>
    c.query(
      `UPDATE admin_areas SET code_system='LGD', official_code = CASE id WHEN $1 THEN 'T-DA' WHEN $2 THEN 'T-DB' END WHERE id IN ($1,$2)`,
      [AREA.distA, AREA.distB],
    ),
  );
});

async function mkSource(over: Record<string, unknown> = {}): Promise<string> {
  const o: Record<string, unknown> = {
    organisation: 'TEST Org',
    name: `TEST source ${Math.random()}`,
    classification: 'official_reference',
    is_synthetic: false,
    ...over,
  };
  const keys = Object.keys(o);
  return admin(
    async c =>
      (
        await c.query(
          `INSERT INTO data_sources (${keys.join(',')}) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`,
          keys.map(k => o[k]),
        )
      ).rows[0].id,
  );
}
const post = async (path: string, who: string, buf?: Buffer | object) =>
  request(app)
    .post(path)
    .set(await bearer(who))
    .set('Content-Type', 'application/octet-stream')
    .send(Buffer.isBuffer(buf) ? buf : Buffer.from(JSON.stringify(buf ?? [])));
const preview = (src: string, who: string, rows: object[], scope?: string) =>
  post(
    `/api/admin/data/imports/preview?kind=facilities&format=json&sourceId=${src}&datasetVersion=test-v1${scope ? `&scopeAreaId=${scope}` : ''}`,
    who,
    rows,
  );
const commit = (batch: string, who: string, rows: object[]) =>
  post(`/api/admin/data/imports/${batch}/commit`, who, rows);
const verify = async (batchId: string, who: string) =>
  request(app)
    .post('/api/admin/data/verify')
    .set(await bearer(who))
    .send({ importBatchId: batchId, note: 'checked against the published file' });
const hosp = (id: string, area?: string, extra: object = {}) => ({
  name: `TEST hospital ${id}`,
  kind: 'hospital',
  official_identifier: id,
  official_address: `TEST address ${id}`,
  lat: 13.0,
  lng: 80.2,
  ...(area ? { area_code: area } : {}),
  ...extra,
});
const audits = async (action: string) =>
  (await admin(c => c.query('SELECT actor_id, meta FROM audit_log WHERE action = $1', [action]))).rows;
const facilities = () =>
  admin(c =>
    c.query(
      'SELECT official_identifier, verification, location IS NULL AS no_location, registered_capacity, capacity_total, capacity_available, contact_phone, source_attributes FROM facilities ORDER BY official_identifier',
    ),
  );

describe('jurisdiction-scoped data permissions', () => {
  it('a district-level assignment holding data.import cannot import statewide or into another district', async () => {
    const src = await mkSource();
    expect((await preview(src, ID.distAuthA, [hosp('H1', 'T-DA')])).status).toBe(403); // statewide scope needs a STATE assignment
    expect((await preview(src, ID.distAuthA, [hosp('H1', 'T-DB')], AREA.distB)).status).toBe(403); // another district
    const ok = await preview(src, ID.distAuthA, [hosp('H1', 'T-DA')], AREA.distA);
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body).toMatchObject({ total: 1, valid: 1 });
    const denied = await audits('authz.out_of_scope');
    expect(denied.length).toBe(2);
    expect(denied.every(d => d.actor_id === ID.distAuthA)).toBe(true);
  });
  it('a state-level assignment covers the whole state; a technical admin may load data but never verify it', async () => {
    const src = await mkSource();
    expect((await preview(src, ID.stateAuth, [hosp('H1', 'T-DA')])).status).toBe(200);
    expect((await preview(src, ID.stateAuth, [hosp('H2', 'T-DB')], AREA.distB)).status).toBe(200);
    expect((await preview(src, ID.admin1, [hosp('H3')])).status).toBe(200);
    expect((await preview(src, ID.responderA, [hosp('H4')], AREA.distA)).status).toBe(403); // no data.import at all
    expect((await preview(src, ID.citizen1, [hosp('H4')])).status).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/admin/data/imports/preview?kind=facilities&format=json&sourceId=${src}`)
          .send([])
      ).status,
    ).toBe(401);
  });
  it('rows must lie inside the declared scope and carry an area; nothing is guessed', async () => {
    const src = await mkSource();
    const p = await preview(
      src,
      ID.distAuthA,
      [hosp('IN', 'T-DA'), hosp('OUT', 'T-DB'), hosp('NOAREA')],
      AREA.distA,
    );
    expect(p.status).toBe(200);
    expect(p.body).toMatchObject({ total: 3, valid: 1, invalid: 2 });
    const reasons = Object.fromEntries(
      p.body.sample.map((s: { index: number; reasons: string[] }) => [s.index, s.reasons]),
    );
    expect(reasons[1]).toContain('outside_scope');
    expect(reasons[2]).toContain('area_required_for_scoped_import');
  });
  it('a statewide batch can be committed and verified only with statewide authority, and never by its importer', async () => {
    const src = await mkSource();
    const rows = [hosp('H1', 'T-DA')];
    const p = await preview(src, ID.admin1, rows);
    expect(p.status).toBe(200);
    expect((await commit(p.body.batchId, ID.distAuthA, rows)).status).toBe(403);
    const c = await commit(p.body.batchId, ID.admin1, rows);
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body.imported).toBe(1);
    expect((await verify(p.body.batchId, ID.distAuthA)).status).toBe(403); // district authority cannot vouch statewide
    expect((await verify(p.body.batchId, ID.distAuthB)).status).toBe(403);
    expect((await verify(p.body.batchId, ID.admin1)).status).toBe(403); // no data.verify, and the importer
    expect((await verify(p.body.batchId, ID.stateAuth)).body).toMatchObject({
      success: true,
      verified: 1,
      blocked: 0,
    });
  });
  it('a district batch can be verified only by someone covering that district, and not by its own importer', async () => {
    const src = await mkSource();
    const rows = [hosp('H1', 'T-DA')];
    const p = await preview(src, ID.distAuthA, rows, AREA.distA);
    await commit(p.body.batchId, ID.distAuthA, rows);
    expect((await verify(p.body.batchId, ID.distAuthB)).status).toBe(403); // other district
    expect((await verify(p.body.batchId, ID.distAuthA)).status).toBe(403); // the importer cannot verify their own import
    expect((await facilities()).rows[0].verification).toBe('unverified');
    expect((await verify(p.body.batchId, ID.stateAuth)).body).toMatchObject({ verified: 1 });
  });
  it('listing and rollback respect scope', async () => {
    const src = await mkSource();
    const a = await preview(src, ID.admin1, [hosp('A1', 'T-DA')], AREA.distA);
    const b = await preview(src, ID.admin1, [hosp('B1', 'T-DB')], AREA.distB);
    const s = await preview(src, ID.admin1, [hosp('S1')]);
    const list = async (who: string) =>
      (
        await request(app)
          .get('/api/admin/data/imports')
          .set(await bearer(who))
      ).body.data
        .map((x: { id: string }) => x.id)
        .sort();
    expect(await list(ID.distAuthA)).toEqual([a.body.batchId]);
    expect(await list(ID.distAuthB)).toEqual([b.body.batchId]);
    expect(await list(ID.stateAuth)).toEqual([a.body.batchId, b.body.batchId, s.body.batchId].sort());
    await commit(a.body.batchId, ID.admin1, [hosp('A1', 'T-DA')]);
    expect((await post(`/api/admin/data/imports/${a.body.batchId}/rollback`, ID.distAuthB)).status).toBe(403);
    expect((await post(`/api/admin/data/imports/${a.body.batchId}/rollback`, ID.distAuthA)).status).toBe(200);
  });
  it('ingest.run is scoped to the source, and a revoked assignment loses access on the next request', async () => {
    const dA = await mkSource({ scope_area_id: AREA.distA });
    const statewide = await mkSource();
    const run = async (id: string, who: string) =>
      request(app)
        .post(`/api/admin/data/sources/${id}/run`)
        .set(await bearer(who));
    expect((await run(dA, ID.distAuthA)).status).toBe(200); // disabled source: skipped, not fetched
    expect((await run(dA, ID.distAuthA)).body.status).toBe('skipped_disabled');
    expect((await run(dA, ID.distAuthB)).status).toBe(403);
    expect((await run(statewide, ID.distAuthA)).status).toBe(403);
    expect((await run(statewide, ID.stateAuth)).status).toBe(200);
    expect((await run(dA, ID.responderA)).status).toBe(403);
    expect((await request(app).post(`/api/admin/data/sources/${dA}/run`)).status).toBe(401);
    await admin(c =>
      c.query(
        `UPDATE user_role_assignments SET status='revoked', revoked_at=now(), revoked_by=$2 WHERE user_id=$1`,
        [ID.distAuthA, ID.admin1],
      ),
    );
    expect((await run(dA, ID.distAuthA)).status).toBe(403);
  });
  it('scoped data roles cannot configure sources or escalate by registering one', async () => {
    const r = await request(app)
      .post('/api/admin/data/sources')
      .set(await bearer(ID.distAuthA))
      .send({ organisation: 'x', name: 'y', classification: 'official_reference' });
    expect(r.status).toBe(403);
    const s = await mkSource();
    expect(
      (
        await request(app)
          .patch(`/api/admin/data/sources/${s}`)
          .set(await bearer(ID.distAuthA))
          .send({ enabled: true })
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .patch(`/api/admin/data/sources/${s}`)
          .set(await bearer(ID.stateAuth))
          .send({ enabled: true })
      ).status,
    ).toBe(403); // state authority is not a technical administrator
  });
});

describe('address-only facilities and registered capacity', () => {
  it('keeps address-only records address-only, stores registered capacity apart from availability, and ignores live-availability fields', async () => {
    const src = await mkSource();
    const rows = [
      {
        name: 'TEST centre 1',
        kind: 'shelter',
        official_identifier: 'C1',
        official_address: 'TEST address 1',
        registered_capacity: '120',
        source_zone: '1',
        source_ward: '2',
        source_serial: '1',
        capacity_available: 99,
        capacity_total: 500,
        beds: 40,
        phone: '9999999999',
        designation: 'listed by TEST authority',
        designation_reference: 'TEST list 1',
      },
      {
        name: 'TEST centre 2',
        kind: 'shelter',
        official_identifier: 'C2',
        official_address: 'TEST address 2',
      },
    ];
    const p = await preview(src, ID.admin1, rows);
    expect(p.body).toMatchObject({ total: 2, valid: 2, invalid: 0 });
    const c = await commit(p.body.batchId, ID.admin1, rows);
    expect(c.body.imported).toBe(2);
    const f = (await facilities()).rows;
    expect(f[0]).toMatchObject({
      official_identifier: 'C1',
      verification: 'unverified',
      no_location: true,
      registered_capacity: 120,
      capacity_available: null,
      capacity_total: null,
      source_attributes: { source_zone: '1', source_ward: '2', source_serial: '1' },
    });
    expect(f[1]).toMatchObject({ no_location: true, registered_capacity: null, capacity_available: null });
    expect(f[0].contact_phone).toBe('9999999999'); // only because a phone column was supplied; never extracted by default
    const v = await verify(p.body.batchId, ID.stateAuth); // a facility with no verified point can never become verified
    expect(v.body).toMatchObject({ verified: 0, blocked: 2 });
    expect((await facilities()).rows.every(x => x.verification === 'unverified')).toBe(true);
  });
  it('rejects rows with neither coordinates nor an address, negative capacity, and impossible coordinates', async () => {
    const src = await mkSource();
    const p = await preview(src, ID.admin1, [
      { name: 'a', kind: 'hospital', official_identifier: 'X1' },
      { ...hosp('X2'), registered_capacity: '-5' },
      { ...hosp('X3'), lat: 95, lng: 80 },
      { ...hosp('X4'), registered_capacity: 'many' },
      hosp('OK'),
    ]);
    expect(p.body).toMatchObject({ total: 5, valid: 1, invalid: 4 });
    const all = p.body.sample.flatMap((s: { reasons: string[] }) => s.reasons).join(' ');
    expect(all).toMatch(/missing_coordinates_and_address/);
    expect(all).toMatch(/invalid_registered_capacity/);
    expect(all).toMatch(/coordinates|latitude|out_of/i);
  });
  it('public facilities require BOTH verification and a licence-cleared, non-synthetic source', async () => {
    const src = await mkSource({ licence: 'permission_required' });
    await admin(c =>
      c.query(
        `INSERT INTO facilities (kind, name, source_id, location, verification, last_verified_at, official_identifier) VALUES ('hospital','TEST H',$1,ST_SetSRID(ST_MakePoint(80.2,13),4326),'verified',now(),'V1')`,
        [src],
      ),
    );
    const pub = () =>
      admin(c => c.query('SELECT count(*)::int n FROM public_facilities')).then(r => r.rows[0].n);
    expect(await pub()).toBe(0);
    await admin(c => c.query(`UPDATE data_sources SET licence='permission_granted' WHERE id=$1`, [src]));
    expect(await pub()).toBe(1);
    await admin(c => c.query(`UPDATE data_sources SET is_synthetic=true WHERE id=$1`, [src]));
    expect(await pub()).toBe(0);
  });
});

describe('dataset evidence register', () => {
  const ev = (o: Record<string, unknown> = {}) => {
    const d: Record<string, unknown> = {
      slug: `test-${Math.random().toString(36).slice(2, 8)}`,
      title: 'T',
      authority: 'A',
      landing_url: 'https://x.invalid',
      temporal_class: 'reference',
      ...o,
    };
    const k = Object.keys(d);
    return admin(c =>
      c.query(
        `INSERT INTO dataset_evidence (${k.join(',')}) VALUES (${k.map((_, i) => `$${i + 1}`).join(',')})`,
        k.map(x => d[x]),
      ),
    );
  };
  const SHA = 'a'.repeat(64),
    T = '2026-12-11T00:00:00Z';
  it('a stage cannot be claimed without the evidence before it', async () => {
    await expect(ev({ downloaded_at: T, access_verified_at: T })).rejects.toThrow(/check/); // no file hash
    await expect(ev({ downloaded_at: T, file_sha256: SHA })).rejects.toThrow(/check/); // access never verified
    await expect(
      ev({ access_verified_at: T, downloaded_at: T, file_sha256: SHA, quality_validated_at: T }),
    ).rejects.toThrow(/check/); // quality before schema
    await expect(
      ev({
        access_verified_at: T,
        downloaded_at: T,
        file_sha256: SHA,
        schema_validated_at: T,
        quality_validated_at: T,
        imported_at: T,
        approved_at: T,
        licence: 'open_licence_confirmed',
        licence_checked_at: T,
      }),
    ).rejects.toThrow(/check/); // approval needs approved_for
    await expect(ev({ expected_record_count: 10 })).rejects.toThrow(/check/); // a denominator needs its basis
  });
  it('approval additionally needs a licence that permits the use; permission_required or unknown can never be approved', async () => {
    const chain = {
      access_verified_at: T,
      downloaded_at: T,
      file_sha256: SHA,
      schema_validated_at: T,
      quality_validated_at: T,
      imported_at: T,
      licence_checked_at: T,
      approved_at: T,
      approved_for: ['map_display'],
    };
    await expect(ev({ ...chain, licence: 'permission_required' })).rejects.toThrow(/check/);
    await expect(ev({ ...chain, licence: 'unknown' })).rejects.toThrow(/check/);
    await expect(ev({ ...chain, licence: 'restricted' })).rejects.toThrow(/check/);
    await ev({ ...chain, licence: 'permission_granted' }); // the only way through
  });
  it('is readable by the public only through a view that shows stages, not file hashes or internal actions', async () => {
    await ev({
      slug: 'pub-1',
      file_sha256: SHA,
      access_verified_at: T,
      downloaded_at: T,
      required_action: 'internal note',
      blocked_reason: 'x',
    });
    const r = await request(app).get('/api/evidence');
    expect(r.status).toBe(200);
    const row = r.body.data.find((x: { slug: string }) => x.slug === 'pub-1');
    expect(row).toMatchObject({
      access_verified: true,
      downloaded: true,
      imported: false,
      approved: false,
      blocked: true,
    });
    expect(JSON.stringify(r.body)).not.toMatch(/aaaaaaaa|internal note/);
    expect(r.body.note).toMatch(/discovered, not approved/);
    await expect(admin(c => c.query(`SET ROLE anon; SELECT 1 FROM dataset_evidence`))).rejects.toThrow(
      /permission denied/,
    );
  });
  it('the shipped seed is idempotent, local-only, and approves nothing', async () => {
    const url = ADMIN_URL;
    await seedRegistry(url);
    const a = await seedEvidence(url);
    const b = await seedEvidence(url);
    expect(a.written).toBe(b.written);
    expect(a.written).toBeGreaterThanOrEqual(9);
    const rows = (
      await admin(c =>
        c.query(
          'SELECT slug, licence, approved_at, imported_at, blocked_reason, rejected_reason FROM dataset_evidence',
        ),
      )
    ).rows;
    expect(rows.length).toBe(a.written);
    expect(rows.every(r => r.approved_at === null)).toBe(true);
    expect(rows.every(r => r.imported_at === null)).toBe(true); // nothing imported in the test database
    expect(rows.find(r => r.slug === 'gcc-relief-centres-2025')).toMatchObject({
      licence: 'permission_required',
    });
    await expect(seedEvidence('postgres://u:p@db.example.com:5432/x')).rejects.toThrow(/non-local/);
    const cov = await request(app)
      .get('/api/admin/data/coverage')
      .set(await bearer(ID.admin1));
    expect(cov.body.evidenceStages).toMatchObject({ approved: 0, imported: 0 });
    expect(cov.body.evidenceStages.discovered).toBe(a.written);
  });
});

describe('REST API connector through the pipeline (synthetic fixture, not a live integration)', () => {
  const KEY = 'TEST-KEY-do-not-use-0123456789',
    URL_ = 'https://api.data.gov.in/resource/12345678-1234-4234-8234-123456789abc';
  const body = (s: string) => ({
    [Symbol.asyncIterator]: async function* () {
      yield Buffer.from(s);
    },
  });
  const noSleep = async () => {};
  const obsAt = new Date(Date.now() - 3600_000).toISOString();
  const serve =
    (records: object[], total: number | undefined, status = 200) =>
    async (url?: URL) => {
      const off = Number(url?.searchParams.get('offset') ?? 0),
        lim = Number(url?.searchParams.get('limit') ?? 1000),
        page = records.slice(off, off + lim); // honours paging like the real API
      return {
        status,
        headers: { 'content-type': 'application/json' },
        body: body(
          status === 200
            ? JSON.stringify({ ...(total === undefined ? {} : { total }), count: page.length, records: page })
            : '',
        ),
      };
    };
  const mk = async (withMap = true) => {
    const src = await mkSource({
      is_synthetic: true,
      access_method: 'rest_api',
      dataset_url: URL_,
      allowed_hosts: ['api.data.gov.in'],
      auth_required: true,
      credential_env: 'TEST_OGD_KEY',
      classification: 'official_observation',
    });
    const map = withMap
      ? {
          constants: { type: 'rainfall_observation', unit: 'mm', basis: 'station' },
          fields: { stationRef: 'stn', value: 'rain', observedAt: 'ts' },
        }
      : null;
    await admin(c =>
      c.query(
        `INSERT INTO dataset_definitions (source_id, key, name, record_type, unit, field_map) VALUES ($1,'rain','rain','rainfall_observation','mm',$2)`,
        [src, map ? JSON.stringify(map) : null],
      ),
    );
    return src;
  };
  const go = (src: string, transport: unknown, env: NodeJS.ProcessEnv = { TEST_OGD_KEY: KEY }) =>
    runSource(ingest, src, {
      trigger: 'fixture_test',
      env,
      sleep: noSleep,
      fetchOverrides: { transport: transport as never },
    });
  const recs = (n: number, bad = false) =>
    Array.from({ length: n }, (_, i) => ({
      stn: `S${i}`,
      rain: bad && i === 0 ? '-4' : String(i + 1),
      ts: obsAt,
    }));

  it('maps, validates and stores every record, and records source total next to what was retrieved', async () => {
    const src = await mk();
    const r = await go(src, serve(recs(3), 3));
    expect(r).toMatchObject({ status: 'succeeded', seen: 3, stored: 3, quarantined: 0 });
    const run = (
      await admin(c =>
        c.query('SELECT items_seen, items_available, status FROM ingestion_runs WHERE id=$1', [r.runId]),
      )
    ).rows[0];
    expect(run).toMatchObject({ items_seen: 3, items_available: 3, status: 'succeeded' });
    const stored = (await admin(c => c.query(`SELECT verification, record_type FROM data_records`))).rows;
    expect(stored).toHaveLength(3);
    expect(stored.every(s => s.verification !== 'verified')).toBe(true); // passing schema validation does not verify anything
  });
  it('reports an INCOMPLETE retrieval as partial, never as success', async () => {
    const src = await mk();
    const r = await go(src, serve(recs(3), 10));
    expect(r).toMatchObject({ status: 'partial', errorClass: 'incomplete_retrieval', seen: 3, stored: 3 });
    expect(
      (await admin(c => c.query('SELECT items_available FROM ingestion_runs WHERE id=$1', [r.runId]))).rows[0]
        .items_available,
    ).toBe(10);
  });
  it('an unknown total is flagged, and invalid records are quarantined rather than dropped or repaired', async () => {
    const src = await mk();
    const r = await go(src, serve(recs(3, true), undefined));
    expect(r.status).toBe('partial');
    expect(r).toMatchObject({ seen: 3, stored: 2, quarantined: 1 });
    expect(
      (await admin(c => c.query('SELECT reason_codes FROM ingest_quarantine'))).rows[0].reason_codes.join(),
    ).toMatch(/impossible_negative_value/);
  });
  it('fails closed without a key (no request made), without a reviewed field_map, and on rejected credentials; the key never reaches the database', async () => {
    const src = await mk();
    let calls = 0;
    const spy = async () => {
      calls++;
      return serve([], 0)();
    };
    expect(await go(src, spy, {})).toMatchObject({ status: 'failed', errorClass: 'missing_credentials' });
    expect(calls).toBe(0);
    const bad = await go(src, serve([], undefined, 401));
    expect(bad).toMatchObject({ status: 'failed', errorClass: 'auth_failed' });
    const noMap = await mk(false);
    expect(await go(noMap, serve(recs(1), 1))).toMatchObject({
      status: 'failed',
      errorClass: 'schema_error',
    });
    const dump = JSON.stringify(
      (
        await admin(c =>
          c.query(
            `SELECT to_jsonb(r) j FROM ingestion_runs r UNION ALL SELECT to_jsonb(q) FROM ingest_quarantine q UNION ALL SELECT to_jsonb(a) FROM audit_log a`,
          ),
        )
      ).rows,
    );
    expect(dump).not.toContain(KEY);
  });
  it('attributes a point to a district only when a VERIFIED boundary uniquely contains it; otherwise attribution stays unknown', async () => {
    // Synthetic test squares (NOT Tamil Nadu boundaries): A = lon 80.0-80.4, B = 80.4-80.8, same latitudes. Their shared edge is lon 80.4.
    await admin(c =>
      c.query(
        `UPDATE admin_areas SET geom = ST_Multi(ST_MakeEnvelope(80.0,12.9,80.4,13.2,4326)), verification='verified' WHERE id=$1`,
        [AREA.distA],
      ),
    );
    await admin(c =>
      c.query(
        `UPDATE admin_areas SET geom = ST_Multi(ST_MakeEnvelope(80.4,12.9,80.8,13.2,4326)), verification='verified' WHERE id=$1`,
        [AREA.distB],
      ),
    );
    const src = await mk();
    await admin(c =>
      c.query('UPDATE dataset_definitions SET field_map = $2 WHERE source_id=$1', [
        src,
        JSON.stringify({
          constants: { type: 'rainfall_observation', unit: 'mm', basis: 'station' },
          fields: { stationRef: 'stn', value: 'rain', observedAt: 'ts', lng: 'lng', lat: 'lat' },
        }),
      ]),
    );
    const at = (stn: string, lng?: number, lat?: number) => ({
      stn,
      rain: '5',
      ts: obsAt,
      ...(lng === undefined ? {} : { lng: String(lng), lat: String(lat) }),
    });
    const r = await go(
      src,
      serve(
        [
          at('inA', 80.2, 13.0),
          at('inB', 80.6, 13.0),
          at('border', 80.4, 13.0),
          at('outside', 79.0, 10.0),
          at('nolocation'),
        ],
        5,
      ),
    );
    expect(r).toMatchObject({ seen: 5, stored: 5 });
    const rows = Object.fromEntries(
      (await admin(c => c.query('SELECT station_ref, area_id, quality_flags FROM data_records'))).rows.map(
        x => [x.station_ref, x],
      ),
    );
    expect(rows.inA.area_id).toBe(AREA.distA);
    expect(rows.inB.area_id).toBe(AREA.distB);
    expect(rows.border.area_id).toBeNull();
    expect(rows.border.quality_flags).toContain('geographic_attribution_ambiguous'); // never forced into one district
    expect(rows.outside.area_id).toBeNull();
    expect(rows.outside.quality_flags).toContain('geographic_attribution_unknown');
    expect(rows.nolocation.area_id).toBeNull();
    expect(rows.nolocation.quality_flags).toContain('no_location');
    // An unverified boundary is not used for attribution.
    await admin(c => c.query(`UPDATE admin_areas SET verification='unverified' WHERE id=$1`, [AREA.distA]));
    const src2 = await mk();
    await admin(c =>
      c.query(
        'UPDATE dataset_definitions SET field_map = (SELECT field_map FROM dataset_definitions WHERE source_id=$1) WHERE source_id=$2',
        [src, src2],
      ),
    );
    await go(src2, serve([at('inA', 80.2, 13.0)], 1));
    expect(
      (
        await admin(c =>
          c.query('SELECT area_id, quality_flags FROM data_records WHERE source_id=$1', [src2]),
        )
      ).rows[0],
    ).toMatchObject({ area_id: null });
  });
  it('nothing is fabricated when the API returns nothing: zero records is zero records, not zero risk', async () => {
    const src = await mk();
    const r = await go(src, serve([], 0));
    expect(r).toMatchObject({ seen: 0, stored: 0 });
    expect((await admin(c => c.query('SELECT count(*)::int n FROM data_records'))).rows[0].n).toBe(0);
  });
});

describe('rate-limit store outage (shared Postgres store)', () => {
  it('privileged admin routes fail CLOSED with a retry hint; public and emergency routes keep working', async () => {
    const real = createDb(API_URL);
    const broken: Db = {
      ping: () => real.ping(),
      close: () => real.close(),
      withContext: (ctx, fn) =>
        real.withContext(ctx, q =>
          fn(
            ctx.kind === 'anon'
              ? (new Proxy(q, {
                  get: (t, p) =>
                    p === 'query'
                      ? (sql: unknown, ...a: unknown[]) =>
                          /rate_limit_hit/.test(String(sql))
                            ? Promise.reject(new Error('store down'))
                            : (t as never as { query: Function }).query(sql, ...a)
                      : (t as never)[p as never],
                }) as typeof q)
              : q,
          ),
        ),
    };
    const b = await buildApp({ db: broken }, { RATE_LIMIT_STORE: 'postgres' });
    try {
      const adm = await request(b.app)
        .get('/api/admin/data/sources')
        .set(await bearer(ID.admin1));
      expect(adm.status).toBe(503);
      expect(adm.body.error.code).toBe('rate_limit_unavailable');
      expect(adm.headers['retry-after']).toBe('30');
      const pub = await request(b.app).get('/api/sources');
      expect(pub.status).toBe(200); // public information still served (fail open)
      const rep = await request(b.app).post('/api/reports').send({}); // reaches validation, not a limiter error
      expect([400, 401, 422]).toContain(rep.status);
    } finally {
      await b.close();
    }
  });
});
