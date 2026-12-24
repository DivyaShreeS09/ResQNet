/**
 * Backfills hydro_station_versions / hydro_station_aliases for snapshots imported before versions existed, then validates the
 * observation -> station-version constraint. Reads the original files (not in the repository) and verifies each against the
 * SHA-256 stored on its snapshot; a file whose hash differs is refused. Touches no measurement.
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet_validation \
 *     npx tsx scripts/acquire/backfill-station-versions.ts <dir-with-the-csv-files> [<another-dir> ...]
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createDb } from '../../src/backend/db/db.js';
import { refineStationVersions } from '../../src/backend/ingest/hydro.js';

const dirs = process.argv.slice(2); const dbUrl = process.env.DATABASE_ADMIN_URL;
if (!dirs.length || !dbUrl) { console.error('usage: DATABASE_ADMIN_URL=... backfill-station-versions.ts <dir> [<dir> ...]'); process.exit(2); }
if (!['127.0.0.1', 'localhost'].includes(new URL(dbUrl).hostname)) { console.error('Refusing a non-local database'); process.exit(2); }
const db = createDb(dbUrl);
try {
  const snaps = (await db.withContext({ kind: 'service' }, q => q.query(`SELECT id, source_id, quantity, file_name, file_sha256, retrieved_at FROM hydro_snapshots WHERE status='complete' ORDER BY retrieved_at`))).rows;
  for (const s of snaps) {
    const file = dirs.map(d => path.join(d, s.file_name)).find(p => fs.existsSync(p));
    if (!file) { console.log(JSON.stringify({ file: s.file_name, skipped: 'file not found in the given directories' })); continue; }
    const sha = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (sha !== s.file_sha256) { console.log(JSON.stringify({ file: s.file_name, refused: 'hash differs from the imported snapshot', expected: s.file_sha256, found: sha })); continue; }
    const r = await refineStationVersions(db, { sourceId: s.source_id, quantity: s.quantity, snapshotId: s.id, filePath: file, retrievedAt: s.retrieved_at });
    console.log(JSON.stringify({ file: s.file_name, ...r }));
  }
  const missing = (await db.withContext({ kind: 'service' }, q => q.query(`SELECT count(*)::int n FROM hydro_observations o WHERE NOT EXISTS (SELECT 1 FROM hydro_station_versions v WHERE v.station_id=o.station_id AND v.snapshot_id=o.snapshot_id)`))).rows[0].n;
  console.log(JSON.stringify({ observationsWithoutStationVersion: missing }));
  if (missing === 0) console.log('Now run, as a database administrator: ALTER TABLE hydro_observations VALIDATE CONSTRAINT hydro_obs_version_fk;');
} finally { await db.close(); }
