/**
 * Manual refresh of the watched National Water Data Portal files into a LOCAL validation database.
 * This is the workflow while the sources are disabled: a person runs it, deliberately. It does not enable anything,
 * approves nothing, and the scheduled job stays off (it only runs for an enabled source, which needs a cleared licence).
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet_validation npx tsx scripts/acquire/refresh-nwdp.ts --yes
 * The portal's robots.txt asks for a 10 s crawl delay between requests; it is honoured between files.
 */
import 'dotenv/config';
import fs from 'node:fs';
import { createDb } from '../../src/backend/db/db.js';
import { refreshHydroResources } from '../../src/backend/ingest/hydro-refresh.js';

const dbUrl = process.env.DATABASE_ADMIN_URL;
if (!process.argv.includes('--yes') || !dbUrl) {
  console.error(
    'usage: DATABASE_ADMIN_URL=<local validation db> refresh-nwdp.ts --yes   (downloads two files from nwdp.nwic.gov.in)',
  );
  process.exit(2);
}
if (!['127.0.0.1', 'localhost'].includes(new URL(dbUrl).hostname)) {
  console.error('Refusing a non-local database');
  process.exit(2);
}
const seed = JSON.parse(
  fs.readFileSync(new URL('../../supabase/seed/hydro-resources.json', import.meta.url), 'utf8'),
) as { resources: { source: string; quantity: string; resourceId: string; fileName: string; url: string }[] };
const db = createDb(dbUrl);
try {
  const sources = new Map<string, string>();
  for (const r of seed.resources) {
    if (!sources.has(r.source)) {
      const s = (
        await db.withContext({ kind: 'service' }, q =>
          q.query('SELECT id FROM data_sources WHERE name=$1', [r.source]),
        )
      ).rows[0];
      if (!s) throw new Error(`Register the source first (npm run registry:seed): ${r.source}`);
      sources.set(r.source, s.id);
    }
    await db.withContext({ kind: 'service' }, q =>
      q.query(
        `INSERT INTO hydro_resources (source_id, quantity, resource_url, file_name, resource_id) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (source_id, resource_url) DO NOTHING`,
        [sources.get(r.source), r.quantity, r.url, r.fileName, r.resourceId],
      ),
    );
  }
  for (const [name, id] of sources) {
    const run = (
      await db.withContext({ kind: 'worker' }, q =>
        q.query(
          `INSERT INTO ingestion_runs (source_id, trigger, status) VALUES ($1,'manual','running') RETURNING id`,
          [id],
        ),
      )
    ).rows[0].id;
    const t0 = Date.now();
    const now = new Date();
    const r = await refreshHydroResources(db, id, { now, allowedHosts: ['nwdp.nwic.gov.in'] });
    const status =
      r.seen === 0
        ? 'failed'
        : r.incomplete
          ? 'partial'
          : r.stored === 0 && r.quarantined === 0
            ? 'skipped_unchanged'
            : 'succeeded';
    const cls = r.failure ? ((r.failure as { cls?: string }).cls ?? 'internal') : null;
    await db.withContext({ kind: 'worker' }, q =>
      q.query(
        `UPDATE ingestion_runs SET status=$2, finished_at=now(), items_seen=$3, items_stored=$4, items_duplicate=$5, items_quarantined=$6, error_class=$7 WHERE id=$1`,
        [run, status, r.seen, r.stored, r.duplicate, r.quarantined, cls],
      ),
    );
    console.log(
      JSON.stringify({
        source: name,
        status,
        seconds: Math.round((Date.now() - t0) / 100) / 10,
        resources: r.resources,
      }),
    );
  }
} finally {
  await db.close();
}
