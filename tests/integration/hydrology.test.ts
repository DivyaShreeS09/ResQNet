import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { API_URL, ADMIN_URL, ID, admin, bearer, buildApp, resetFixtures } from '../helpers/env';
import { createDb, type Db } from '../../src/backend/db/db.js';
import { importHydroFile } from '../../src/backend/ingest/hydro.js';
import { seedEvidence } from '../../scripts/seed-dataset-evidence.js';
import { seedRegistry } from '../../scripts/seed-source-registry.js';

// Two kinds of test live here and the names say which:
//  - "synthetic": small CSVs written by this file in the published column layout (fictional stations, codes and values).
//  - "real acquired files": the genuine National Water Data Portal downloads, read from NWDP_DIR when it is set. They are
//    never committed; without NWDP_DIR those tests are SKIPPED (not passed).
let app: Express;
let close: () => Promise<void>;
let db: Db;
let dir: string;
beforeAll(async () => {
  db = createDb(API_URL);
  ({ app, close } = await buildApp());
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'resqnet-hydro-'));
});
afterAll(async () => {
  await close();
  await db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
beforeEach(async () => {
  await resetFixtures();
});

const RAIN_H =
  'SlNo,Station,Agency,State LGD Code,State,District LGD Code,District,Tehsil,Block,Village,River,Basin,Tributary,Subtributary,SubSubtributary,Local River,Latitude,Longitude,Data Acquisition Time,Telemetry Hourly Rainfall (mm)';
const RWL_H =
  'SlNo,Station,Agency,State LGD Code,State,District LGD Code,District,Tehsil,Block,Village,River,Basin,Tributary,Subtributary,SubSubtributary,Local River,Latitude,Longitude,Is_DischargeDataAvailable,RL_of_zeroGauge,MeanSeaLevel,Data Acquisition Time,River Water Level Telemetry Hourly (meter)';
const rainLine = (
  n: number,
  st: string,
  t: string,
  v: string,
  lat = '13.0',
  lon = '80.2',
  dist = ['999', 'Testdistrict'],
) => `${n},${st},TEST,33,Tamil Nadu,${dist[0]},${dist[1]},-,-,-,-,-,-,-,-,-,${lat},${lon},${t},${v}`;
const rwlLine = (n: number, st: string, t: string, v: string) =>
  `${n},${st},TEST,33,Tamil Nadu,998,Otherdistrict,-,-,-,Testriver,Testbasin,-,-,-,Testriver,9.4,78.3,No,0,30.43,${t},${v}`;
const write = (name: string, lines: string[]) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, lines.join('\n') + '\n');
  return p;
};
const sha = (p: string) => createHash('sha256').update(fs.readFileSync(p)).digest('hex');
const RETRIEVED = new Date('2026-12-15T06:00:00Z');
async function mkSource(kind: 'rain' | 'river' = 'rain') {
  const name = kind === 'rain' ? 'TEST NWDP rainfall' : 'TEST NWDP river level';
  return (
    await admin(c =>
      c.query(
        `INSERT INTO data_sources (organisation, name, classification, is_synthetic) VALUES ('TEST Org', $1, 'official_observation', false) RETURNING id`,
        [name],
      ),
    )
  ).rows[0].id as string;
}
const imp = (
  sourceId: string,
  file: string,
  q: 'rainfall_mm' | 'river_water_level_m' = 'rainfall_mm',
  extra: Record<string, unknown> = {},
) =>
  importHydroFile(db, {
    sourceId,
    quantity: q,
    filePath: file,
    fileName: path.basename(file),
    sourceUrl: 'https://nwdp.nwic.gov.in/dataset/test/resource/test/download/x.csv',
    retrievedAt: RETRIEVED,
    ...extra,
  } as never);
const q1 = async <T = any>(sql: string, p: unknown[] = []) => (await admin(c => c.query(sql, p))).rows as T[];

