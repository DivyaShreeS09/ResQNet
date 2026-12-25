/**
 * Loads supabase/seed/dataset-evidence.json into dataset_evidence. Each acquisition stage is its own timestamp.
 * `imported` is recorded only when a committed import batch for the dataset's source really exists in THIS database.
 * Approval is never seeded: it needs an independent reviewer. Local databases only. Idempotent (matched on slug).
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet npm run evidence:seed
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

const COLS: Record<string, string> = {
  slug: 'slug',
  title: 'title',
  authority: 'authority',
  landingUrl: 'landing_url',
  accessUrl: 'access_url',
  fileName: 'file_name',
  format: 'format',
  schemaSummary: 'schema_summary',
  recordCount: 'record_count',
  expectedRecordCount: 'expected_record_count',
  expectedCountBasis: 'expected_count_basis',
  geographicCoverage: 'geographic_coverage',
  publicationDate: 'publication_date',
  latestObservation: 'latest_observation',
  updateFrequency: 'update_frequency',
  temporalClass: 'temporal_class',
  hazards: 'hazards',
  licence: 'licence',
  licenceEvidence: 'licence_evidence',
  licenceUrl: 'licence_url',
  attribution: 'attribution',
  redistributionNote: 'redistribution_note',
  fileSha256: 'file_sha256',
  missingFields: 'missing_fields',
  intendedUse: 'intended_use',
  limitations: 'limitations',
  requiredAction: 'required_action',
  blockedReason: 'blocked_reason',
  rejectedReason: 'rejected_reason',
};
const STAGES: Record<string, string> = {
  discovered: 'discovered_at',
  accessVerified: 'access_verified_at',
  licenceChecked: 'licence_checked_at',
  downloaded: 'downloaded_at',
  schemaValidated: 'schema_validated_at',
  qualityValidated: 'quality_validated_at',
};
const CAST: Record<string, string> = {
  quality: '::jsonb',
  temporal_class: '::temporal_class',
  licence: '::licence_status',
};

export async function seedEvidence(
  url: string,
  file = path.resolve('supabase/seed/dataset-evidence.json'),
): Promise<{ written: number; linkedImports: number }> {
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost', '::1', 'db'].includes(host) && process.env.ALLOW_REMOTE_SEED !== 'yes')
    throw new Error(`Refusing to seed non-local database host "${host}".`);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as { datasets: Record<string, any>[] };
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  let written = 0,
    linked = 0;
  try {
    await c.query('BEGIN');
    for (const d of doc.datasets) {
      if ('approved' in (d.stages ?? {}) || 'approvedAt' in d || 'approvedFor' in d)
        throw new Error(`${d.slug}: approval is never seeded`);
      const bad = Object.keys(d).filter(
        k => !(k in COLS) && !['sourceName', 'quality', 'stages'].includes(k),
      );
      if (bad.length) throw new Error(`${d.slug}: unknown field(s) ${bad.join(', ')}`);
      const cols: string[] = [],
        vals: unknown[] = [];
      const put = (col: string, v: unknown) => {
        cols.push(col);
        vals.push(v);
      };
      for (const [k, col] of Object.entries(COLS)) if (k in d) put(col, d[k]);
      put('quality', JSON.stringify(d.quality ?? {}));
      for (const [k, v] of Object.entries(d.stages ?? {})) {
        if (!(k in STAGES)) throw new Error(`${d.slug}: unknown stage ${k}`);
        put(STAGES[k], v);
      }
      if (d.sourceName) {
        const s = await c.query('SELECT id FROM data_sources WHERE name = $1 AND is_synthetic = false', [
          d.sourceName,
        ]);
        if (!s.rowCount)
          throw new Error(`${d.slug}: source "${d.sourceName}" is not registered (run registry:seed first)`);
        put('source_id', s.rows[0].id);
        const b = await c.query(
          `SELECT id, committed_at FROM import_batches WHERE source_id = $1 AND status = 'committed' ORDER BY committed_at DESC LIMIT 1`,
          [s.rows[0].id],
        );
        if (b.rowCount) {
          put('imported_at', b.rows[0].committed_at);
          put('import_batch_id', b.rows[0].id);
          linked++;
        } else if (d.fileSha256) {
          // time-series files are imported as hash-identified snapshots, not import batches
          const h = await c
            .query(
              `SELECT finished_at FROM hydro_snapshots WHERE source_id = $1 AND file_sha256 = $2 AND status = 'complete'`,
              [s.rows[0].id, d.fileSha256],
            )
            .catch(() => ({ rowCount: 0, rows: [] as any[] }));
          if (h.rowCount) {
            put('imported_at', h.rows[0].finished_at);
            linked++;
          }
        }
      }
      const placeholders = cols.map((cn, i) => `$${i + 1}${CAST[cn] ?? ''}`).join(',');
      const update = cols
        .filter(cn => cn !== 'slug')
        .map(cn => `${cn} = EXCLUDED.${cn}`)
        .join(', ');
      await c.query(
        `INSERT INTO dataset_evidence (${cols.join(',')}) VALUES (${placeholders}) ON CONFLICT (slug) DO UPDATE SET ${update}, updated_at = now()`,
        vals,
      );
      written++;
    }
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    await c.end();
  }
  return { written, linkedImports: linked };
}

if (process.argv[1] && /seed-dataset-evidence\.(ts|js)$/.test(process.argv[1])) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) {
    console.error('DATABASE_ADMIN_URL is required');
    process.exit(1);
  }
  seedEvidence(url)
    .then(r =>
      console.log(`Evidence seeded: ${r.written} datasets, ${r.linkedImports} linked to a committed import`),
    )
    .catch(e => {
      console.error(e.message);
      process.exit(1);
    });
}
