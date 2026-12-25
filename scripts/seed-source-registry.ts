/**
 * Loads supabase/seed/source-registry.json into data_sources (metadata about where data MAY come from; no operational data).
 * Idempotent: matches on (organisation, name). Always writes enabled=false. Refuses non-local databases like db-migrate.
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet npm run registry:seed
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const COLS: Record<string, string> = {
  organisation: 'organisation',
  name: 'name',
  classification: 'classification',
  website: 'website',
  datasetUrl: 'dataset_url',
  description: 'description',
  accessMethod: 'access_method',
  authRequired: 'auth_required',
  credentialEnv: 'credential_env',
  geographicCoverage: 'geographic_coverage',
  temporalCoverage: 'temporal_coverage',
  accessStatus: 'access_status',
  accessVerifiedOn: 'access_verified_on',
  accessEvidence: 'access_evidence',
  licence: 'licence',
  licenceNote: 'licence_note',
  updateCadenceNote: 'update_cadence_note',
  requiredApproval: 'required_approval',
  contactChannel: 'contact_channel',
  knownLimitations: 'known_limitations',
  allowedHosts: 'allowed_hosts',
};

export async function seedRegistry(
  url: string,
  file = path.resolve('supabase/seed/source-registry.json'),
): Promise<{ inserted: number; updated: number }> {
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost', '::1', 'db'].includes(host) && process.env.ALLOW_REMOTE_SEED !== 'yes')
    throw new Error(`Refusing to seed non-local database host "${host}".`);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as { sources: Record<string, unknown>[] };
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  let inserted = 0,
    updated = 0;
  try {
    await c.query('BEGIN');
    for (const s of doc.sources) {
      const keys = Object.keys(s);
      const bad = keys.filter(k => !(k in COLS));
      if (bad.length) throw new Error(`Unknown registry field(s): ${bad.join(', ')}`);
      if ('enabled' in s) throw new Error('Registry entries must not set "enabled"');
      const vals = keys.map(k => s[k]);
      const ex = await c.query(
        'SELECT id FROM data_sources WHERE organisation = $1 AND name = $2 AND is_synthetic = false',
        [s.organisation, s.name],
      );
      if (ex.rowCount) {
        await c.query(
          `UPDATE data_sources SET ${keys.map((k, i) => `${COLS[k]} = $${i + 2}`).join(', ')} WHERE id = $1`,
          [ex.rows[0].id, ...vals],
        );
        updated++;
      } else {
        await c.query(
          `INSERT INTO data_sources (${keys.map(k => COLS[k]).join(',')}, enabled) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}, false)`,
          vals,
        );
        inserted++;
      }
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    await c.end();
  }
  return { inserted, updated };
}

if (process.argv[1] && /seed-source-registry\.(ts|js|cjs)$/.test(process.argv[1])) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) {
    console.error('DATABASE_ADMIN_URL is required');
    process.exit(1);
  }
  seedRegistry(url)
    .then(r => console.log(`Registry seeded: ${r.inserted} inserted, ${r.updated} updated (all disabled)`))
    .catch(e => {
      console.error(e.message);
      process.exit(1);
    });
}