describe('hydrology import: synthetic files', () => {
  it('reconciles every row: imported + duplicate + rejected = rows in the file, and invalid rows never reach the observations', async () => {
    const s = await mkSource();
    const f = write('a.csv', [
      RAIN_H,
      rainLine(1, 'Gauge One', '21-02-2026 16:00', '10.5'),
      rainLine(2, 'Gauge One ', '21-02-2026 17:00', '0.5'), // stray space: same station
      rainLine(3, 'Gauge One', '21-02-2026 17:30', '2'), // off the hour: kept, flagged
      rainLine(4, 'Gauge Two', '22-02-2026 02:00', '12', '12.5', '79.5'),
      rainLine(5, 'Gauge Two', '31-02-2026 02:00', '1'), // impossible date
      rainLine(6, 'Gauge Two', '22-02-2026 03:00', 'abc'), // non-numeric
      rainLine(7, 'Gauge Two', '22-02-2026 04:00', '4', '999', '79.5'), // invalid latitude
      rainLine(8, 'Gauge Two', '22-02-2026 05:00', '450'), // parseable but implausible: kept and flagged
      'short,line',
    ]);
    const r = await imp(s, f);
    expect(r).toMatchObject({
      status: 'complete',
      rowsTotal: 9,
      imported: 5,
      duplicate: 0,
      rejected: 4,
      flagged: 2,
      fileSha256: sha(f),
    });
    expect(r.imported + r.duplicate + r.rejected).toBe(r.rowsTotal);
    expect((await q1('SELECT count(*)::int n FROM hydro_stations'))[0].n).toBe(2); // "Gauge One " and "Gauge One" are one station
    const rej = await q1('SELECT source_row, reason_codes FROM hydro_rejects ORDER BY source_row');
    expect(rej.map(x => x.source_row)).toEqual([5, 6, 7, 9]);
    expect(rej.map(x => x.reason_codes[0])).toEqual([
      'timestamp_not_a_calendar_time',
      'value_not_numeric',
      'coordinates_out_of_range',
      'column_count_mismatch',
    ]);
    const flagged = await q1(
      `SELECT value, flags FROM hydro_observations WHERE cardinality(flags) > 0 ORDER BY value`,
    );
    expect(flagged).toEqual([
      { value: 2, flags: ['timestamp_not_on_the_hour'] },
      { value: 450, flags: ['implausible_rainfall_needs_review'] },
    ]); // 450 mm stored untouched
    expect(
      (await q1('SELECT count(*)::int n FROM hydro_observations WHERE verification <> $1', ['unverified']))[0]
        .n,
    ).toBe(0);
  });

  it('keeps the published wall-clock time verbatim: no timezone is applied and the snapshot says the timezone is unconfirmed', async () => {
    const s = await mkSource();
    await imp(s, write('t.csv', [RAIN_H, rainLine(1, 'G', '21-02-2026 16:00', '10.5')]));
    expect(
      (await q1(`SELECT to_char(observed_local, 'YYYY-MM-DD"T"HH24:MI') t FROM hydro_observations`))[0].t,
    ).toBe('2026-02-21T16:00');
    expect((await q1('SELECT timezone_status FROM hydro_snapshots'))[0].timezone_status).toBe('unconfirmed');
    expect(
      (
        await q1(
          `SELECT data_type FROM information_schema.columns WHERE table_name='hydro_observations' AND column_name='observed_local'`,
        )
      )[0].data_type,
    ).toBe('timestamp without time zone');
  });

  it('importing the same file again changes nothing; a changed file is a NEW snapshot with duplicates counted and conflicting values preserved, not overwritten', async () => {
    const s = await mkSource();
    const a = write('v1.csv', [
      RAIN_H,
      rainLine(1, 'G', '01-03-2026 10:00', '5'),
      rainLine(2, 'G', '01-03-2026 11:00', '6'),
    ]);
    const r1 = await imp(s, a);
    expect(r1.status).toBe('complete');
    const again = await imp(s, a);
    expect(again).toMatchObject({ status: 'already_imported', imported: 2, snapshotId: r1.snapshotId });
    expect((await q1('SELECT count(*)::int n FROM hydro_snapshots'))[0].n).toBe(1);
    expect((await q1('SELECT count(*)::int n FROM hydro_observations'))[0].n).toBe(2);
    const b = write('v2.csv', [
      RAIN_H,
      rainLine(1, 'G', '01-03-2026 10:00', '5'),
      rainLine(2, 'G', '01-03-2026 11:00', '7'),
      rainLine(3, 'G', '01-03-2026 12:00', '8'),
    ]);
    const r2 = await imp(s, b);
    expect(r2).toMatchObject({ status: 'complete', rowsTotal: 3, imported: 1, duplicate: 1, rejected: 1 });
    expect(r2.snapshotId).not.toBe(r1.snapshotId);
    expect(
      (await q1(`SELECT value FROM hydro_observations WHERE observed_local = '2026-03-01 11:00'`))[0].value,
    ).toBe(6); // the earlier value stands
    expect(
      (await q1('SELECT reason_codes FROM hydro_rejects WHERE snapshot_id=$1', [r2.snapshotId]))[0]
        .reason_codes,
    ).toEqual(['conflicting_duplicate_kept_existing']);
    expect((await q1('SELECT count(*)::int n FROM hydro_observations'))[0].n).toBe(3);
  });

  it('recovers from an interrupted import: it resumes after the last committed batch and ends identical to an uninterrupted import', async () => {
    const lines = [RAIN_H];
    for (let i = 0; i < 25; i++)
      lines.push(
        rainLine(
          i + 1,
          'G',
          `${String(1 + Math.floor(i / 24)).padStart(2, '0')}-03-2026 ${String(i % 24).padStart(2, '0')}:00`,
          String(i + 1),
        ),
      );
    lines.push(rainLine(26, 'G', '99-03-2026 00:00', '1')); // one invalid row at the end
    const f = write('big.csv', lines);
    const s1 = await mkSource();
    const half = await imp(s1, f, 'rainfall_mm', { batchSize: 5, haltAfterRows: 10 });
    expect(half.status).toBe('in_progress');
    const mid = (await q1('SELECT status, checkpoint_row, rows_imported FROM hydro_snapshots'))[0];
    expect(mid).toMatchObject({ status: 'in_progress', checkpoint_row: 10, rows_imported: 10 });
    const done = await imp(s1, f, 'rainfall_mm', { batchSize: 5 });
    expect(done).toMatchObject({
      status: 'complete',
      resumedFrom: 10,
      rowsTotal: 26,
      imported: 25,
      duplicate: 0,
      rejected: 1,
    });
    const ours = await q1(
      `SELECT count(*)::int n, sum(value)::float8 s, min(observed_local)::text a, max(observed_local)::text b FROM hydro_observations`,
    );
    // Uninterrupted import of the same content into a second source, for comparison.
    const s2 = await mkSource('river');
    await imp(s2, f, 'rainfall_mm', { batchSize: 7 });
    const theirs = await q1(
      `SELECT count(*)::int n, sum(o.value)::float8 s, min(observed_local)::text a, max(observed_local)::text b FROM hydro_observations o JOIN hydro_stations st ON st.id=o.station_id WHERE st.source_id=$1`,
      [s2],
    );
    const mine = await q1(
      `SELECT count(*)::int n, sum(o.value)::float8 s, min(observed_local)::text a, max(observed_local)::text b FROM hydro_observations o JOIN hydro_stations st ON st.id=o.station_id WHERE st.source_id=$1`,
      [s1],
    );
    expect(ours[0].n).toBe(25);
    expect(mine[0]).toEqual(theirs[0]);
    expect(mine[0].n).toBe(25);
    expect(
      (await q1('SELECT count(*)::int n FROM hydro_rejects WHERE snapshot_id=$1', [done.snapshotId]))[0].n,
    ).toBe(1); // the rejected row was recorded once, not twice
  });

  it('rows repeated INSIDE one file are all accounted for: identical repeats are duplicates, a repeat with another value is a conflict; imported + duplicate + rejected = rows in file', async () => {
    const s = await mkSource();
    const file = write('inbatch.csv', [
      RAIN_H,
      rainLine(1, 'Dup', '01-06-2026 10:00', '1.0'),
      rainLine(2, 'Dup', '01-06-2026 10:00', '1.0'),
      rainLine(3, 'Dup', '01-06-2026 11:00', '2.0'),
      rainLine(4, 'Dup', '01-06-2026 11:00', '3.0'),
      rainLine(5, 'Dup', '01-06-2026 12:00', '4.0'),
    ]);
    for (const batchSize of [1000, 2]) {
      // same file in one batch and split across batches
      const src = batchSize === 1000 ? s : await mkSource('river');
      const r = await imp(src, file, 'rainfall_mm', { batchSize });
      expect(r).toMatchObject({ status: 'complete', rowsTotal: 5, imported: 3, duplicate: 1, rejected: 1 });
      expect(r.imported + r.duplicate + r.rejected).toBe(r.rowsTotal);
    }
    const kept = await q1(
      `SELECT to_char(observed_local,'HH24') h, value FROM hydro_observations o JOIN hydro_stations st ON st.id=o.station_id WHERE st.source_id=$1 ORDER BY 1`,
      [s],
    );
    expect(kept).toEqual([
      { h: '10', value: 1 },
      { h: '11', value: 2 },
      { h: '12', value: 4 },
    ]); // the first value is kept; the conflicting 3.0 is in hydro_rejects
    expect(
      (
        await q1(
          `SELECT count(*)::int n FROM hydro_rejects WHERE reason_codes @> ARRAY['conflicting_duplicate_kept_existing']`,
        )
      )[0].n,
    ).toBe(2);
  });

  it('records coordinate changes between snapshots as position variants; the position of the most recent observation wins and nothing is lost', async () => {
    const s = await mkSource();
    await imp(
      s,
      write('new.csv', [RAIN_H, rainLine(1, 'Mover', '10-06-2026 10:00', '1', '13.10000', '80.20000')]),
    );
    await imp(
      s,
      write('old.csv', [RAIN_H, rainLine(1, 'Mover', '10-06-2022 10:00', '1', '13.12345', '80.23456')]),
    ); // imported AFTER, but observed earlier
    const st = (
      await q1('SELECT ST_Y(location) lat, ST_X(location) lon, position_variants FROM hydro_stations')
    )[0];
    expect(st.lat).toBeCloseTo(13.1, 5);
    expect(st.lon).toBeCloseTo(80.2, 5);
    expect(st.position_variants).toHaveLength(2);
  });

  it('a missing hour is NOT zero: no row exists for it, series omit it, and rainfall gap analysis refuses to call a gap "missing"', async () => {
    const s = await mkSource();
    await imp(
      s,
      write('m.csv', [
        RAIN_H,
        rainLine(1, 'G', '01-04-2026 10:00', '3'),
        rainLine(2, 'G', '05-04-2026 10:00', '4'),
      ]),
    );
    expect((await q1(`SELECT count(*)::int n FROM hydro_observations WHERE value = 0`))[0].n).toBe(0);
    const id = (await q1('SELECT id FROM hydro_stations'))[0].id;
    const r = await request(app)
      .get(`/api/validation/hydrology/series?station=${id}&bucket=day`)
      .set(await bearer(ID.admin1));
    expect(r.status).toBe(200);
    expect(r.body.data.map((x: any) => x.t)).toEqual(['2026-04-01', '2026-04-05']); // 2-4 April simply absent
    expect(r.body.coverage.longestGapHours).toBeNull();
    expect(r.body.coverage.gapAnalysis).toMatch(/not available/i);
    expect(r.body.caveats.join(' ')).toMatch(/dry and missing cannot be told apart/);
    // A river gauge reports continuously, so there a gap IS computed.
    const sr = await mkSource('river');
    await imp(
      sr,
      write('r.csv', [
        RWL_H,
        rwlLine(1, 'Bridge', '01-04-2026 00:00', '3'),
        rwlLine(2, 'Bridge', '01-04-2026 01:00', '3.1'),
        rwlLine(3, 'Bridge', '01-04-2026 07:00', '3.4'),
      ]),
      'river_water_level_m',
    );
    const rid = (await q1(`SELECT id FROM hydro_stations WHERE quantity='river_water_level_m'`))[0].id;
    expect(
      (
        await request(app)
          .get(`/api/validation/hydrology/series?station=${rid}&bucket=raw`)
          .set(await bearer(ID.admin1))
      ).body.coverage.longestGapHours,
    ).toBe(6);
  });
});

