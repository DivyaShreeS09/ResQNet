import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ADMIN_URL, INGEST_URL, admin, resetFixtures } from '../helpers/env';
import { createDb, type Db } from '../../src/backend/db/db.js';
import { importHydroFile } from '../../src/backend/ingest/hydro.js';
import { refreshHydroResources, checkHeader } from '../../src/backend/ingest/hydro-refresh.js';
import { runSource } from '../../src/backend/ingest/pipeline.js';
import { runHydroQuality } from '../../src/backend/ingest/hydro-quality.js';
import type { SafeFetchOptions } from '../../src/backend/ingest/net.js';

// All data here is synthetic (fictional stations and values) and all network access is replaced by the fetcher's test transport:
// nothing leaves the machine. These tests do not verify anything about the live portal; the manual refresh against the real portal
// is reported separately in docs/TECHNICAL.md.
let worker: Db;
let svc: Db;
let dir: string;
beforeAll(() => {
  worker = createDb(INGEST_URL);
  svc = createDb(ADMIN_URL);
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resqnet-refresh-'));
});
afterAll(async () => {
  await worker.close();
  await svc.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  await resetFixtures();
});

const RAIN_H =
  'SlNo,Station,Agency,State LGD Code,State,District LGD Code,District,Tehsil,Block,Village,River,Basin,Tributary,Subtributary,SubSubtributary,Local River,Latitude,Longitude,Data Acquisition Time,Telemetry Hourly Rainfall (mm)';
const line = (n: number, st: string, t: string, v: string, lat = '13.0', lon = '80.2') =>
  `${n},${st},TEST,33,Tamil Nadu,999,Testdistrict,-,-,-,-,-,-,-,-,-,${lat},${lon},${t},${v}`;
const csv = (rows: string[]) => Buffer.from([RAIN_H, ...rows].join('\n') + '\n');
const NOW = new Date('2026-12-15T06:00:00Z');
const URL1 = 'https://nwdp.nwic.gov.in/dataset/test/resource/test/download/rain.csv';
const q1 = async <T = any>(sql: string, p: unknown[] = []) => (await admin(c => c.query(sql, p))).rows as T[];

type Reply = { status?: number; body?: Buffer; headers?: Record<string, string>; declared?: number };
function transportFor(
  replies: Reply[],
  seen: Record<string, string>[] = [],
): NonNullable<SafeFetchOptions['transport']> {
  return async (_url, headers) => {
    seen.push(headers);
    const r = replies.shift() ?? { status: 500, body: Buffer.alloc(0) };
    const body = r.body ?? Buffer.alloc(0);
    return {
      status: r.status ?? 200,
      headers: {
        'content-type': 'text/csv',
        'content-length': String(r.declared ?? body.length),
        etag: '"v1"',
        'last-modified': 'Tue, 15 Dec 2026 00:32:44 GMT',
        ...r.headers,
      },
      body: (async function* () {
        if (body.length) yield body;
      })(),
    };
  };
}
async function mkSource(over: { enabled?: boolean } = {}) {
  const id = (
    await q1(`INSERT INTO data_sources (organisation, name, classification, is_synthetic, access_method, allowed_hosts, dataset_url)
    VALUES ('TEST Org', 'TEST NWDP rainfall', 'official_observation', false, 'csv', ARRAY['nwdp.nwic.gov.in'], 'https://nwdp.nwic.gov.in/dataset/test') RETURNING id`)
  )[0].id as string;
  await q1(
    `INSERT INTO hydro_resources (source_id, quantity, resource_url, file_name, resource_id) VALUES ($1,'rainfall_mm',$2,'rain.csv','res-1')`,
    [id, URL1],
  );
  return id;
}
const opts = (replies: Reply[], seen: Record<string, string>[] = []) => ({
  now: NOW,
  allowedHosts: ['nwdp.nwic.gov.in'],
  fetchOverrides: { transport: transportFor(replies, seen), resolve: async () => ['93.184.216.34'] },
  sleep: async () => {},
  tmpDir: dir,
});
const base = [
  line(1, 'Alpha', '01-06-2026 10:00', '1.5'),
  line(2, 'Alpha', '01-06-2026 11:00', '2.0'),
  line(3, 'Beta ', '01-06-2026 10:00', '0.5'),
];

