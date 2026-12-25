/**
 * Runs the hydrology quality assessment (see src/backend/ingest/hydro-quality.ts) against a LOCAL validation database.
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet_validation npx tsx scripts/analyze/hydro-quality.ts [summary.json]
 */
import 'dotenv/config';
import fs from 'node:fs';
import { createDb } from '../../src/backend/db/db.js';
import { runHydroQuality } from '../../src/backend/ingest/hydro-quality.js';

const dbUrl = process.env.DATABASE_ADMIN_URL;
const outFile = process.argv[2];
if (!dbUrl) {
  console.error('DATABASE_ADMIN_URL is required (local validation database).');
  process.exit(2);
}
if (!['127.0.0.1', 'localhost'].includes(new URL(dbUrl).hostname)) {
  console.error('Refusing a non-local database');
  process.exit(2);
}
const db = createDb(dbUrl);
try {
  const t0 = Date.now();
  const summary = { ...(await runHydroQuality(db)), seconds: 0 };
  summary.seconds = Math.round((Date.now() - t0) / 100) / 10;
  console.log(JSON.stringify(summary));
  if (outFile) fs.writeFileSync(outFile, JSON.stringify(summary, null, 2));
} finally {
  await db.close();
}