describe('hydrology access control: unapproved data is restricted to validation users', () => {
  beforeEach(async () => {
    const s = await mkSource();
    await imp(s, write('x.csv', [RAIN_H, rainLine(1, 'G', '01-04-2026 10:00', '3')]));
  });
  const routes = [
    '/overview',
    '/stations',
    '/quality',
    '/flags',
    '/findings',
    '/coverage-by-year',
    '/health',
    '/revisions',
    '/day-map?date=2026-04-01',
  ];
  it('anonymous callers get 401 and ordinary or district-scoped users get 403 on every route', async () => {
    for (const r of routes)
      expect((await request(app).get(`/api/validation/hydrology${r}`)).status).toBe(401);
    for (const [who, label] of [
      [ID.citizen1, 'citizen'],
      [ID.responderA, 'responder'],
      [ID.distAuthA, 'district-scoped state_authority'],
    ] as const)
      for (const r of routes)
        expect(
          (
            await request(app)
              .get(`/api/validation/hydrology${r}`)
              .set(await bearer(who))
          ).status,
          `${label} ${r}`,
        ).toBe(403);
  });
  it('a state-level authority and a technical administrator can read, and every response says it is unapproved', async () => {
    for (const who of [ID.stateAuth, ID.admin1]) {
      const o = await request(app)
        .get('/api/validation/hydrology/overview')
        .set(await bearer(who));
      expect(o.status).toBe(200);
      expect(o.body).toMatchObject({ approved: false, verification: 'unverified' });
      expect(o.body.caveats.join(' ')).toMatch(/Unapproved/);
      expect(o.body.snapshots[0]).toMatchObject({ status: 'complete', timezoneStatus: 'unconfirmed' });
    }
    for (const r of routes) {
      const x = await request(app)
        .get('/api/validation/hydrology' + r)
        .set(await bearer(ID.admin1));
      expect(x.status, r).toBe(200);
      expect(x.body, r).toMatchObject({ approved: false, verification: 'unverified' });
    }
    expect((await request(app).get('/api/basemap/..%2Fmanifest')).status).toBe(422); // layer names are a fixed list, never a path
    expect(
      (
        await request(app)
          .get('/api/validation/hydrology/series?station=not-a-uuid')
          .set(await bearer(ID.admin1))
      ).status,
    ).toBe(422);
  });
  it('the database refuses these rows to roles without the permission, and exposes no public view of them', async () => {
    const asCitizen = await db.withContext({ kind: 'user', userId: ID.citizen1, claims: {} }, q =>
      q.query(
        'SELECT (SELECT count(*) FROM hydro_observations)::int o, (SELECT count(*) FROM hydro_stations)::int s, (SELECT count(*) FROM hydro_snapshots)::int n',
      ),
    );
    expect(asCitizen.rows[0]).toEqual({ o: 0, s: 0, n: 0 });
    const asAnon = await db.withContext({ kind: 'anon' }, q =>
      q.query('SELECT 1 FROM hydro_observations LIMIT 1').then(
        () => 'read',
        e => (e as { code: string }).code,
      ),
    );
    expect(asAnon).toBe('42501'); // permission denied: no grant to anon
    const asState = await db.withContext({ kind: 'user', userId: ID.stateAuth, claims: {} }, q =>
      q.query('SELECT count(*)::int o FROM hydro_observations'),
    );
    expect(asState.rows[0].o).toBe(1);
    expect(
      (
        await q1(
          `SELECT count(*)::int n FROM information_schema.views WHERE table_name LIKE 'public\\_%' AND view_definition ILIKE '%hydro_%'`,
        )
      )[0].n,
    ).toBe(0);
  });
  it('public endpoints never carry hydrology records', async () => {
    for (const p of ['/api/sources', '/api/coverage', '/api/evidence', '/api/alerts/active']) {
      const r = await request(app).get(p);
      expect(JSON.stringify(r.body), p).not.toMatch(/hydro_|Test Gauge|rainfall_mm/);
    }
  });
});