describe('refresh of published files (synthetic, no network)', () => {
  it('imports a new file, then a conditional request answered 304 changes nothing and records freshness', async () => {
    const id = await mkSource();
    const seen: Record<string, string>[] = [];
    const r1 = await refreshHydroResources(worker, id, opts([{ body: csv(base) }], seen));
    expect(r1).toMatchObject({ seen: 1, stored: 3, quarantined: 0, incomplete: false });
    expect(r1.resources[0].outcome).toBe('imported');
    expect(seen[0]['if-none-match']).toBeUndefined(); // first request is unconditional
    const res = (await q1('SELECT * FROM hydro_resources'))[0];
    expect(res).toMatchObject({
      etag: '"v1"',
      last_http_status: 200,
      consecutive_failures: 0,
      last_error_class: null,
    });
    expect(res.last_snapshot_id).toBeTruthy();
    expect(res.last_changed_at).toBeTruthy();
    const r2 = await refreshHydroResources(worker, id, opts([{ status: 304 }], seen));
    expect(r2.resources[0].outcome).toBe('not_modified');
    expect(r2.stored).toBe(0);
    expect(seen[1]['if-none-match']).toBe('"v1"');
    expect(seen[1]['if-modified-since']).toBe('Tue, 15 Dec 2026 00:32:44 GMT');
    expect((await q1('SELECT last_http_status s FROM hydro_resources'))[0].s).toBe(304);
    expect((await q1('SELECT count(*)::int n FROM hydro_observations'))[0].n).toBe(3);
    expect((await q1('SELECT count(*)::int n FROM hydro_snapshots'))[0].n).toBe(1);
  });

  it('identical content under a new ETag is recognised by hash and not imported twice', async () => {
    const id = await mkSource();
    await refreshHydroResources(worker, id, opts([{ body: csv(base) }]));
    const r = await refreshHydroResources(worker, id, opts([{ body: csv(base), headers: { etag: '"v2"' } }]));
    expect(r.resources[0].outcome).toBe('identical_content');
    expect((await q1('SELECT count(*)::int n FROM hydro_snapshots'))[0].n).toBe(1);
    expect((await q1('SELECT etag FROM hydro_resources'))[0].etag).toBe('"v2"');
  });

  it('a changed file is a new snapshot: new rows added, identical rows skipped, a changed value is recorded as a conflict and the original kept', async () => {
    const id = await mkSource();
    await refreshHydroResources(worker, id, opts([{ body: csv(base) }]));
    const next = [
      ...base.slice(0, 1),
      line(2, 'Alpha', '01-06-2026 11:00', '9.0') /* changed value */,
      base[2],
      line(4, 'Alpha', '01-06-2026 12:00', '3.0') /* new */,
    ];
    const r = await refreshHydroResources(worker, id, opts([{ body: csv(next), headers: { etag: '"v2"' } }]));
    expect(r.resources[0]).toMatchObject({
      outcome: 'imported',
      imported: 1,
      duplicate: 2,
      rejected: 1,
      rowsTotal: 4,
    });
    expect((await q1('SELECT count(*)::int n FROM hydro_snapshots'))[0].n).toBe(2);
    expect(
      (await q1(`SELECT value FROM hydro_observations WHERE to_char(observed_local,'HH24')='11'`))[0].value,
    ).toBe(2); // original value preserved
    const rej = await q1('SELECT reason_codes, raw_line FROM hydro_rejects');
    expect(rej).toHaveLength(1);
    expect(rej[0].reason_codes).toEqual(['conflicting_duplicate_kept_existing']);
    expect(rej[0].raw_line).toContain(',9.0');
    expect((await q1('SELECT count(*)::int n FROM hydro_station_versions'))[0].n).toBe(4); // 2 stations x 2 snapshots
  });

  it('a truncated download is never imported, and the failure is recorded and then cleared by a later success', async () => {
    const id = await mkSource();
    const body = csv(base);
    const r = await refreshHydroResources(
      worker,
      id,
      opts([{ body: body.subarray(0, body.length - 20), declared: body.length }]),
    );
    expect(r.resources[0]).toMatchObject({ outcome: 'failed', errorClass: 'network_error' });
    expect(r.incomplete).toBe(true);
    expect(r.seen).toBe(0);
    expect((await q1('SELECT count(*)::int n FROM hydro_snapshots'))[0].n).toBe(0);
    expect((await q1('SELECT consecutive_failures f, last_error_class c FROM hydro_resources'))[0]).toEqual({
      f: 1,
      c: 'network_error',
    });
    await refreshHydroResources(worker, id, opts([{ body }]));
    expect((await q1('SELECT consecutive_failures f, last_error_class c FROM hydro_resources'))[0]).toEqual({
      f: 0,
      c: null,
    });
  });

  it('a file whose header lacks the expected columns is refused before any import (schema change)', async () => {
    const id = await mkSource();
    const r = await refreshHydroResources(
      worker,
      id,
      opts([{ body: Buffer.from('Station,Latitude,Longitude\nA,1,2\n') }]),
    );
    expect(r.resources[0]).toMatchObject({ outcome: 'failed', errorClass: 'schema_error' });
    expect((await q1('SELECT count(*)::int n FROM hydro_snapshots'))[0].n).toBe(0);
    expect(() => checkHeader('rainfall_mm', Buffer.from('a,b\n'))).toThrow(/lacks expected columns/);
  });

  it('refuses a resource outside the allowed hosts, an HTTP server error and a rate limit, each recorded with its class', async () => {
    const id = await mkSource();
    await q1(`UPDATE hydro_resources SET resource_url='https://example.org/x.csv'`);
    expect(
      (await refreshHydroResources(worker, id, opts([{ body: csv(base) }]))).resources[0].errorClass,
    ).toBe('host_not_allowed');
    await q1(`UPDATE hydro_resources SET resource_url=$1`, [URL1]);
    expect((await refreshHydroResources(worker, id, opts([{ status: 503 }]))).resources[0].errorClass).toBe(
      'http_error',
    );
    expect((await refreshHydroResources(worker, id, opts([{ status: 429 }]))).resources[0].errorClass).toBe(
      'rate_limited',
    );
    expect((await q1('SELECT consecutive_failures f FROM hydro_resources'))[0].f).toBe(3);
    expect((await q1('SELECT count(*)::int n FROM hydro_observations'))[0].n).toBe(0); // an outage never produces data
  });

  it('honours the crawl delay between files (injected sleep) and not before the first', async () => {
    const id = await mkSource();
    await q1(
      `INSERT INTO hydro_resources (source_id, quantity, resource_url, file_name) VALUES ($1,'rainfall_mm',$2,'rain2.csv')`,
      [id, URL1.replace('rain.csv', 'rain2.csv')],
    );
    const sleeps: number[] = [];
    await refreshHydroResources(worker, id, {
      ...opts([{ status: 304 }, { status: 304 }]),
      sleep: async ms => {
        sleeps.push(ms);
      },
    });
    expect(sleeps).toEqual([10_000]);
  });

  it('the scheduled pipeline does nothing for a disabled source: no network request is made', async () => {
    const id = await mkSource();
    let calls = 0;
    const r = await runSource(worker, id, {
      trigger: 'scheduled',
      now: NOW,
      fetchOverrides: {
        transport: async () => {
          calls++;
          throw new Error('must not be called');
        },
      },
    });
    expect(r.status).toBe('skipped_disabled');
    expect(calls).toBe(0);
  });

  it('an interrupted import resumes through the refresh path and ends complete without duplicates', async () => {
    const id = await mkSource();
    const body = csv([
      ...base,
      line(4, 'Alpha', '01-06-2026 12:00', '1.0'),
      line(5, 'Alpha', '01-06-2026 13:00', '1.0'),
    ]);
    const f = path.join(dir, 'partial.csv');
    fs.writeFileSync(f, body);
    const half = await importHydroFile(worker, {
      sourceId: id,
      quantity: 'rainfall_mm',
      filePath: f,
      fileName: 'rain.csv',
      sourceUrl: URL1,
      retrievedAt: NOW,
      batchSize: 2,
      haltAfterRows: 2,
      asWorker: true,
    });
    expect(half.status).toBe('in_progress');
    const r = await refreshHydroResources(worker, id, opts([{ body }]));
    expect(r.resources[0]).toMatchObject({ outcome: 'imported', rowsTotal: 5 });
    expect((await q1('SELECT count(*)::int n FROM hydro_observations'))[0].n).toBe(5);
    expect((await q1('SELECT count(*)::int n FROM hydro_snapshots'))[0].n).toBe(1);
  });
});

