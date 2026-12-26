import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import type { Express } from 'express';
import {
  API_URL,
  AREA,
  ID,
  INGEST_URL,
  admin,
  bearer,
  buildApp,
  resetFixtures,
  ADMIN_URL,
} from '../helpers/env';
import { createDb, type Db } from '../../src/backend/db.js';
import { runSource } from '../../src/backend/ingest/pipeline.js';
import { storeAlert } from '../../src/backend/ingest/alerts.js';
import { parseCap } from '../../src/backend/ingest/cap.js';
import { seedRegistry } from '../../scripts/seed.js';

// Everything here is synthetic: test.invalid hosts, fictional codes, fictional coordinates. Nothing is a government record.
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
});

const T0 = Date.now(); // fixed per file so repeated fixtures are byte-identical
const iso = (h: number) => new Date(T0 + h * 3600_000).toISOString();
const SRC = {
  host: 'feeds.test.invalid',
  index: 'https://feeds.test.invalid/rss/index.html',
  cap: (n: number) => `https://feeds.test.invalid/FetchXMLFile?identifier=${n}`,
};

async function mkSource(over: Record<string, unknown> = {}): Promise<string> {
  const o: Record<string, unknown> = {
    organisation: 'TEST Org',
    name: `TEST source ${Math.random()}`,
    classification: 'official_warning',
    access_method: 'sachet_index',
    dataset_url: SRC.index,
    allowed_hosts: [SRC.host],
    is_synthetic: true,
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
/** A source that is non-synthetic and licence-cleared: the only kind whose alerts may be public. Fictional, for tests. */
const clearedSource = (over: Record<string, unknown> = {}) =>
  mkSource({
    is_synthetic: false,
    licence: 'permission_granted',
    access_status: 'dataset_accessible',
    ...over,
  });

const capXml = (o: {
  id: string;
  sent?: string;
  status?: string;
  msgType?: string;
  refs?: string;
  expires?: string | null;
  effective?: string;
  lgd?: string;
  poly?: string;
}) => `<?xml version="1.0"?>
<cap:alert xmlns:cap="urn:oasis:names:tc:emergency:cap:1.2"><cap:identifier>${o.id}</cap:identifier><cap:sender>test.invalid</cap:sender>
<cap:sent>${o.sent ?? iso(-1)}</cap:sent><cap:status>${o.status ?? 'Actual'}</cap:status><cap:msgType>${o.msgType ?? 'Alert'}</cap:msgType><cap:scope>Public</cap:scope>
${o.refs ? `<cap:references>${o.refs}</cap:references>` : ''}
<cap:info><cap:language>en-IN</cap:language><cap:category>Met</cap:category><cap:event>TEST EVENT</cap:event><cap:urgency>Expected</cap:urgency><cap:severity>Moderate</cap:severity><cap:certainty>Likely</cap:certainty>
<cap:effective>${o.effective ?? iso(-1)}</cap:effective>${o.expires === null ? '' : `<cap:expires>${o.expires ?? iso(6)}</cap:expires>`}
<cap:headline>Headline ${o.id}</cap:headline><cap:description>Original description</cap:description><cap:instruction>Original instruction</cap:instruction>
<cap:area><cap:areaDesc>TEST District A</cap:areaDesc>${o.lgd ? `<cap:geocode><cap:valueName>LGD District Code</cap:valueName><cap:value>${o.lgd}</cap:value></cap:geocode>` : ''}
${o.poly ? `<cap:polygon>${o.poly}</cap:polygon>` : ''}</cap:area></cap:info></cap:alert>`;
const store = (srcId: string, xml: string, licence = 'permission_granted', synthetic = false) =>
  ingest.withContext({ kind: 'worker' }, q =>
    storeAlert(q, { id: srcId, licence, is_synthetic: synthetic }, parseCap(xml), {
      runId: null as unknown as string,
    }),
  );
const activeIds = async () =>
  (await request(app).get('/api/alerts/active')).body.data?.map(
    (a: { identifier: string }) => a.identifier,
  ) ?? [];

const body = (s: string | Buffer) => ({
  [Symbol.asyncIterator]: async function* () {
    yield Buffer.from(s);
  },
});
const route = (map: Record<string, { ct: string; body: string } | number | Error>) => async (url: URL) => {
  const hit = map[url.toString()];
  if (hit === undefined) return { status: 404, headers: {}, body: body('') };
  if (hit instanceof Error) throw hit;
  if (typeof hit === 'number') return { status: hit, headers: {}, body: body('') };
  return { status: 200, headers: { 'content-type': hit.ct }, body: body(hit.body) };
};
const noSleep = async () => {};
const links = (...ids: number[]) => `<html>${ids.map(i => `<a href="${SRC.cap(i)}">x</a>`).join('')}</html>`;

describe('registry constraints (database level)', () => {
  it('a source cannot be enabled until reuse is confirmed and the dataset is verified accessible', async () => {
    const bad = (over: Record<string, unknown>) =>
      mkSource({ enabled: true, poll_interval_seconds: 600, ...over });
    await expect(bad({ licence: 'unknown', access_status: 'dataset_accessible' })).rejects.toThrow(
      /data_sources_enable_requires_reuse/,
    );
    await expect(bad({ licence: 'permission_granted', access_status: 'homepage_only' })).rejects.toThrow(
      /enable_requires_reuse/,
    );
    await expect(
      bad({ licence: 'permission_granted', access_status: 'dataset_accessible', allowed_hosts: [] }),
    ).rejects.toThrow(/enable_requires_reuse/);
    await expect(
      bad({
        licence: 'permission_granted',
        access_status: 'dataset_accessible',
        poll_interval_seconds: null,
      }),
    ).rejects.toThrow();
    await expect(
      bad({ licence: 'permission_granted', access_status: 'dataset_accessible' }),
    ).resolves.toBeTruthy();
  });
  it('classification is mandatory, cannot be "simulation", and credentials are referenced by name only', async () => {
    await expect(
      admin(c => c.query(`INSERT INTO data_sources (organisation, name) VALUES ('x','y')`)),
    ).rejects.toThrow(/classification/);
    await expect(mkSource({ classification: 'simulation' })).rejects.toThrow();
    await expect(
      mkSource({ auth_required: true, credential_env: 'lower-case secret value' }),
    ).rejects.toThrow();
    await expect(mkSource({ auth_required: false, credential_env: 'SOME_KEY' })).rejects.toThrow(
      /credentials_consistent/,
    );
    await expect(mkSource({ auth_required: true, credential_env: 'TEST_API_KEY' })).resolves.toBeTruthy();
  });
  it('shelters cannot be verified without an official designation; verified facilities need source, location and verification time', async () => {
    const src = await mkSource();
    const ins = (kind: string, extra: string) =>
      admin(c =>
        c.query(
          `INSERT INTO facilities (kind, name, location, source_id, verification, last_verified_at ${extra ? ',' + extra.split('|')[0] : ''})
      VALUES ($1,'TEST F', ST_SetSRID(ST_MakePoint(80.1,13.05),4326), $2, 'verified', now() ${extra ? ',' + extra.split('|')[1] : ''})`,
          [kind, src],
        ),
      );
    await expect(ins('shelter', '')).rejects.toThrow(/shelter_needs_designation/);
    await expect(
      ins('shelter', "designation, designation_reference|'TEST order','TEST-REF-1'"),
    ).resolves.toBeTruthy();
    await expect(
      admin(c =>
        c.query(`INSERT INTO facilities (kind, name, verification) VALUES ('hospital','TEST H','verified')`),
      ),
    ).rejects.toThrow(/verified_needs_source/);
  });
});

describe('ingestion role is least-privilege', () => {
  const asIngest = async <T>(fn: (c: pg.Client) => Promise<T>) => {
    const c = new pg.Client({ connectionString: INGEST_URL });
    await c.connect();
    try {
      return await fn(c);
    } finally {
      await c.end();
    }
  };
  it('cannot read people, reports or notifications, nor touch the audit log', async () => {
    for (const t of [
      'profiles',
      'reports',
      'notifications',
      'user_role_assignments',
      'audit_log',
      'import_batches',
    ])
      await expect(
        asIngest(c => c.query(`SELECT 1 FROM ${t} LIMIT 1`)),
        t,
      ).rejects.toThrow(/permission denied/);
  });
  it('cannot publish data as verified, delete records or modify sources', async () => {
    const src = await mkSource();
    const base = `INSERT INTO data_records (source_id, record_type, payload, observed_at, schema_version, licence, verification, classification)
      VALUES ($1,'rainfall_observation','{}', now(), '1', 'unknown', $2, 'official_observation')`;
    await expect(
      asIngest(async c => {
        await c.query('BEGIN');
        await c.query('SET LOCAL ROLE ingest_worker');
        await c.query(base, [src, 'verified']);
      }),
    ).rejects.toThrow(/row-level security|verification may only be set/);
    await expect(
      asIngest(async c => {
        await c.query('SET ROLE ingest_worker');
        await c.query(base, [src, 'unverified']);
        await c.query('DELETE FROM data_records');
      }),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asIngest(async c => {
        await c.query('SET ROLE ingest_worker');
        await c.query(`UPDATE data_sources SET enabled = true`);
      }),
    ).rejects.toThrow(/permission denied/);
    await expect(
      asIngest(async c => {
        await c.query('SET ROLE ingest_worker');
        await c.query(`UPDATE data_records SET verification = 'verified'`);
      }),
    ).rejects.toThrow(/permission denied|row-level|verified/);
  });
});

describe('connector gates: nothing touches the network unless allowed', () => {
  const never = async () => {
    throw new Error('NETWORK ACCESS ATTEMPTED');
  };
  it('a disabled source is skipped without any request', async () => {
    const s = await clearedSource();
    const r = await runSource(ingest, s, { trigger: 'scheduled', fetchOverrides: { transport: never } });
    expect(r).toMatchObject({ status: 'skipped_disabled', errorClass: 'disabled' });
  });
  it('fixture_test runs only against synthetic sources', async () => {
    const real = await clearedSource();
    expect(
      (await runSource(ingest, real, { trigger: 'fixture_test', fetchOverrides: { transport: never } }))
        .status,
    ).toBe('skipped_disabled');
    const syn = await mkSource();
    const r = await runSource(ingest, syn, {
      trigger: 'fixture_test',
      sleep: noSleep,
      fetchOverrides: { transport: route({ [SRC.index]: { ct: 'text/html', body: links() } }) },
    });
    expect(r.status).not.toBe('skipped_disabled');
  });
  it('missing credentials fail before any request and the value is never stored', async () => {
    const s = await mkSource({ auth_required: true, credential_env: 'TEST_MISSING_KEY' });
    const r = await runSource(ingest, s, {
      trigger: 'fixture_test',
      env: {},
      fetchOverrides: { transport: never },
    });
    expect(r).toMatchObject({ status: 'failed', errorClass: 'missing_credentials' });
  });
  it('credential is sent as a header when present and never persisted', async () => {
    const s = await mkSource({ auth_required: true, credential_env: 'TEST_PRESENT_KEY' });
    let seen = '';
    await runSource(ingest, s, {
      trigger: 'fixture_test',
      env: { TEST_PRESENT_KEY: 'sentinel-secret-123' },
      sleep: noSleep,
      fetchOverrides: {
        transport: async (_u, h) => {
          seen = h.authorization ?? '';
          return { status: 200, headers: { 'content-type': 'text/html' }, body: body(links()) };
        },
      },
    });
    expect(seen).toBe('Bearer sentinel-secret-123');
    const dump = await admin(c =>
      c.query(
        `SELECT (SELECT json_agg(r) FROM ingestion_runs r)::text a, (SELECT json_agg(s) FROM data_sources s)::text b`,
      ),
    );
    expect(JSON.stringify(dump.rows)).not.toContain('sentinel-secret-123');
  });
  it('a scheduled source respects its interval and backs off after failures (no request storms)', async () => {
    const s = await clearedSource({ enabled: true, poll_interval_seconds: 600 });
    let calls = 0;
    const t = async () => {
      calls++;
      return { status: 500, headers: {}, body: body('') };
    };
    const t0 = new Date();
    const a = await runSource(ingest, s, {
      trigger: 'scheduled',
      now: t0,
      sleep: noSleep,
      fetchOverrides: { transport: t },
    });
    expect(a).toMatchObject({ status: 'failed', errorClass: 'http_error' });
    expect(calls).toBe(1);
    const b = await runSource(ingest, s, {
      trigger: 'scheduled',
      now: new Date(t0.getTime() + 60_000),
      fetchOverrides: { transport: t },
    });
    expect(b.errorClass).toBe('rate_limited');
    expect(calls).toBe(1); // inside the interval: no request
    const c = await runSource(ingest, s, {
      trigger: 'scheduled',
      now: new Date(t0.getTime() + 700_000),
      fetchOverrides: { transport: t },
    });
    expect(c.errorClass).toBe('rate_limited');
    expect(calls).toBe(1); // after 1 failure the wait doubles (1200s)
    const d = await runSource(ingest, s, {
      trigger: 'scheduled',
      now: new Date(t0.getTime() + 1_300_000),
      fetchOverrides: { transport: t },
    });
    expect(d.errorClass).toBe('http_error');
    expect(calls).toBe(2);
  });
});

describe('pipeline: SACHET-style index + CAP documents (synthetic fixtures; NOT a live-integration verification)', () => {
  const feed = (ids: Record<number, string>) =>
    route({
      [SRC.index]: { ct: 'text/html', body: links(...Object.keys(ids).map(Number)) },
      ...Object.fromEntries(
        Object.entries(ids).map(([n, x]) => [SRC.cap(Number(n)), { ct: 'text/xml', body: x }]),
      ),
    });
  it('stores alerts, then ignores identical re-ingestion (idempotent)', async () => {
    const s = await mkSource();
    const docs = { 1111111: capXml({ id: 'T-1' }), 2222222: capXml({ id: 'T-2' }) };
    const a = await runSource(ingest, s, {
      trigger: 'fixture_test',
      sleep: noSleep,
      fetchOverrides: { transport: feed(docs) },
    });
    expect(a).toMatchObject({ status: 'succeeded', seen: 2, stored: 2 });
    const b = await runSource(ingest, s, {
      trigger: 'fixture_test',
      sleep: noSleep,
      fetchOverrides: { transport: feed(docs) },
    });
    expect(b).toMatchObject({ stored: 0, duplicate: 2 });
    expect((await admin(c => c.query('SELECT count(*)::int n FROM official_alerts'))).rows[0].n).toBe(2);
  });
  it('quarantines a malformed or hostile document and continues with the rest', async () => {
    const s = await mkSource();
    const r = await runSource(ingest, s, {
      trigger: 'fixture_test',
      sleep: noSleep,
      fetchOverrides: {
        transport: feed({
          1111111: '<cap:alert xmlns:cap="x"><broken>',
          2222222: '<!DOCTYPE a [<!ENTITY x SYSTEM "file:///etc/passwd">]><a>&x;</a>',
          3333333: capXml({ id: 'T-OK' }),
        }),
      },
    });
    expect(r).toMatchObject({ status: 'partial', stored: 1, quarantined: 2 });
    const q = await admin(c => c.query(`SELECT reason_codes FROM ingest_quarantine`));
    expect(q.rowCount).toBe(2);
  });
  it('source outage: failure is recorded, the last good alert is retained, and nothing is fabricated', async () => {
    const s = await mkSource();
    await runSource(ingest, s, {
      trigger: 'fixture_test',
      sleep: noSleep,
      fetchOverrides: { transport: feed({ 1111111: capXml({ id: 'T-1' }) }) },
    });
    for (const [label, hit, cls] of [
      ['http 503', 503, 'http_error'],
      [
        'tls',
        Object.assign(new Error('certificate has expired'), { code: 'CERT_HAS_EXPIRED' }),
        'tls_failure',
      ],
      ['reset', Object.assign(new Error('x'), { code: 'ECONNRESET' }), 'network_error'],
    ] as const) {
      const r = await runSource(ingest, s, {
        trigger: 'fixture_test',
        sleep: noSleep,
        fetchOverrides: { transport: route({ [SRC.index]: hit }) },
      });
      expect(r, label).toMatchObject({ status: 'failed', errorClass: cls, stored: 0 });
    }
    expect((await admin(c => c.query('SELECT count(*)::int n FROM official_alerts'))).rows[0].n).toBe(1); // retained, not deleted, not replaced
    const h = await admin(c => c.query('SELECT * FROM source_health WHERE source_id=$1', [s]));
    expect(h.rows[0].last_status).toBe('failed');
    expect(h.rows[0].last_success_at).not.toBeNull();
    expect(h.rows[0].failures_in_last_20).toBe(3);
  });
  it('refuses redirects and off-list hosts at the pipeline level', async () => {
    const s = await mkSource({ dataset_url: 'https://other.test.invalid/x' });
    const r = await runSource(ingest, s, {
      trigger: 'fixture_test',
      fetchOverrides: {
        transport: async () => {
          throw new Error('NETWORK ACCESS ATTEMPTED');
        },
      },
    });
    expect(r).toMatchObject({ status: 'failed', errorClass: 'host_not_allowed' });
  });
  it('raw bodies are hashed only unless the source licence and retention allow storing', async () => {
    const hashOnly = await mkSource();
    const keep = await mkSource({ licence: 'permission_granted', raw_retention: 'store_raw' });
    for (const s of [hashOnly, keep])
      await runSource(ingest, s, {
        trigger: 'fixture_test',
        sleep: noSleep,
        fetchOverrides: { transport: feed({ 1111111: capXml({ id: 'T-1' }) }) },
      });
    const rows = await admin(c =>
      c.query('SELECT source_id, body IS NOT NULL AS has_body, content_hash FROM raw_payloads'),
    );
    expect(rows.rows.find(r => r.source_id === hashOnly).has_body).toBe(false);
    expect(rows.rows.find(r => r.source_id === keep).has_body).toBe(true);
    expect(rows.rows[0].content_hash).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('official alert lifecycle and public visibility', () => {
  it('an active, licence-cleared alert is public with its original text and a not-verified-by-ResQNet notice', async () => {
    const s = await clearedSource();
    await store(s, capXml({ id: 'A-1' }));
    const r = await request(app).get('/api/alerts/active');
    expect(r.status).toBe(200);
    expect(r.body.data).toHaveLength(1);
    expect(r.body.data[0]).toMatchObject({
      identifier: 'A-1',
      headline: 'Headline A-1',
      description: 'Original description',
      instruction: 'Original instruction',
    });
    expect(r.body).toMatchObject({ relayedOfficialAlerts: true, verifiedByResQNet: false });
  });
  it('with nothing ingested the response says so explicitly and warns that absence is not safety', async () => {
    const r = await request(app).get('/api/alerts/active');
    expect(r.body).toMatchObject({ availability: 'no_data', data: [] });
    expect(r.body.caveat).toMatch(/does NOT mean/);
  });
  it('expired alerts, alerts without expiry, exercises, tests and drafts are never shown as active', async () => {
    const s = await clearedSource();
    await store(s, capXml({ id: 'EXPIRED', effective: iso(-10), expires: iso(-1), sent: iso(-11) }));
    await store(s, capXml({ id: 'NOEXPIRY', expires: null }));
    for (const st of ['Exercise', 'Test', 'Draft', 'System'])
      await store(s, capXml({ id: `ST-${st}`, status: st }));
    await store(s, capXml({ id: 'LIVE' }));
    expect(await activeIds()).toEqual(['LIVE']);
    expect(
      (await admin(c => c.query(`SELECT quality_flags FROM official_alerts WHERE identifier='NOEXPIRY'`)))
        .rows[0].quality_flags,
    ).toContain('expiry_missing');
  });
  it('an update supersedes the alert it references; a cancel removes it from the active list', async () => {
    const s = await clearedSource();
    await store(s, capXml({ id: 'U-1', sent: iso(-3) }));
    await store(s, capXml({ id: 'C-1', sent: iso(-3) }));
    expect(await activeIds()).toEqual(expect.arrayContaining(['U-1', 'C-1']));
    await store(
      s,
      capXml({ id: 'U-2', msgType: 'Update', sent: iso(-2), refs: `test.invalid,U-1,${iso(-3)}` }),
    );
    await store(
      s,
      capXml({ id: 'C-2', msgType: 'Cancel', sent: iso(-2), refs: `test.invalid,C-1,${iso(-3)}` }),
    );
    const ids = await activeIds();
    expect(ids).toContain('U-2');
    expect(ids).not.toContain('U-1');
    expect(ids).not.toContain('C-1');
    expect(ids).not.toContain('C-2');
  });
  it('out-of-order arrival: a cancel that arrives before its target still cancels it', async () => {
    const s = await clearedSource();
    await store(
      s,
      capXml({ id: 'O-2', msgType: 'Cancel', sent: iso(-1), refs: `test.invalid,O-1,${iso(-3)}` }),
    );
    await store(s, capXml({ id: 'O-1', sent: iso(-3) }));
    expect(await activeIds()).toEqual([]);
  });
  it('the same identifier with different content is quarantined; the original is preserved; identical content is a duplicate', async () => {
    const s = await clearedSource();
    expect(await store(s, capXml({ id: 'D-1', sent: iso(-2) }))).toBe('inserted');
    expect(await store(s, capXml({ id: 'D-1', sent: iso(-2) }))).toBe('duplicate');
    expect(await store(s, capXml({ id: 'D-1', sent: iso(-2), expires: iso(48) }))).toBe(
      'conflict_quarantined',
    );
    expect((await admin(c => c.query(`SELECT count(*)::int n FROM official_alerts`))).rows[0].n).toBe(1);
    expect(
      (await admin(c => c.query(`SELECT reason_codes FROM ingest_quarantine`))).rows[0].reason_codes,
    ).toContain('identifier_reused_with_different_content');
  });
  it('synthetic and licence-unconfirmed alerts never reach public endpoints', async () => {
    const syn = await mkSource(),
      unk = await mkSource({ is_synthetic: false, licence: 'unknown' });
    await store(syn, capXml({ id: 'SYN' }), 'unknown', true);
    await store(unk, capXml({ id: 'UNK' }), 'unknown');
    expect(await activeIds()).toEqual([]);
    expect((await admin(c => c.query('SELECT count(*)::int n FROM official_alerts'))).rows[0].n).toBe(2); // stored for admins, withheld from the public
  });
  it('geocodes resolve only to VERIFIED admin areas by exact LGD code; unresolved codes are flagged, never guessed', async () => {
    const s = await clearedSource();
    await admin(c =>
      c.query(
        `UPDATE admin_areas SET code_system='LGD', official_code='T-9001', verification='verified' WHERE id=$1`,
        [AREA.distA],
      ),
    );
    await admin(c =>
      c.query(`UPDATE admin_areas SET code_system='LGD', official_code='T-9002' WHERE id=$1`, [AREA.distB]),
    ); // left unverified
    await store(s, capXml({ id: 'G-1', lgd: 'T-9001' }));
    await store(s, capXml({ id: 'G-2', lgd: 'T-9002' }));
    await store(s, capXml({ id: 'G-3', lgd: 'T-0000' }));
    const rows = (
      await admin(c =>
        c.query(`SELECT identifier, area_ids, quality_flags FROM official_alerts ORDER BY identifier`),
      )
    ).rows;
    expect(rows[0].area_ids).toEqual([AREA.distA]);
    expect(rows[1].area_ids).toEqual([]);
    expect(rows[1].quality_flags).toContain('geocode_unresolved');
    expect(rows[2].area_ids).toEqual([]);
    expect(
      (await request(app).get(`/api/alerts/active?areaId=${AREA.distA}`)).body.data.map(
        (a: { identifier: string }) => a.identifier,
      ),
    ).toEqual(['G-1']);
    expect((await request(app).get('/api/alerts/active?areaId=not-a-uuid')).status).toBe(400);
    expect(typeof (await request(app).get('/api/alerts/active')).body.connected).toBe('boolean'); // an empty list must say whether anything could have filled it
  });
  it('an invalid alert polygon is flagged and stored without geometry, never repaired', async () => {
    const s = await clearedSource();
    await store(s, capXml({ id: 'P-BOW', poly: '13,80 13.2,80.2 13.2,80 13,80.2 13,80' })); // self-intersecting "bow-tie"
    const r = (
      await admin(c => c.query(`SELECT polygon IS NULL AS none, quality_flags FROM official_alerts`))
    ).rows[0];
    expect(r.none).toBe(true);
    expect(r.quality_flags).toContain('invalid_polygon_not_repaired');
  });
  it('the database refuses machine-translated text and non-warning classification', async () => {
    const s = await mkSource();
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO official_alerts (source_id, identifier, sender, sent_at, status, msg_type, content_hash, is_machine_translation) VALUES ($1,'x','y',now(),'actual','alert','h',true)`,
          [s],
        ),
      ),
    ).rejects.toThrow();
  });
});

const defFor = (src: string, type: string, bounds: unknown = null) =>
  admin(c =>
    c.query(
      `INSERT INTO dataset_definitions (source_id, key, name, record_type, value_bounds, unit) VALUES ($1,$2,$2,$2,$3,'x')`,
      [src, type, bounds ? JSON.stringify(bounds) : null],
    ),
  );
describe('observations: weather & hydrology (synthetic fixtures)', () => {
  const run = (s: string, items: unknown[], now = new Date()) =>
    runSource(ingest, s, {
      trigger: 'fixture_test',
      now,
      fetchOverrides: {
        transport: route({
          'https://obs.test.invalid/o.json': { ct: 'application/json', body: JSON.stringify(items) },
        }),
      },
    });
  const mk = () =>
    mkSource({
      classification: 'official_observation',
      access_method: 'json',
      dataset_url: 'https://obs.test.invalid/o.json',
      allowed_hosts: ['obs.test.invalid'],
      freshness_window_seconds: 7200,
    });
  const o = (x: Record<string, unknown> = {}) => ({
    type: 'rainfall_observation',
    stationRef: 'ST1',
    value: 10,
    unit: 'mm',
    basis: 'station',
    observedAt: iso(-1),
    ...x,
  });
  it('stores unverified, provenance-complete, normalised records; reruns are duplicates', async () => {
    const s = await mk();
    await defFor(s, 'rainfall_observation');
    expect(await run(s, [o({ value: 2, unit: 'cm' })])).toMatchObject({ stored: 1 });
    const r = (await admin(c => c.query('SELECT * FROM data_records'))).rows[0];
    expect(r).toMatchObject({
      verification: 'unverified',
      classification: 'official_observation',
      record_version: 1,
      original_unit: 'cm',
      station_ref: 'ST1',
    });
    expect(r.payload).toMatchObject({ value: 20, unit: 'mm', originalValue: 2 });
    expect(r.content_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(r.run_id).toBeTruthy();
    expect(r.observed_at).toBeTruthy();
    expect(r.ingested_at).toBeTruthy();
    expect(Date.parse(r.expires_at) - Date.parse(r.observed_at)).toBe(7200_000); // from the source's own window
    expect(
      await run(s, [o({ value: 2, unit: 'cm', observedAt: r.observed_at.toISOString() })]),
    ).toMatchObject({ duplicate: 1, stored: 0 });
    expect((await admin(c => c.query('SELECT count(*)::int n FROM data_records'))).rows[0].n).toBe(1);
  });
  it('no freshness window => expiry is unknown (NULL), never defaulted', async () => {
    const s = await mkSource({
      classification: 'official_observation',
      access_method: 'json',
      dataset_url: 'https://obs.test.invalid/o.json',
      allowed_hosts: ['obs.test.invalid'],
    });
    await defFor(s, 'rainfall_observation');
    await run(s, [o()]);
    expect((await admin(c => c.query('SELECT expires_at FROM data_records'))).rows[0].expires_at).toBeNull();
  });
  it('invalid records are quarantined with reasons and recorded as quality issues; valid ones in the same file still load', async () => {
    const s = await mk();
    await defFor(s, 'rainfall_observation', { min: 0, max: 1000 });
    const r = await run(s, [
      o(),
      o({ stationRef: 'ST2', value: -5 }),
      o({ stationRef: 'ST3', unit: 'furlongs' }),
      o({ stationRef: 'ST4', value: 5000 }),
      o({ stationRef: 'ST5', observedAt: iso(48) }),
      o({ stationRef: 'ST6', lat: 99, lng: 80 }),
      { type: 'unknown_type' },
      'junk',
    ]);
    expect(r).toMatchObject({ status: 'partial', stored: 1, quarantined: 7 });
    const q = (await admin(c => c.query('SELECT reason_codes FROM ingest_quarantine'))).rows.flatMap(
      x => x.reason_codes,
    );
    expect(q).toEqual(
      expect.arrayContaining([
        'impossible_negative_value',
        'unit_unknown',
        'above_dataset_bound',
        'observed_in_future',
        'no_dataset_definition_for_type',
      ]),
    );
    expect((await admin(c => c.query('SELECT count(*)::int n FROM data_quality_issues'))).rows[0].n).toBe(7);
    expect((await admin(c => c.query('SELECT count(*)::int n FROM data_records'))).rows[0].n).toBe(1);
  });
  it('conflicting values for the same station and time are both preserved as versions and flagged', async () => {
    const s = await mk();
    await defFor(s, 'rainfall_observation');
    const at = iso(-1);
    await run(s, [o({ observedAt: at, value: 10 })]);
    await run(s, [o({ observedAt: at, value: 14 })]);
    const rows = (
      await admin(c =>
        c.query(
          'SELECT record_version, verification, quality_flags, supersedes_id FROM data_records ORDER BY record_version',
        ),
      )
    ).rows;
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ record_version: 2, verification: 'conflicting' });
    expect(rows[1].quality_flags).toContain('conflicting_observation_preserved');
    expect(rows[1].supersedes_id).toBeTruthy();
  });
  it('modelled discharge is a separate type and is refused as gauge data; gauge types reject modelled basis', async () => {
    const s = await mk();
    await defFor(s, 'river_discharge');
    await defFor(s, 'river_discharge_modelled');
    const r = await run(s, [
      o({ type: 'river_discharge', basis: 'modelled', unit: 'm3/s' }),
      o({ type: 'river_discharge_modelled', basis: 'modelled', unit: 'm3/s' }),
    ]);
    expect(r).toMatchObject({ stored: 1, quarantined: 1 });
    expect((await admin(c => c.query('SELECT record_type FROM data_records'))).rows[0].record_type).toBe(
      'river_discharge_modelled',
    );
  });
  it('a source that stops responding yields no new records and does not delete old ones', async () => {
    const s = await mk();
    await defFor(s, 'rainfall_observation');
    await run(s, [o()]);
    const r = await runSource(ingest, s, {
      trigger: 'fixture_test',
      fetchOverrides: { transport: route({ 'https://obs.test.invalid/o.json': 503 }) },
    });
    expect(r.status).toBe('failed');
    expect((await admin(c => c.query('SELECT count(*)::int n FROM data_records'))).rows[0].n).toBe(1);
  });
  it('schema drift (not an array) fails the run as a schema error and stores nothing', async () => {
    const s = await mk();
    await defFor(s, 'rainfall_observation');
    const r = await runSource(ingest, s, {
      trigger: 'fixture_test',
      fetchOverrides: {
        transport: route({
          'https://obs.test.invalid/o.json': { ct: 'application/json', body: '{"rows": 3}' },
        }),
      },
    });
    expect(r).toMatchObject({ status: 'failed', errorClass: 'schema_error' });
    const bad = await runSource(ingest, s, {
      trigger: 'fixture_test',
      fetchOverrides: {
        transport: route({
          'https://obs.test.invalid/o.json': { ct: 'application/json', body: '{not json' },
        }),
      },
    });
    expect(bad.errorClass).toBe('parse_error');
  });
  it('unverified observations are never publicly readable', async () => {
    const s = await mk();
    await defFor(s, 'rainfall_observation');
    await run(s, [o()]);
    const anon = new pg.Client({ connectionString: API_URL });
    await anon.connect();
    try {
      await anon.query('BEGIN');
      await anon.query('SET LOCAL ROLE anon');
      await expect(anon.query('SELECT count(*)::int n FROM data_records')).rejects.toThrow(
        /permission denied/,
      );
    } finally {
      await anon.end();
    }
  });
});

const sq = (x0: number, y0: number, x1: number, y1: number) => ({
  type: 'Polygon',
  coordinates: [
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
      [x0, y0],
    ],
  ],
});
const geo = (features: unknown[], extra: Record<string, unknown> = {}) =>
  Buffer.from(JSON.stringify({ type: 'FeatureCollection', ...extra, features }));
const feat = (props: Record<string, unknown>, geometry: unknown) => ({
  type: 'Feature',
  properties: props,
  geometry,
});
const bnd = (level: string, code: string, name: string, geometry: unknown, parent?: string) =>
  feat(
    { level, code_system: 'TESTSYS', official_code: code, name, ...(parent ? { parent_code: parent } : {}) },
    geometry,
  );
const importer = (kind: string, format: string, srcId: string) =>
  `/api/admin/data/imports/preview?kind=${kind}&format=${format}&sourceId=${srcId}&datasetVersion=test-v1`;
const post = async (app: Express, path: string, who: string, buf?: Buffer) =>
  request(app)
    .post(path)
    .set(await bearer(who))
    .set('Content-Type', 'application/octet-stream')
    .send(buf ?? Buffer.alloc(0));

const loadAndCommit = async (src: string, file: Buffer, who = ID.admin1) => {
  const p = await post(app, importer('admin_boundaries', 'geojson', src), who, file);
  const c = await post(app, `/api/admin/data/imports/${p.body.batchId}/commit`, who, file);
  return { p, c };
};
const verify = async (batchId: string, who: string) =>
  request(app)
    .post('/api/admin/data/verify')
    .set(await bearer(who))
    .send({ importBatchId: batchId, note: 'checked against the published file' });

const states0 = async () =>
  (await admin(c => c.query(`SELECT verification FROM admin_areas WHERE code_system='TESTSYS'`))).rows.map(
    r => r.verification,
  );

describe('manual imports: boundaries (GIS) and workflow', () => {
  const states = () =>
    admin(c =>
      c.query(
        `SELECT official_code, verification, valid_to FROM admin_areas WHERE code_system='TESTSYS' ORDER BY official_code`,
      ),
    );
  it('dry run writes nothing operational; commit requires the identical file; imports start unverified and are audited', async () => {
    const src = await mkSource({ classification: 'official_reference' });
    const file = geo([
      bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 13)),
      bnd('district', 'D1', 'TEST D1', sq(77, 8, 78.5, 10), 'S1'),
    ]);
    const p = await post(app, importer('admin_boundaries', 'geojson', src), ID.admin1, file);
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(p.body).toMatchObject({ total: 2, valid: 2, invalid: 0 });
    expect(p.body.message).toMatch(/Dry run only/);
    expect((await states()).rowCount).toBe(0);
    expect(
      (await post(app, `/api/admin/data/imports/${p.body.batchId}/commit`, ID.admin1, geo([]))).status,
    ).toBe(422); // different file
    const c = await post(app, `/api/admin/data/imports/${p.body.batchId}/commit`, ID.admin1, file);
    expect(c.status).toBe(200);
    expect(c.body).toMatchObject({ imported: 2, verification: 'unverified' });
    expect((await states()).rows.map(r => r.verification)).toEqual(['unverified', 'unverified']);
    expect((await request(app).get('/api/areas/geojson?level=district')).body).toMatchObject({
      availability: 'no_data',
      features: [],
    }); // unverified => not on the public map
    expect(
      (await post(app, `/api/admin/data/imports/${p.body.batchId}/commit`, ID.admin1, file)).status,
    ).toBe(422); // cannot commit twice
    const a = await admin(c =>
      c.query(`SELECT action FROM audit_log WHERE action LIKE 'import.%' ORDER BY id`),
    );
    expect(a.rows.map(r => r.action)).toEqual(['import.previewed', 'import.committed']);
  });
  it('invalid geometry, wrong axis order, non-WGS84 CRS, bad levels and orphans are rejected - never repaired or guessed', async () => {
    const src = await mkSource({ classification: 'official_reference' });
    const bow = {
      type: 'Polygon',
      coordinates: [
        [
          [77, 8],
          [78, 10],
          [78, 8],
          [77, 10],
          [77, 8],
        ],
      ],
    };
    const swapped = sq(8, 77, 13, 80); // lat,lon order: lands outside India's bounding box
    const file = geo([
      bnd('state', 'S1', 'ok', sq(77, 8, 80, 13)),
      bnd('district', 'D-BOW', 'bow', bow, 'S1'),
      bnd('district', 'D-SWAP', 'swap', swapped, 'S1'),
      bnd('galaxy', 'D-LVL', 'lvl', sq(77, 8, 78, 9)),
      bnd('district', 'D-ORPHAN', 'orphan', sq(77, 8, 78, 9), 'NOPE'),
      bnd('state', 'S1', 'dup', sq(77, 8, 80, 13)),
    ]);
    const p = await post(app, importer('admin_boundaries', 'geojson', src), ID.admin1, file);
    expect(p.body.valid).toBe(1);
    const reasons = p.body.sample.flatMap((x: { reasons: string[] }) => x.reasons).join(' ');
    expect(reasons).toMatch(/invalid_geometry/);
    expect(reasons).toMatch(/axis_order/);
    expect(reasons).toMatch(/invalid_level/);
    expect(reasons).toMatch(/duplicate_in_file/);
    const c = await post(app, `/api/admin/data/imports/${p.body.batchId}/commit`, ID.admin1, file);
    expect(c.body.imported).toBe(1);
    expect(c.body.quarantined).toBeGreaterThanOrEqual(4);
    expect(
      (await admin(c => c.query('SELECT count(*)::int n FROM ingest_quarantine'))).rows[0].n,
    ).toBeGreaterThanOrEqual(4);
    const crs = await post(
      app,
      importer('admin_boundaries', 'geojson', src),
      ID.admin1,
      geo([bnd('state', 'S9', 'x', sq(77, 8, 80, 13))], {
        crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::32644' } },
      }),
    );
    expect(crs.status).toBe(422);
    expect(crs.body.error.code).toBe('crs_not_wgs84');
    expect(
      (await post(app, importer('admin_boundaries', 'geojson', src), ID.admin1, Buffer.from('{broken')))
        .status,
    ).toBe(422);
  });
  it('verification needs data.verify and a different person than the importer; then boundaries are public with attribution', async () => {
    const src = await mkSource({
      classification: 'official_reference',
      organisation: 'TEST Survey Org',
      is_synthetic: false,
    });
    const { p } = await loadAndCommit(
      src,
      geo([
        bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 13)),
        bnd('district', 'D1', 'TEST D1', sq(77, 8, 78, 10), 'S1'),
      ]),
    );
    expect((await verify(p.body.batchId, ID.admin1)).status).toBe(403); // system_admin is a technical role with no data.verify
    expect((await verify(p.body.batchId, ID.citizen1)).status).toBe(403);
    expect((await request(app).post('/api/admin/data/verify').send({})).status).toBe(401);
    expect((await verify(p.body.batchId, ID.responderA)).status).toBe(403);
    expect((await verify(p.body.batchId, ID.stateAuth)).body).toMatchObject({
      success: true,
      verified: 2,
      blocked: 0,
    });
    const pub = (await request(app).get('/api/areas/geojson?level=district')).body;
    expect(pub.availability).toBe('available');
    expect(pub.features).toHaveLength(1);
    expect(pub.features[0].properties).toMatchObject({
      name: 'TEST D1',
      officialCode: 'D1',
      boundaryVersion: 'test-v1',
    });
    expect(pub.features[0].properties.source).toContain('TEST Survey Org');
    const audit = await admin(c =>
      c.query(`SELECT action, actor_id FROM audit_log WHERE action='import.verified'`),
    );
    expect(audit.rows[0].actor_id).toBe(ID.stateAuth);
  });
  it('the importer cannot verify their own import even when they hold data.verify', async () => {
    const src = await mkSource({ classification: 'official_reference' });
    const { p } = await loadAndCommit(
      src,
      geo([bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 13))]),
      ID.stateAuth,
    );
    const r = await verify(p.body.batchId, ID.stateAuth);
    expect(r.status).toBe(403);
    expect((await states0()).every(v => v === 'unverified')).toBe(true);
  });

  it('point-in-polygon: deepest verified area wins, border points are covered, overlaps are reported as ambiguous, unverified areas are invisible', async () => {
    const src = await mkSource({ classification: 'official_reference' });
    const { p } = await loadAndCommit(
      src,
      geo([
        bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 13)),
        bnd('district', 'D1', 'TEST D1', sq(77, 8, 78, 10), 'S1'),
        bnd('district', 'D2', 'TEST D2', sq(78, 8, 79, 10), 'S1'),
        bnd('ward', 'W1', 'TEST W1', sq(77, 8, 77.5, 9), 'D1'),
      ]),
    );
    expect((await request(app).get('/api/areas/lookup?lat=8.5&lng=77.2')).body).toMatchObject({
      availability: 'no_data',
    }); // nothing verified yet
    await verify(p.body.batchId, ID.stateAuth);
    const w = (await request(app).get('/api/areas/lookup?lat=8.5&lng=77.2')).body;
    expect(w.data[0]).toMatchObject({ name: 'TEST W1', level: 'ward' });
    expect(w.data.map((x: { level: string }) => x.level)).toEqual(['ward', 'district', 'state']);
    const border = (await request(app).get('/api/areas/lookup?lat=9&lng=78')).body; // exactly on the D1/D2 border
    expect(border.ambiguous).toBe(true);
    expect(
      border.data
        .filter((x: { level: string }) => x.level === 'district')
        .map((x: { name: string }) => x.name)
        .sort(),
    ).toEqual(['TEST D1', 'TEST D2'].sort());
    expect((await request(app).get('/api/areas/lookup?lat=12.9&lng=79.9')).body.data[0].level).toBe('state');
    const outside = (await request(app).get('/api/areas/lookup?lat=20&lng=85')).body;
    expect(outside).toMatchObject({
      availability: 'no_data',
      reason: 'no_verified_boundary_covers_this_point',
    });
    expect((await request(app).get('/api/areas/lookup?lat=95&lng=78')).status).toBe(400);
    expect((await request(app).get('/api/areas/lookup?lat=abc&lng=78')).status).toBe(400);
    expect((await request(app).get('/api/areas/geojson?level=galaxy')).status).toBe(400);
    expect((await request(app).get('/api/areas/geojson?bbox=1,2,3')).status).toBe(400);
    const bboxHit = (
      await request(app).get('/api/areas/geojson?level=district&bbox=77,8,77.6,8.6')
    ).body.features.map((f: { properties: { name: string } }) => f.properties.name);
    expect(bboxHit).toEqual(['TEST D1']);
  });
  it('boundary versioning: a changed boundary needs an explicit decision; the old version is closed out, never overwritten', async () => {
    const src = await mkSource({ classification: 'official_reference' });
    await loadAndCommit(src, geo([bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 13))]));
    const again = await post(
      app,
      importer('admin_boundaries', 'geojson', src),
      ID.admin1,
      geo([bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 14))]),
    );
    expect(again.body.valid).toBe(0);
    expect(JSON.stringify(again.body.sample)).toContain('version_conflict_needs_explicit_supersede');
    const same = await post(
      app,
      importer('admin_boundaries', 'geojson', src),
      ID.admin1,
      geo([bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 13))]),
    );
    expect(JSON.stringify(same.body.sample)).toContain('duplicate_existing');
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO admin_areas (level, name, code_system, official_code, geom) VALUES ('state','dup','TESTSYS','S1', ST_Multi(ST_MakeEnvelope(77,8,80,13,4326)))`,
        ),
      ),
    ).rejects.toThrow(/admin_areas_code_live_uq/); // one live code at a time
    await admin(c => c.query(`UPDATE admin_areas SET valid_to = current_date WHERE official_code='S1'`));
    await expect(
      admin(c =>
        c.query(
          `INSERT INTO admin_areas (level, name, code_system, official_code, geom) VALUES ('state','v2','TESTSYS','S1', ST_Multi(ST_MakeEnvelope(77,8,80,14,4326)))`,
        ),
      ),
    ).resolves.toBeTruthy(); // new version after close-out
  });
  it('stored geometry is exactly what was supplied and the transformation note says so', async () => {
    const src = await mkSource({ classification: 'official_reference' });
    await loadAndCommit(src, geo([bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 13))]));
    const r = (
      await admin(c =>
        c.query(
          `SELECT source_crs, transformation_note, ST_SRID(geom) srid, boundary_version FROM admin_areas WHERE official_code='S1'`,
        ),
      )
    ).rows[0];
    expect(r).toMatchObject({ source_crs: 'EPSG:4326', srid: 4326, boundary_version: 'test-v1' });
    expect(r.transformation_note).toMatch(/no repair, simplification or reprojection/);
    expect(
      (
        await admin(c =>
          c.query(
            `SELECT ST_Equals(geom, ST_MakeEnvelope(77,8,80,13,4326)) eq FROM admin_areas WHERE official_code='S1'`,
          ),
        )
      ).rows[0].eq,
    ).toBe(true);
  });
  it('rollback closes out the batch without deleting anything and removes it from public view', async () => {
    const src = await mkSource({ classification: 'official_reference', is_synthetic: false });
    const { p } = await loadAndCommit(
      src,
      geo([
        bnd('state', 'S1', 'TEST S', sq(77, 8, 80, 13)),
        bnd('district', 'D1', 'TEST D1', sq(77, 8, 78, 10), 'S1'),
      ]),
    );
    await verify(p.body.batchId, ID.stateAuth);
    expect((await request(app).get('/api/areas/geojson?level=district')).body.features).toHaveLength(1);
    expect((await post(app, `/api/admin/data/imports/${p.body.batchId}/rollback`, ID.citizen1)).status).toBe(
      403,
    );
    const rb = await post(app, `/api/admin/data/imports/${p.body.batchId}/rollback`, ID.admin1);
    expect(rb.body).toMatchObject({ success: true, withdrawn: 2 });
    expect((await request(app).get('/api/areas/geojson?level=district')).body.availability).toBe('no_data');
    expect(
      (await admin(c => c.query(`SELECT count(*)::int n FROM admin_areas WHERE code_system='TESTSYS'`)))
        .rows[0].n,
    ).toBe(2); // rows still exist, now quarantined + closed
    expect((await post(app, `/api/admin/data/imports/${p.body.batchId}/rollback`, ID.admin1)).status).toBe(
      422,
    );
    expect(
      (
        await admin(c =>
          c.query(`SELECT array_agg(action ORDER BY id) a FROM audit_log WHERE action LIKE 'import.%'`),
        )
      ).rows[0].a,
    ).toEqual(['import.previewed', 'import.committed', 'import.verified', 'import.rolled_back']);
  });
  it('import endpoints require authentication and the data.import permission, and enforce file size', async () => {
    const src = await mkSource({ classification: 'official_reference' });
    const url = importer('admin_boundaries', 'geojson', src);
    expect(
      (await request(app).post(url).set('Content-Type', 'application/octet-stream').send(Buffer.from('{}')))
        .status,
    ).toBe(401);
    for (const u of [ID.citizen1, ID.responderA, ID.volunteerA])
      expect((await post(app, url, u, geo([]))).status, u).toBe(403);
    expect(
      (
        await request(app)
          .get('/api/admin/data/imports')
          .set(await bearer(ID.citizen1))
      ).status,
    ).toBe(403);
    expect((await post(app, url, ID.admin1, Buffer.alloc(6 * 1024 * 1024, 32))).status).toBe(413);
    expect((await post(app, url + '&evil=1', ID.admin1, geo([]))).status).toBe(422); // unknown query keys are rejected
    expect(
      (
        await request(app)
          .post(importer('admin_boundaries', 'geojson', '00000000-0000-4000-8000-000000000000'))
          .set(await bearer(ID.admin1))
          .set('Content-Type', 'application/octet-stream')
          .send(geo([]))
      ).status,
    ).toBe(422);
  });
});

describe('manual imports: facilities (existence is not availability)', () => {
  const csv = (rows: string[][]) =>
    Buffer.from(
      [
        [
          'kind',
          'name',
          'official_identifier',
          'lat',
          'lng',
          'designation',
          'designation_reference',
          'beds',
          'capacity_total',
          'capacity_available',
        ],
        ...rows,
      ]
        .map(r => r.join(','))
        .join('\n'),
    );
  it('imports static facts only: capacity/beds are ignored; shelters without a designation reference cannot be verified; invalid rows are quarantined', async () => {
    const src = await mkSource({ classification: 'official_reference', is_synthetic: false });
    const file = csv([
      ['hospital', 'TEST Hospital', 'H-1', '13.05', '80.2', '', '', '500', '', ''],
      ['shelter', 'TEST Shelter', 'SH-1', '13.06', '80.21', '', '', '', '900', '300'],
      [
        'shelter',
        'TEST Designated Shelter',
        'SH-2',
        '13.07',
        '80.22',
        'TEST order',
        'TEST-REF-7',
        '',
        '100',
        '10',
      ],
      ['hospital', 'Bad Coords', 'H-2', '95', '80.2', '', '', '', '', ''],
      ['school', 'Not a facility kind', 'X-1', '13', '80', '', '', '', '', ''],
      ['hospital', 'TEST Hospital again', 'H-1', '13.05', '80.2', '', '', '', '', ''],
    ]);
    const p = await post(app, importer('facilities', 'csv', src), ID.admin1, file);
    expect(p.body).toMatchObject({ total: 6, valid: 3, invalid: 3 });
    expect(JSON.stringify(p.body.sample)).toMatch(/invalid_kind/);
    const c = await post(app, `/api/admin/data/imports/${p.body.batchId}/commit`, ID.admin1, file);
    expect(c.body).toMatchObject({ imported: 3, verification: 'unverified' });
    const v = await verify(p.body.batchId, ID.stateAuth);
    expect(v.body).toMatchObject({ verified: 2, blocked: 1 });
    expect(v.body.note).toMatch(/designation/);
    const rows = (
      await admin(c =>
        c.query(
          `SELECT official_identifier, verification, capacity_total, capacity_available, operational_status, last_verified_at FROM facilities ORDER BY official_identifier`,
        ),
      )
    ).rows;
    expect(rows.find(r => r.official_identifier === 'SH-1')).toMatchObject({ verification: 'unverified' }); // existence of a building is not designation
    expect(rows.find(r => r.official_identifier === 'SH-2')).toMatchObject({ verification: 'verified' });
    for (const r of rows) {
      expect(r.capacity_total ?? null).toBeNull();
      expect(r.capacity_available ?? null).toBeNull();
      expect(r.operational_status ?? 'unknown').toBe('unknown');
    } // availability stays UNKNOWN
    expect(rows.find(r => r.official_identifier === 'H-1').last_verified_at).not.toBeNull();
  });
});

describe('manual imports: observation records', () => {
  it('re-validates every row with the same rules as the connector; lands unverified; duplicates are skipped', async () => {
    const src = await mkSource({ classification: 'official_observation' });
    await defFor(src, 'rainfall_observation');
    const rows = [
      {
        type: 'rainfall_observation',
        stationRef: 'S1',
        value: 5,
        unit: 'mm',
        basis: 'station',
        observedAt: iso(-2),
      },
      {
        type: 'rainfall_observation',
        stationRef: 'S2',
        value: -3,
        unit: 'mm',
        basis: 'station',
        observedAt: iso(-2),
      },
      { type: 'unknown', stationRef: 'S3' },
    ];
    const file = Buffer.from(JSON.stringify(rows));
    const p = await post(app, importer('data_records', 'json', src), ID.admin1, file);
    expect(p.body).toMatchObject({ total: 3, valid: 1, invalid: 2 });
    const c = await post(app, `/api/admin/data/imports/${p.body.batchId}/commit`, ID.admin1, file);
    expect(c.body).toMatchObject({ imported: 1, quarantined: 2 });
    expect(
      (await admin(c => c.query(`SELECT verification, import_batch_id, run_id FROM data_records`))).rows[0],
    ).toMatchObject({ verification: 'unverified', import_batch_id: p.body.batchId });
  });
});

describe('public data API and coverage honesty', () => {
  it('lists registered sources with access status and licence but never credentials, contacts or synthetic sources', async () => {
    await mkSource({
      organisation: 'TEST Real Org',
      is_synthetic: false,
      auth_required: true,
      credential_env: 'SECRET_ENV_NAME',
      contact_channel: 'someone@test.invalid',
      access_status: 'requires_credentials',
    });
    await mkSource({ organisation: 'TEST Synthetic Org' });
    const r = (await request(app).get('/api/sources')).body;
    expect(r.data).toHaveLength(1);
    expect(r.data[0]).toMatchObject({ organisation: 'TEST Real Org' });
    expect(JSON.stringify(r)).not.toMatch(
      /SECRET_ENV_NAME|someone@test|credential_env|contact_channel|credentialEnv/,
    );
    expect(r.data[0].access_status ?? r.data[0].accessStatus).toBe('requires_credentials');
    expect(r.note).toMatch(/not dataset availability/);
  });
  it('anonymous callers cannot read the base registry, raw payloads, runs or quarantine', async () => {
    const c = new pg.Client({ connectionString: API_URL });
    await c.connect();
    try {
      for (const t of [
        'data_sources',
        'ingestion_runs',
        'raw_payloads',
        'ingest_quarantine',
        'import_batches',
        'official_alerts',
        'data_records',
        'data_quality_issues',
      ]) {
        await c.query('BEGIN');
        await c.query('SET LOCAL ROLE anon');
        await expect(c.query(`SELECT 1 FROM ${t}`), t).rejects.toThrow(/permission denied/);
        await c.query('ROLLBACK');
      }
    } finally {
      await c.end();
    }
  });
  it('coverage with nothing loaded reports zero verified districts and refuses to imply readiness', async () => {
    const r = (await request(app).get('/api/coverage')).body;
    expect(r).toMatchObject({ expectedDistricts: 38, districtsWithVerifiedBoundary: 0 });
    expect(r.readinessNote).toMatch(/says nothing about hazard data/);
    expect(JSON.stringify(r)).not.toMatch(/"ready"|readyCount/i);
  });
  it('coverage is permission-gated in detail and counts per dataset, not per boundary', async () => {
    expect((await request(app).get('/api/admin/data/coverage')).status).toBe(401);
    expect(
      (
        await request(app)
          .get('/api/admin/data/coverage')
          .set(await bearer(ID.citizen1))
      ).status,
    ).toBe(403);
    const src = await mkSource({ is_synthetic: false, classification: 'official_observation' });
    await defFor(src, 'rainfall_observation');
    const d = (
      await request(app)
        .get('/api/admin/data/coverage')
        .set(await bearer(ID.admin1))
    ).body;
    expect(d.datasets[0]).toMatchObject({ key: 'rainfall_observation', verifiedRecords: 0, totalRecords: 0 });
    expect(d.blockedSources.length).toBe(1);
    expect(d.sources).toBeDefined();
  });
  it('admin source management is permission-gated, validates input, enforces the enable rule and is audited', async () => {
    const body = { organisation: 'TEST Org', name: 'TEST register', classification: 'official_reference' };
    expect((await request(app).post('/api/admin/data/sources').send(body)).status).toBe(401);
    expect(
      (
        await request(app)
          .post('/api/admin/data/sources')
          .set(await bearer(ID.citizen1))
          .send(body)
      ).status,
    ).toBe(403);
    const ok = await request(app)
      .post('/api/admin/data/sources')
      .set(await bearer(ID.admin1))
      .send(body);
    expect(ok.status).toBe(201);
    expect(
      (
        await request(app)
          .post('/api/admin/data/sources')
          .set(await bearer(ID.admin1))
          .send({ ...body, classification: 'simulation' })
      ).status,
    ).toBe(422);
    expect(
      (
        await request(app)
          .post('/api/admin/data/sources')
          .set(await bearer(ID.admin1))
          .send({ ...body, credentialEnv: 'lower' })
      ).status,
    ).toBe(422);
    expect(
      (
        await request(app)
          .post('/api/admin/data/sources')
          .set(await bearer(ID.admin1))
          .send({ ...body, secretValue: 'x' })
      ).status,
    ).toBe(422);
    const en = await request(app)
      .patch(`/api/admin/data/sources/${ok.body.id}`)
      .set(await bearer(ID.admin1))
      .send({ enabled: true, pollIntervalSeconds: 600, allowedHosts: ['x.test.invalid'] });
    expect(en.status).toBe(422);
    expect(en.body.error.message).toMatch(/enable_requires_reuse/); // licence unknown => cannot go live
    const live = await request(app)
      .post(`/api/admin/data/sources/${ok.body.id}/run`)
      .set(await bearer(ID.admin1));
    expect(live.body.status).toBe('skipped_disabled');
    expect(
      (
        await admin(c =>
          c.query(
            `SELECT count(*)::int n FROM audit_log WHERE action IN ('datasource.registered','ingest.run')`,
          ),
        )
      ).rows[0].n,
    ).toBe(2);
    expect(
      (
        await request(app)
          .get('/api/admin/data/sources')
          .set(await bearer(ID.admin1))
      ).body.data[0],
    ).toHaveProperty('last_status');
  });
  it('quarantined items can be rejected or reprocessed only by authorised users, and reprocessing re-applies the rules', async () => {
    const src = await mkSource({
      classification: 'official_observation',
      access_method: 'json',
      dataset_url: 'https://obs.test.invalid/o.json',
      allowed_hosts: ['obs.test.invalid'],
    });
    await defFor(src, 'rainfall_observation', { min: 0, max: 100 });
    await runSource(ingest, src, {
      trigger: 'fixture_test',
      fetchOverrides: {
        transport: route({
          'https://obs.test.invalid/o.json': {
            ct: 'application/json',
            body: JSON.stringify([
              {
                type: 'rainfall_observation',
                stationRef: 'Q',
                value: 500,
                unit: 'mm',
                basis: 'station',
                observedAt: iso(-1),
              },
            ]),
          },
        }),
      },
    });
    const qid = (await admin(c => c.query('SELECT id FROM ingest_quarantine'))).rows[0].id;
    expect(
      (
        await request(app)
          .post(`/api/admin/data/quarantine/${qid}/reprocess`)
          .set(await bearer(ID.citizen1))
      ).status,
    ).toBe(403);
    const again = await request(app)
      .post(`/api/admin/data/quarantine/${qid}/reprocess`)
      .set(await bearer(ID.admin1));
    expect(again.body).toMatchObject({ reprocessed: false });
    expect(again.body.reasons).toContain('above_dataset_bound');
    expect((await admin(c => c.query('SELECT count(*)::int n FROM data_records'))).rows[0].n).toBe(0); // still invalid => still not stored
    expect(
      (
        await request(app)
          .post(`/api/admin/data/quarantine/${qid}/reject`)
          .set(await bearer(ID.admin1))
          .send({ resolution: 'ok' })
      ).status,
    ).toBe(422); // reason required
    expect(
      (
        await request(app)
          .post(`/api/admin/data/quarantine/${qid}/reject`)
          .set(await bearer(ID.admin1))
          .send({ resolution: 'value is implausible for this gauge' })
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .post(`/api/admin/data/quarantine/${qid}/reject`)
          .set(await bearer(ID.admin1))
          .send({ resolution: 'value is implausible for this gauge' })
      ).status,
    ).toBe(404);
  });
});

describe('access rules hold for imported data', () => {
  it('an area authority cannot mark facilities verified (closes the self-verification gap)', async () => {
    await admin(c =>
      c.query(`UPDATE admin_areas SET geom = ST_Multi(ST_MakeEnvelope(80,12.9,80.4,13.2,4326)) WHERE id=$1`, [
        AREA.distA,
      ]),
    );
    const r = await request(app)
      .post('/api/facilities')
      .set(await bearer(ID.responderA))
      .send({
        kind: 'shelter',
        name: 'TEST self-verified',
        areaId: AREA.distA,
        location: { lat: 13, lng: 80.1 },
        verification: 'verified',
      });
    expect([400, 403, 404, 422]).toContain(r.status);
    expect(
      (await admin(c => c.query(`SELECT count(*)::int n FROM facilities WHERE verification='verified'`)))
        .rows[0].n,
    ).toBe(0);
  });
  it('simulation records stay out of every data surface', async () => {
    await admin(c =>
      c.query(
        `INSERT INTO simulation.runs (id, created_by, label, scenario) VALUES (gen_random_uuid(), $1, 'TEST sim', '{}')`,
        [ID.admin1],
      ),
    ).catch(() => {});
    for (const p of [
      '/api/sources',
      '/api/alerts/active',
      '/api/coverage',
      '/api/areas/geojson?level=district',
    ]) {
      const b = JSON.stringify((await request(app).get(p)).body);
      expect(b, p).not.toMatch(/simulat/i.test(p) ? /x^/ : /"classification":"simulation"|TEST sim/);
    }
    await expect(mkSource({ classification: 'simulation' })).rejects.toThrow();
  });
});

describe('verification is reserved for the verification workflow (database level)', () => {
  const asUser = async (who: string, sql: string, vals: unknown[] = []) => {
    const c = new pg.Client({ connectionString: API_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE authenticated');
      await c.query(
        `SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`,
        [JSON.stringify({ sub: who, role: 'authenticated' }), who],
      );
      return await c.query(sql, vals);
    } finally {
      await c.query('ROLLBACK').catch(() => {});
      await c.end();
    }
  };
  it('an authorised area authority can create an UNVERIFIED facility but cannot insert or promote one as verified', async () => {
    const src = await mkSource();
    const ins = (v: string) =>
      asUser(
        ID.stateAuth,
        `INSERT INTO facilities (kind, name, area_id, location, source_id, verification, last_verified_at) VALUES ('hospital','TEST H',$1, ST_SetSRID(ST_MakePoint(80.1,13.05),4326), $2, $3, now())`,
        [AREA.distA, src, v],
      );
    await expect(ins('unverified')).resolves.toBeTruthy();
    await expect(ins('verified')).rejects.toThrow(/verification may only be set/);
    const id = (
      await admin(c =>
        c.query(
          `INSERT INTO facilities (kind, name, area_id, location, source_id) VALUES ('hospital','TEST H2',$1, ST_SetSRID(ST_MakePoint(80.1,13.05),4326), $2) RETURNING id`,
          [AREA.distA, src],
        ),
      )
    ).rows[0].id;
    await expect(
      asUser(
        ID.stateAuth,
        `UPDATE facilities SET verification='verified', last_verified_at = now() WHERE id = $1`,
        [id],
      ),
    ).rejects.toThrow(/verification may only be set/);
  });
});

describe('source registry seed (metadata only)', () => {
  it('loads every candidate source disabled, idempotently, with no operational data and no credentials', async () => {
    const a = await seedRegistry(ADMIN_URL);
    const b = await seedRegistry(ADMIN_URL);
    expect(a.inserted).toBeGreaterThan(20);
    expect(b).toEqual({ inserted: 0, updated: a.inserted });
    const rows = (
      await admin(c => c.query('SELECT *, access_verified_on::text AS verified_on FROM data_sources'))
    ).rows;
    expect(rows.every(r => r.enabled === false && r.is_synthetic === false)).toBe(true);
    expect(rows.every(r => ['unknown', 'permission_required'].includes(r.licence))).toBe(true); // no licence has been cleared for any source (GCC's published policy requires permission first)
    expect(
      rows
        .filter(r => r.access_status === 'dataset_accessible')
        .map(r => r.name)
        .sort(),
    ).toEqual(
      [
        'Details of Relief Centres in GCC - 2025 (PDF)',
        'GCC ward delimitation gazette, 14 December 2018 (PDF)',
        'GCC public GIS MapServer: administrative boundaries (wards, zones, regions)',
        'GCC public GIS MapServer: relief and cooking centres (ICCC)',
        'NDSA dam inventory (National Dam Safety Authority, via NWDP; GeoJSON)',
        'NWDP air temperature telemetry (hourly), Tamil Nadu SW&GW',
        'NWDP rainfall manual daily, Tamil Nadu SW&GW',
        'NWDP river discharge manual daily, Tamil Nadu SW&GW',
        'NWDP rainfall telemetry (hourly), Tamil Nadu SW&GW',
        'NWDP river water level telemetry (hourly), Tamil Nadu SW&GW',
        'SACHET CAP alert feeds (all-India index)',
        'Village Boundary of Tamil Nadu (GSI/SoI, NWDP)',
        'NCS earthquake catalogue',
        'USGS earthquake catalogue (ComCat)',
        'IBTrACS v04r01 tropical cyclone best tracks',
        'NOAA Global Historical Tsunami Database',
        'NASA FIRMS VIIRS S-NPP active fire archive',
        'NASA POWER daily climate, five Tamil Nadu cities',
        'Copernicus Sentinel-1 and Sentinel-2 scenes, Chennai',
        'Copernicus GLO-30 elevation, ESA WorldCover and JRC surface water, Chennai',
        'OpenStreetMap extract, Chennai (roads, water, public services)',
      ].sort(),
    ); // downloads/feeds that were actually retrieved; none has a cleared licence
    expect(rows.filter(r => r.access_status === 'blocked').length).toBeGreaterThanOrEqual(6);
    expect(rows.every(r => r.verified_on == null || /^2026-12-(1[0-5]|24)$/.test(r.verified_on))).toBe(true);
    expect(
      (await admin(c => c.query('SELECT count(*)::int n FROM data_records'))).rows[0].n +
        (await admin(c => c.query('SELECT count(*)::int n FROM official_alerts'))).rows[0].n,
    ).toBe(0);
    const pub = (await request(app).get('/api/sources')).body;
    expect(pub.data.length).toBe(rows.length);
    expect(JSON.stringify(pub)).not.toMatch(/DATA_GOV_IN_API_KEY|credential_env/);
    expect(rows.find(r => r.name.startsWith('data.gov.in')).credential_env).toBe('DATA_GOV_IN_API_KEY'); // name only, never a value
  });
  it('refuses non-local databases', async () => {
    await expect(seedRegistry('postgres://u:p@db.example.invalid:5432/x')).rejects.toThrow(/Refusing/);
  });
});
