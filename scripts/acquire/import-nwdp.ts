/**
 * Imports a National Water Data Portal telemetry CSV into a LOCAL validation database (unverified, restricted).
 * Idempotent by file hash; an interrupted run resumes from its last committed batch.
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet_validation \
 *     npx tsx scripts/acquire/import-nwdp.ts <rain|river|rain-daily|temp|discharge> <file.csv> <source-url> [resource-id] [last-modified-http-date]
 * The source must already be in the registry (npm run registry:seed). Nothing here approves or publishes anything.
 */
import 'dotenv/config';
import path from 'node:path';
import { createDb } from '../../src/backend/db/db.js';
import { importHydroFile, type HydroQuantity } from '../../src/backend/ingest/hydro.js';

const KINDS: Record<string, { quantity: HydroQuantity; source: string }> = {
  rain: { quantity: 'rainfall_mm', source: 'NWDP rainfall telemetry (hourly), Tamil Nadu SW&GW' },
  river: {
    quantity: 'river_water_level_m',
    source: 'NWDP river water level telemetry (hourly), Tamil Nadu SW&GW',
  },
  'rain-daily': { quantity: 'rainfall_daily_mm', source: 'NWDP rainfall manual daily, Tamil Nadu SW&GW' },
  temp: {
    quantity: 'air_temperature_c',
    source: 'NWDP air temperature telemetry (hourly), Tamil Nadu SW&GW',
  },
  discharge: {
    quantity: 'river_discharge_m3s',
    source: 'NWDP river discharge manual daily, Tamil Nadu SW&GW',
  },
};
const [kind, file, url, resourceId, lastModified] = process.argv.slice(2);
const dbUrl = process.env.DATABASE_ADMIN_URL;
if (!Object.keys(KINDS).includes(kind ?? '') || !file || !url || !dbUrl) {
  console.error(
    'usage: DATABASE_ADMIN_URL=... import-nwdp.ts <rain|river|rain-daily|temp|discharge> <file.csv> <source-url> [resource-id] [last-modified]',
  );
  process.exit(2);
}
if (!['127.0.0.1', 'localhost'].includes(new URL(dbUrl).hostname)) {
  console.error('Refusing a non-local database');
  process.exit(2);
}
if (new URL(url).hostname !== 'nwdp.nwic.gov.in') {
  console.error('Source URL must be on nwdp.nwic.gov.in');
  process.exit(2);
}
const { quantity, source: SRC } = KINDS[kind!];
const db = createDb(dbUrl);
try {
  const src = (
    await db.withContext({ kind: 'service' }, q =>
      q.query('SELECT id FROM data_sources WHERE name = $1', [SRC]),
    )
  ).rows[0];
  if (!src) throw new Error('Register the source first (npm run registry:seed).');
  const lm = lastModified ? new Date(lastModified) : null;
  const t0 = Date.now();
  const r = await importHydroFile(db, {
    sourceId: src.id,
    quantity,
    filePath: file,
    fileName: path.basename(file),
    sourceUrl: url,
    resourceId,
    sourceLastModified: lm && !Number.isNaN(lm.getTime()) ? lm : null,
    retrievedAt: new Date(),
  });
  console.log(JSON.stringify({ ...r, seconds: Math.round((Date.now() - t0) / 100) / 10 }));
} finally {
  await db.close();
}
