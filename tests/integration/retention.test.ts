import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { ADMIN_URL, API_URL, admin, resetFixtures } from '../helpers/env';
import { createDb, type Db } from '../../src/backend/db.js';
import pg from 'pg';
import { checkDemo, personal } from '../../scripts/demo/check.js';
import { heldBack } from '../../src/backend/services/publicGuard.js';

let db: Db;
beforeAll(() => {
  db = createDb(API_URL);
});
afterAll(() => db.close());
beforeEach(resetFixtures);

it('names what a public copy must not hold', async () => {
  expect(await heldBack(db)).toEqual([]);
  await admin(async c => {
    const s = (
      await c.query(
        `INSERT INTO data_sources (organisation, name, classification, is_synthetic, licence) VALUES ('TEST Agency','TEST centres','official_observation',false,'permission_required') RETURNING id`,
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO facilities (name, kind, location, source_id) VALUES ('TEST hall','shelter',ST_SetSRID(ST_MakePoint(80,13),4326),$1)`,
      [s],
    );
  });
  expect(await heldBack(db)).toEqual(['relief centres from a source without permission']);
});
it('refuses a database with accounts, unmarked records, contact details or unknown tables as a public demonstration', async () => {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  await c.connect();
  try {
    await expect(checkDemo(c)).rejects.toThrow(/profiles holds accounts/);
    await c.query('BEGIN');
    await c.query('CREATE TABLE public.unknown_table AS SELECT 1 AS a');
    await c.query(
      "INSERT INTO data_sources (organisation, name, classification, is_synthetic) VALUES ('TEST Agency','TEST list','official_reference',false)",
    );
    await c.query(
      `INSERT INTO incidents (area_id, title, hazard_type, priority, created_by) SELECT a.id, 'EXERCISE call 98765 43210', 'flood', 'high', p.id FROM profiles p, admin_areas a LIMIT 1`,
    );
    const why = await checkDemo(c, true).then(
      () => '',
      e => (e as Error).message,
    );
    expect(why).toContain('public.incidents holds a telephone number');
    expect(why).toContain('is not on the list');
    expect(why).toContain('not marked as made up');
    // the forecast record and the kept answers are allowed by what they hold, not by their names
    await c.query(
      `INSERT INTO kept_answers (key, fetched_at, body) VALUES ('weather-' || repeat('a', 32), now(), convert_to('{"latitude":13.0}', 'UTF8'))`,
    );
    const says = () =>
      checkDemo(c, true).then(
        () => '',
        e => (e as Error).message,
      );
    expect(await says()).not.toContain('kept_answers');
    await c.query(
      `INSERT INTO kept_answers (key, fetched_at, body) VALUES ('gauge-file', now(), convert_to('call 98765 43210', 'UTF8'))`,
    );
    await c.query(
      `INSERT INTO forecast_records (issued_on, station, valid_on, method) VALUES ('2026-01-01', 'Some river gauge', '2026-01-02', 'open-meteo-best')`,
    );
    const now = await says();
    expect(now).toContain('public.kept_answers: 1 rows');
    expect(now).toContain('public.kept_answers holds a telephone number');
    expect(now).toContain('public.forecast_records: 1 rows');
    await c.query('ROLLBACK');
  } finally {
    await c.end();
  }
});
it('tells a telephone number from the digits of a hash or an identifier', () => {
  const hash = '\\x' + 'ab9876543210cd'.padEnd(64, 'e'),
    id = '98765432-1098-4765-8432-109876543210';
  expect(personal(JSON.stringify({ row_hash: hash, request_id: id }))).toEqual([]);
  for (const said of [
    '98765 43210',
    '+91 9876543210',
    'call:9876543210',
    `${id} 9876543210`,
    'ab 9876543210 cd',
  ])
    expect(personal(JSON.stringify({ row_hash: hash, meta: { said } })), said).toEqual([
      'a telephone number',
    ]);
  expect(personal(JSON.stringify({ row_hash: hash, meta: { said: 'someone@example.org' } }))).toEqual([
    'an e-mail address',
  ]);
});
it('removes phone numbers and photos only from reports closed long ago, and only when told to', async () => {
  await admin(async c => {
    for (const [status, age] of [
      ['resolved', 400],
      ['resolved', 5],
      ['submitted', 400],
    ] as const) {
      const id = (
        await c.query(
          `INSERT INTO reports (hazard_type, reported_severity, description, contact_phone, location_text, status, updated_at) VALUES ('flood','high','TEST water','0440000000','TEST junction',$1::report_status, now() - make_interval(days => $2)) RETURNING id`,
          [status, age],
        )
      ).rows[0].id;
      await c.query(
        `INSERT INTO report_attachments (report_id, mime, sha256, bytes, data) VALUES ($1,'image/jpeg',repeat('a',64),1,'\\x00')`,
        [id],
      );
    }
  });
  const run = (...a: string[]) =>
      execFileSync(
        process.execPath,
        ['--import', 'tsx', 'scripts/reports-retention.mts', '--days', '180', ...a],
        { env: { ...process.env, DATABASE_URL: API_URL }, encoding: 'utf8' },
      ),
    left = () =>
      admin(
        async c =>
          (
            await c.query(
              'SELECT count(*)::int n, count(contact_phone)::int phones, (SELECT count(*)::int FROM report_attachments) photos FROM reports',
            )
          ).rows[0],
      );
  expect(run()).toContain('Would remove 1 phone numbers and 1 photos');
  expect(await left()).toEqual({ n: 3, phones: 3, photos: 3 });
  expect(run('--apply')).toContain('Removed 1 phone numbers and 1 photos');
  expect(await left()).toEqual({ n: 3, phones: 2, photos: 2 });
}, 30_000);