describe('measurements are immutable, stations have provisional identities, every observation has a station version', () => {
  async function seeded() {
    const id = await mkSource();
    await refreshHydroResources(worker, id, opts([{ body: csv(base) }]));
    return id;
  }
  it('values cannot be changed or deleted, by the application role or by an administrator; the least-privilege worker cannot write at all', async () => {
    await seeded();
    await expect(q1(`UPDATE hydro_observations SET value = 99`)).rejects.toThrow(/immutable/);
    await expect(
      q1(`UPDATE hydro_observations SET observed_local = observed_local + interval '1 hour'`),
    ).rejects.toThrow(/immutable/);
    await expect(q1(`DELETE FROM hydro_observations`)).rejects.toThrow(/immutable/);
    await expect(
      worker.withContext({ kind: 'worker' }, q => q.query(`UPDATE hydro_observations SET value = 99`)),
    ).rejects.toThrow();
    await expect(
      worker.withContext({ kind: 'worker' }, q => q.query(`DELETE FROM hydro_observations`)),
    ).rejects.toThrow();
    expect((await q1('SELECT sum(value)::float8 s FROM hydro_observations'))[0].s).toBe(4);
  });
  it('provisional ids are unique and never mistaken for government ids; a merge needs a reviewer and a target; a government id needs its source', async () => {
    await seeded();
    const st = await q1(
      'SELECT provisional_id, government_station_id, identity_status FROM hydro_stations ORDER BY provisional_id',
    );
    expect(st).toHaveLength(2);
    expect(
      st.every(
        s =>
          /^PROV-R-\d{5}$/.test(s.provisional_id) &&
          s.government_station_id === null &&
          s.identity_status === 'provisional',
      ),
    ).toBe(true);
    expect(new Set(st.map(s => s.provisional_id)).size).toBe(2);
    await expect(q1(`UPDATE hydro_stations SET identity_status='merged'`)).rejects.toThrow(
      /hydro_identity_merge_chk/,
    );
    await expect(q1(`UPDATE hydro_stations SET government_station_id='X1'`)).rejects.toThrow(
      /hydro_identity_govid_chk/,
    );
    await expect(q1(`UPDATE hydro_stations SET identity_status='reviewed'`)).rejects.toThrow(
      /hydro_identity_reviewed_chk/,
    );
  });
  it('an observation without a version of its station for that file is refused by the database', async () => {
    const id = await seeded();
    const st = (await q1('SELECT id FROM hydro_stations LIMIT 1'))[0].id;
    const other = (
      await q1(
        `INSERT INTO hydro_snapshots (source_id, quantity, file_name, file_sha256, file_bytes, source_url, retrieved_at) VALUES ($1,'rainfall_mm','x.csv',repeat('a',64),1,'https://nwdp.nwic.gov.in/x',now()) RETURNING id`,
        [id],
      )
    )[0].id;
    await expect(
      q1(
        `INSERT INTO hydro_observations (station_id, quantity, observed_local, value, snapshot_id, source_row) VALUES ($1,'rainfall_mm','2026-06-02 10:00',1,$2,1)`,
        [st, other],
      ),
    ).rejects.toThrow(/hydro_obs_version_fk/);
  });
  it('station aliases keep the name text exactly as published (whitespace preserved) while identity ignores it', async () => {
    await seeded();
    const a = await q1(`SELECT alias FROM hydro_station_aliases ORDER BY alias`);
    expect(a.map(x => x.alias)).toEqual(['Alpha', 'Beta ']);
  });
});

