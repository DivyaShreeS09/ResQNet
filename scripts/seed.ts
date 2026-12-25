/**
 * Loads the files in supabase/seed. All three can be repeated safely. Nothing here approves a dataset or switches a source on.
 *   npm run registry:seed   where data may come from (always switched off)
 *   npm run evidence:seed   what was checked about each dataset; "imported" only if this database really holds the import
 *   npm run events:seed     past disasters typed from the public pages they cite
 * Needs DATABASE_ADMIN_URL. A database on another computer also needs ALLOW_REMOTE_SEED=yes.
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

function onlyLocal(url: string) {
  const host = new URL(url).hostname;
  if (!['127.0.0.1', 'localhost', '::1', 'db'].includes(host) && process.env.ALLOW_REMOTE_SEED !== 'yes')
    throw new Error(`Refusing to seed non-local database host "${host}".`);
}

const SOURCE_COLUMNS: Record<string, string> = {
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
  onlyLocal(url);
  const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as { sources: Record<string, unknown>[] };
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  let inserted = 0,
    updated = 0;
  try {
    await c.query('BEGIN');
    for (const s of doc.sources) {
      const keys = Object.keys(s);
      const bad = keys.filter(k => !(k in SOURCE_COLUMNS));
      if (bad.length) throw new Error(`Unknown registry field(s): ${bad.join(', ')}`);
      if ('enabled' in s) throw new Error('Registry entries must not set "enabled"');
      const vals = keys.map(k => s[k]);
      const ex = await c.query(
        'SELECT id FROM data_sources WHERE organisation = $1 AND name = $2 AND is_synthetic = false',
        [s.organisation, s.name],
      );
      if (ex.rowCount) {
        await c.query(
          `UPDATE data_sources SET ${keys.map((k, i) => `${SOURCE_COLUMNS[k]} = $${i + 2}`).join(', ')} WHERE id = $1`,
          [ex.rows[0].id, ...vals],
        );
        updated++;
      } else {
        await c.query(
          `INSERT INTO data_sources (${keys.map(k => SOURCE_COLUMNS[k]).join(',')}, enabled) VALUES (${keys.map((_, i) => `$${i + 1}`).join(',')}, false)`,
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

const EVIDENCE_COLUMNS: Record<string, string> = {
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
  onlyLocal(url);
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
        k => !(k in EVIDENCE_COLUMNS) && !['sourceName', 'quality', 'stages'].includes(k),
      );
      if (bad.length) throw new Error(`${d.slug}: unknown field(s) ${bad.join(', ')}`);
      const cols: string[] = [],
        vals: unknown[] = [];
      const put = (col: string, v: unknown) => {
        cols.push(col);
        vals.push(v);
      };
      for (const [k, col] of Object.entries(EVIDENCE_COLUMNS)) if (k in d) put(col, d[k]);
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

/** `needTracks`: every named cyclone must match exactly one recorded storm track. Without the track archive the event is kept and simply has no track. */
export async function seedEvents(c: pg.Client, needTracks: boolean): Promise<number> {
  const doc = JSON.parse(fs.readFileSync(path.resolve('supabase/seed/hazard-events.json'), 'utf8'));
  await c.query('BEGIN');
  try {
    for (const e of doc.events) {
      const refs = new Set(e.refs.map((r: any) => r.ref));
      for (const f of e.facts)
        if (!refs.has(f.ref)) throw new Error(`${e.slug}: fact without reference ${f.ref}`);
      let sid = null;
      if (e.cycloneName) {
        const m = await c.query(
          `SELECT DISTINCT properties->>'sid' s FROM hazard_records WHERE kind='cyclone_position' AND properties->>'name'=$1 AND (properties->>'season')::int=$2`,
          [e.cycloneName, e.season],
        );
        if (m.rowCount !== 1 && (needTracks || m.rowCount))
          throw new Error(`${e.slug}: ${m.rowCount} tracks match`);
        sid = m.rows[0]?.s ?? null;
      }
      const id = (
        await c.query(
          `INSERT INTO hazard_events (slug,name,hazards,starts_on,ends_on,dates_basis,areas,facts,uncertainty,cyclone_sid,evidence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name,hazards=EXCLUDED.hazards,starts_on=EXCLUDED.starts_on,ends_on=EXCLUDED.ends_on,dates_basis=EXCLUDED.dates_basis,areas=EXCLUDED.areas,facts=EXCLUDED.facts,uncertainty=EXCLUDED.uncertainty,cyclone_sid=EXCLUDED.cyclone_sid,evidence=EXCLUDED.evidence RETURNING id`,
          [
            e.slug,
            e.name,
            e.hazards,
            e.startsOn,
            e.endsOn,
            e.datesBasis,
            e.areas,
            JSON.stringify(e.facts),
            e.uncertainty,
            sid,
            JSON.stringify(e.evidence ?? {}),
          ],
        )
      ).rows[0].id;
      for (const r of e.refs)
        await c.query(
          `INSERT INTO hazard_event_references (event_id,ref,organisation,title,url,authority,excerpt,accessed_on) VALUES ($1,$2,$3,$4,$5,$6,$7,'2026-12-24') ON CONFLICT (event_id,ref) DO UPDATE SET organisation=EXCLUDED.organisation,title=EXCLUDED.title,url=EXCLUDED.url,authority=EXCLUDED.authority,excerpt=EXCLUDED.excerpt`,
          [id, r.ref, r.organisation, r.title, r.url, r.authority, r.excerpt],
        );
    }
    await c.query('COMMIT');
    return doc.events.length;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  }
}

if (process.argv[1] && /seed\.ts$/.test(process.argv[1])) {
  const url = process.env.DATABASE_ADMIN_URL;
  const what = process.argv[2];
  try {
    if (!url) throw new Error('DATABASE_ADMIN_URL is required');
    if (what === 'registry') {
      const r = await seedRegistry(url);
      console.log(`Registry seeded: ${r.inserted} inserted, ${r.updated} updated (all disabled)`);
    } else if (what === 'evidence') {
      const r = await seedEvidence(url);
      console.log(`Evidence seeded: ${r.written} datasets, ${r.linkedImports} linked to a committed import`);
    } else if (what === 'events') {
      onlyLocal(url);
      const c = new pg.Client({ connectionString: url });
      await c.connect();
      try {
        console.log(`events: ${await seedEvents(c, false)}`);
      } finally {
        await c.end();
      }
    } else throw new Error('Say what to load: registry, evidence or events');
  } catch (e) {
    console.error((e as Error).message);
    process.exit(1);
  }
}
