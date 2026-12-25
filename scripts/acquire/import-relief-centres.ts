/**
 * Imports the extracted GCC relief-centre CSV (see gcc-relief-centres.mjs) through the normal import workflow:
 * dry run first, commit only with --commit. Local databases only. Records land UNVERIFIED and, because the source licence is
 * "permission_required", never appear in any public view.
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet_validation \
 *     npx tsx scripts/acquire/import-relief-centres.ts <csv> <pdf-sha256> [--commit]
 */
import 'dotenv/config';
import fs from 'node:fs';
import { createDb } from '../../src/backend/db/db.js';
import { parseCsv, previewImport, commitImport } from '../../src/backend/ingest/importer.js';

const [csv, sha, flag] = process.argv.slice(2);
const url = process.env.DATABASE_ADMIN_URL;
if (!csv || !/^[0-9a-f]{64}$/.test(sha ?? '') || !url) {
  console.error('usage: DATABASE_ADMIN_URL=... import-relief-centres.ts <csv> <pdf-sha256> [--commit]');
  process.exit(2);
}
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
  console.error('Refusing a non-local database');
  process.exit(2);
}

const db = createDb(url);
const SRC = 'Details of Relief Centres in GCC - 2025 (PDF)';
try {
  const src = (
    await db.withContext({ kind: 'service' }, q =>
      q.query('SELECT id FROM data_sources WHERE name = $1', [SRC]),
    )
  ).rows[0];
  if (!src) throw new Error('Register the source first (npm run registry:seed).');
  const rows = parseCsv(fs.readFileSync(csv, 'utf8')).map(r => ({
    name: r.name_and_address,
    kind: 'shelter',
    official_identifier: `GCC-RC-2025-${r.source_serial}`,
    official_address: r.name_and_address,
    designation:
      'Relief centre listed by Greater Chennai Corporation ("Details of Relief Centres in GCC - 2025")',
    designation_reference: `GCC relief-centre list 2025, serial ${r.source_serial}; source file sha256 ${sha}`,
    registered_capacity: r.registered_capacity,
    source_zone: r.zone,
    source_ward: r.ward,
    source_serial: r.source_serial,
  }));
  const content = Buffer.from(JSON.stringify(rows));
  // A local operator identity for the audit trail only (no email, no privileges).
  const op =
    (
      await db.withContext({ kind: 'service' }, q =>
        q.query(
          `INSERT INTO profiles (id, display_name) SELECT gen_random_uuid(), 'local acquisition script' WHERE NOT EXISTS (SELECT 1 FROM profiles WHERE display_name='local acquisition script') RETURNING id`,
        ),
      )
    ).rows[0]?.id ??
    (
      await db.withContext({ kind: 'service' }, q =>
        q.query(`SELECT id FROM profiles WHERE display_name='local acquisition script'`),
      )
    ).rows[0].id;
  const prev = await previewImport(db, {
    kind: 'facilities',
    format: 'json',
    content,
    sourceId: src.id,
    filename: 'gcc_relief_centres.json',
    datasetVersion: 'GCC-2025-file-2025-12-04',
    userId: op,
  });
  console.log(
    'DRY RUN',
    JSON.stringify({
      total: prev.total,
      valid: prev.valid,
      invalid: prev.invalid,
      duplicates: prev.duplicates,
      sample: prev.sample.slice(0, 5),
    }),
  );
  if (flag === '--commit') {
    const c = await commitImport(db, { batchId: prev.batchId, content, userId: op });
    console.log('COMMITTED', JSON.stringify({ batchId: prev.batchId, ...c }));
  } else console.log('Not committed (re-run with --commit).');
} finally {
  await db.close();
}