describe('quality assessment is separate from the measurements and never explains an anomaly without evidence', () => {
  it('computes gaps, intervals and evidence for readings above the review level; leaves values untouched; flags a same-position pair without merging', async () => {
    const id = await mkSource();
    const rows = [
      line(1, 'Gauge_1', '01-06-2026 10:00', '1.0', '12.5', '79.5'),
      line(2, 'Gauge_1', '01-06-2026 11:00', '350.5', '12.5', '79.5'),
      line(3, 'Gauge_1', '01-06-2026 12:00', '420.0', '12.5', '79.5'),
      line(4, 'Gauge_1', '04-06-2026 12:00', '1.0', '12.5', '79.5'), // a 72 h reporting gap
      line(5, 'Gauge', '10-06-2026 10:00', '2.0', '12.5', '79.5'), // same position, other name, later, no overlap
      line(6, 'Neighbour', '01-06-2026 11:00', '25.0', '12.6', '79.6'),
    ]; // same district, reporting at the time of the high reading
    await refreshHydroResources(worker, id, opts([{ body: csv(rows) }]));
    const before = (
      await q1(
        `SELECT md5(string_agg(station_id::text||observed_local::text||value::text, ',' ORDER BY station_id, observed_local)) h FROM hydro_observations`,
      )
    )[0].h;
    const s = await runHydroQuality(svc);
    expect(s).toMatchObject({ observationsAssessed: 6, stationsAssessed: 3, flagRows: 2 });
    expect(
      (
        await q1(
          `SELECT md5(string_agg(station_id::text||observed_local::text||value::text, ',' ORDER BY station_id, observed_local)) h FROM hydro_observations`,
        )
      )[0].h,
    ).toBe(before);
    const g = (
      await q1(
        `SELECT q.*, s.name FROM hydro_station_quality q JOIN hydro_stations s ON s.id=q.station_id WHERE s.name='Gauge_1'`,
      )
    )[0];
    expect(g).toMatchObject({
      observations: 4,
      longest_gap_hours: 72,
      gaps_over_24h: 1,
      rows_over_review_level: 2,
      median_interval_min: 60,
    });
    expect(g.largest_gaps[0]).toMatchObject({ hours: 72 });
    const f = await q1(`SELECT value, assessment, evidence FROM hydro_quality_flags ORDER BY value`);
    expect(f.map(x => x.value)).toEqual([350.5, 420]);
    expect(f.every(x => x.assessment === 'unresolved')).toBe(true);
    expect(f[0].evidence).toMatchObject({
      adjacent_hourly_readings_also_above_level: 1,
      previous_reading_gap_hours: 1,
      same_district_other_stations_at_least_20mm_within_30min: 1,
      multiple_of_half_mm: true,
    });
    const pair = await q1(
      `SELECT kind, status, detail FROM hydro_identity_findings WHERE kind='same_position_different_names'`,
    );
    expect(pair).toHaveLength(1);
    expect(pair[0].status).toBe('open');
    expect(pair[0].detail).toMatchObject({ overlapping_timestamps: 0 });
    expect(
      (
        await q1(
          `SELECT count(*)::int n FROM hydro_stations WHERE identity_status <> 'provisional' OR merged_into IS NOT NULL`,
        )
      )[0].n,
    ).toBe(0); // nothing merged automatically
  });
});