describe('publication gate', () => {
  it('a hydrology dataset cannot be marked approved while its licence is uncleared, and nothing seeds approval', async () => {
    await seedRegistry(ADMIN_URL);
    const r = await seedEvidence(ADMIN_URL);
    expect(r.written).toBeGreaterThan(10);
    const rows = await q1(
      `SELECT slug, licence, approved_at FROM dataset_evidence WHERE slug LIKE 'nwdp-%' ORDER BY slug`,
    );
    expect(rows.length).toBe(9);
    expect(rows.every(x => x.approved_at === null && x.licence === 'unknown')).toBe(true);
    await expect(
      admin(c =>
        c.query(
          `UPDATE dataset_evidence SET approved_at = now(), approved_for = 'validation only' WHERE slug = 'nwdp-rainfall-tn-swgw-2026-2030'`,
        ),
      ),
    ).rejects.toThrow(); // needs import + cleared licence
    expect(
      (await q1(`SELECT count(*)::int n FROM dataset_evidence WHERE approved_at IS NOT NULL`))[0].n,
    ).toBe(0);
  });
});

const REAL = process.env.NWDP_DIR;
const have = (f: string) => REAL !== undefined && fs.existsSync(path.join(REAL, f));
const F = {
  rain26: 'rainfall_tel_hr_tamil_nadu_sw_gw_tn_2026_2030.csv',
  rwl26: 'rwl_tel_hr_tamil_nadu_sw_gw_27_2026_2030.csv',
};
describe('real acquired files (National Water Data Portal downloads; skipped unless NWDP_DIR is set)', () => {
  // The portal revises these files (30,272 rainfall rows on 15 December 2026, 30,492 on 24 December), so the import is compared with a separate, plain reading of whichever copy is there.
  it.skipIf(!have(F.rain26) || !have(F.rwl26))(
    'every row of the 2026 files is stored exactly once with the published value, and nothing is rejected',
    async () => {
      const plain = (file: string) => {
        const [head, ...rows] = fs
          .readFileSync(file, 'utf8')
          .split(/\r?\n/)
          .filter(Boolean)
          .map(x => x.split(','));
        expect(rows.every(r => r.length === head.length)).toBe(true);
        const at = head.indexOf('Data Acquisition Time');
        return {
          rows: rows.length,
          sum: rows.reduce((n, r) => n + Number(r.at(-1)), 0),
          stations: new Set(rows.map(r => [r[1], r[16], r[17]].join())).size,
          days: new Set(rows.map(r => r[at].slice(0, 10))).size,
          districts: new Set(rows.map(r => r[5])).size,
          chennai: rows.filter(r => /^chennai$/i.test(r[6])).length,
        };
      };
      const files = [
        ['rain', 'rainfall_mm', F.rain26],
        ['river', 'river_water_level_m', F.rwl26],
      ] as const;
      let chennai = 0,
        total = 0;
      for (const [src, quantity, name] of files) {
        const file = path.join(REAL!, name),
          p = plain(file),
          sourceId = await mkSource(src),
          load = () =>
            importHydroFile(db, {
              sourceId,
              quantity,
              filePath: file,
              fileName: name,
              sourceUrl: 'https://nwdp.nwic.gov.in/x',
              retrievedAt: new Date('2026-12-24T01:03:38Z'),
            });
        expect(p.rows).toBeGreaterThan(20_000);
        expect(await load()).toMatchObject({
          status: 'complete',
          rowsTotal: p.rows,
          imported: p.rows,
          duplicate: 0,
          rejected: 0,
        });
        expect((await load()).status).toBe('already_imported');
        const d = (
          await q1(
            `SELECT count(*)::int n, sum(o.value)::float8 v, count(DISTINCT s.id)::int st, count(DISTINCT o.observed_local::date)::int days, count(DISTINCT s.lgd_district_code)::int di, min(observed_local)::text a, max(observed_local)::text b FROM hydro_observations o JOIN hydro_stations s ON s.id=o.station_id WHERE s.quantity=$1`,
            [quantity],
          )
        )[0];
        expect(d).toMatchObject({ n: p.rows, st: p.stations, days: p.days, di: p.districts });
        expect(d.v).toBeCloseTo(p.sum, 1);
        expect(d.a >= '2026-01-01' && d.b < '2027-01-01').toBe(true);
        chennai += p.chennai;
        total += p.rows;
      }
      expect(
        (
          await q1(
            `SELECT count(*)::int n FROM hydro_observations o JOIN hydro_stations s ON s.id = o.station_id WHERE s.district_name ILIKE 'chennai'`,
          )
        )[0].n,
      ).toBe(chennai);
      expect((await q1('SELECT count(*)::int n FROM hydro_observations'))[0].n).toBe(total);
      expect(
        (
          await q1(
            `SELECT count(*)::int n FROM hydro_observations WHERE 'implausible_rainfall_needs_review' = ANY(flags)`,
          )
        )[0].n,
      ).toBeGreaterThan(0);
    },
    120_000,
  );
});
