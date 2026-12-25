import { type Db, type Queryable } from '../db.js';
import { safeFetch, SourceFetchError, type SafeFetchOptions } from './net.js';
import { refreshHydroResources, HydroRefreshError } from './hydro-refresh.js';
import { XmlError, parseCap, extractCapLinks, CapError } from './cap.js';
import { storeAlert, type SourceRow } from './alerts.js';
import { validateObservation, errorsOf, isConflict, stableHash, type Issue } from './quality.js';
import { log } from '../logger.js';
import { fetchAllRecords, mapRecord, validateFieldMap, OgdError, type FieldMap } from './datagovin.js';

export interface SourceConfig extends SourceRow {
  name: string;
  organisation: string;
  enabled: boolean;
  access_method: string | null;
  dataset_url: string | null;
  allowed_hosts: string[];
  auth_required: boolean;
  credential_env: string | null;
  poll_interval_seconds: number | null;
  freshness_window_seconds: number | null;
  raw_retention: 'hash_only' | 'store_raw';
  classification: string;
}
export interface RunOptions {
  trigger: 'scheduled' | 'manual' | 'fixture_test';
  triggeredBy?: string | null;
  now?: Date;
  fetchOverrides?: Partial<SafeFetchOptions>;
  env?: NodeJS.ProcessEnv;
  maxItems?: number;
  sleep?: (ms: number) => Promise<void>;
}
export interface RunResult {
  runId: string;
  status: 'succeeded' | 'partial' | 'failed' | 'skipped_unchanged' | 'skipped_disabled' | 'skipped_throttled';
  seen: number;
  stored: number;
  duplicate: number;
  quarantined: number;
  errorClass?: string;
}

const MAX_BACKOFF_S = 6 * 3600;
type RunMeta = { available?: number | null; incomplete?: boolean };
class PipelineError extends Error {
  constructor(
    public cls: string,
    m: string,
  ) {
    super(m);
  }
}
const classOf = (e: unknown): string =>
  e instanceof SourceFetchError
    ? e.cls
    : e instanceof PipelineError || e instanceof HydroRefreshError
      ? e.cls
      : e instanceof OgdError
        ? e.cls
        : e instanceof XmlError || e instanceof CapError
          ? 'parse_error'
          : 'internal';

export async function runSource(db: Db, sourceId: string, o: RunOptions): Promise<RunResult> {
  const now = o.now ?? new Date();
  const env = o.env ?? process.env;
  const src = await db.withContext(
    { kind: 'worker' },
    async q => (await q.query<SourceConfig>('SELECT * FROM data_sources WHERE id = $1', [sourceId])).rows[0],
  );
  if (!src) throw new PipelineError('internal', 'unknown source');
  const start = (status: string, cls?: string) =>
    db.withContext(
      { kind: 'worker' },
      async q =>
        (
          await q.query(
            `INSERT INTO ingestion_runs (source_id, trigger, triggered_by, status, error_class, finished_at) VALUES ($1,$2,$3,$4::run_status,$5, CASE WHEN $4::run_status = 'running' THEN NULL ELSE now() END) RETURNING id`,
            [sourceId, o.trigger, o.triggeredBy ?? null, status, cls ?? null],
          )
        ).rows[0].id as string,
    );

  // Gates that must hold BEFORE any network access.
  if (o.trigger === 'fixture_test' ? !src.is_synthetic : !src.enabled) {
    const id = await start('skipped_disabled', 'disabled');
    return {
      runId: id,
      status: 'skipped_disabled',
      seen: 0,
      stored: 0,
      duplicate: 0,
      quarantined: 0,
      errorClass: 'disabled',
    };
  }
  const token = src.auth_required ? env[src.credential_env ?? ''] : undefined;
  if (src.auth_required && !token) {
    const id = await start('failed', 'missing_credentials');
    return {
      runId: id,
      status: 'failed',
      seen: 0,
      stored: 0,
      duplicate: 0,
      quarantined: 0,
      errorClass: 'missing_credentials',
    };
  }
  if (o.trigger !== 'fixture_test') {
    // request-storm protection: respect the source interval, with exponential backoff after failures
    const hist = await db.withContext(
      { kind: 'worker' },
      async q =>
        (
          await q.query(
            `SELECT started_at, status FROM ingestion_runs WHERE source_id = $1 AND status NOT IN ('skipped_disabled','skipped_throttled') ORDER BY started_at DESC LIMIT 10`,
            [sourceId],
          )
        ).rows,
    );
    let fails = 0;
    for (const r of hist) {
      if (r.status === 'failed') fails++;
      else break;
    }
    const wait = Math.min((src.poll_interval_seconds ?? 3600) * 2 ** Math.min(fails, 10), MAX_BACKOFF_S);
    if (hist[0] && now.getTime() - new Date(hist[0].started_at).getTime() < wait * 1000) {
      const id = await start('skipped_throttled', 'rate_limited');
      return {
        runId: id,
        status: 'skipped_throttled',
        seen: 0,
        stored: 0,
        duplicate: 0,
        quarantined: 0,
        errorClass: 'rate_limited',
      }; // not a failure, and does not restart the interval
    }
  }

  const runId = await start('running');
  const counts = { seen: 0, stored: 0, duplicate: 0, quarantined: 0 };
  const meta: RunMeta = {};
  let http: number | undefined,
    bytes = 0,
    hash: string | undefined;
  const finish = (status: RunResult['status'], cls?: string, detail?: string) =>
    db.withContext({ kind: 'worker' }, q =>
      q.query(
        `UPDATE ingestion_runs SET status=$2, finished_at=now(), http_status=$3, bytes_received=$4, content_hash=$5, items_seen=$6, items_stored=$7, items_duplicate=$8, items_quarantined=$9, error_class=$10, error_detail=$11, items_available=$12 WHERE id=$1`,
        [
          runId,
          status,
          http ?? null,
          bytes || null,
          hash ?? null,
          counts.seen,
          counts.stored,
          counts.duplicate,
          counts.quarantined,
          cls ?? null,
          detail?.slice(0, 500) ?? null,
          meta.available ?? null,
        ],
      ),
    );
  try {
    const fo = (types: string[], extra: Partial<SafeFetchOptions> = {}): SafeFetchOptions => ({
      allowedHosts: src.allowed_hosts,
      allowedContentTypes: types,
      timeoutMs: 15_000,
      maxBytes: 2_000_000,
      headers: token ? { authorization: `Bearer ${token}` } : undefined,
      ...o.fetchOverrides,
      ...extra,
    });
    if (!src.dataset_url) throw new PipelineError('schema_error', 'source has no dataset_url');
    if (src.access_method === 'sachet_index')
      await sachetIndex(db, src, runId, o, fo, counts, r => {
        http = r.status;
        bytes += r.body.length;
        hash ??= r.sha256;
      });
    else if (src.access_method === 'json')
      await observationsJson(db, src, runId, now, fo, counts, r => {
        http = r.status;
        bytes += r.body.length;
        hash = r.sha256;
      });
    else if (src.access_method === 'rest_api')
      await restApi(db, src, runId, now, o, fo, counts, meta, token, r => {
        http = r.status;
        bytes += r.bytes;
        hash = r.digest;
      });
    else if (src.access_method === 'csv') {
      // periodically re-published CSV files (National Water Data Portal hydrology); see hydro-refresh.ts
      const r = await refreshHydroResources(db, src.id, {
        now,
        allowedHosts: src.allowed_hosts,
        fetchOverrides: o.fetchOverrides,
        sleep: o.sleep,
      });
      counts.seen = r.seen;
      counts.stored = r.stored;
      counts.duplicate = r.duplicate;
      counts.quarantined = r.quarantined;
      meta.incomplete = r.incomplete;
      if (r.failure && r.seen === 0) throw r.failure; // nothing could be retrieved: the run fails with the source's error class
    } else throw new PipelineError('schema_error', `no connector for access_method ${src.access_method}`);
    // An incomplete retrieval is never reported as success, even when every retrieved record is valid.
    const status =
      counts.seen > 0 && counts.stored + counts.duplicate === 0
        ? 'failed'
        : counts.quarantined > 0 || meta.incomplete
          ? 'partial'
          : counts.seen > 0 && counts.stored === 0
            ? 'skipped_unchanged'
            : 'succeeded';
    const cls = status === 'failed' ? 'schema_error' : meta.incomplete ? 'incomplete_retrieval' : undefined;
    await finish(status, cls);
    return { runId, status, ...counts, errorClass: cls };
  } catch (e) {
    const cls = classOf(e);
    log.warn('ingest_run_failed', { sourceId, class: cls });
    await finish('failed', cls, (e as Error).message);
    return { runId, status: 'failed', ...counts, errorClass: cls };
  }
}

type Fo = (types: string[], extra?: Partial<SafeFetchOptions>) => SafeFetchOptions;
type Counts = { seen: number; stored: number; duplicate: number; quarantined: number };
const sleepDefault = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

async function sachetIndex(
  db: Db,
  src: SourceConfig,
  runId: string,
  o: RunOptions,
  fo: Fo,
  c: Counts,
  note: (r: { status: number; body: Buffer; sha256: string }) => void,
) {
  const idx = await safeFetch(
    src.dataset_url!,
    fo(['text/xml', 'application/xml', 'text/html', 'application/rss+xml']),
  );
  note(idx);
  await recordRaw(db, src, runId, idx.sha256, idx.contentType, idx.body);
  const origin = new URL(src.dataset_url!).origin;
  const links = extractCapLinks(idx.body.toString('utf8'), origin, o.maxItems ?? 50);
  const sleep = o.sleep ?? sleepDefault;
  for (const link of links) {
    c.seen++;
    try {
      const doc = await safeFetch(
        link,
        fo(['text/xml', 'application/xml', 'application/cap+xml'], { maxBytes: 500_000 }),
      );
      const cap = parseCap(doc.body);
      const out = await db.withContext({ kind: 'worker' }, q =>
        storeAlert(q, src, cap, { runId, sourceUrl: link }),
      );
      if (out === 'inserted') c.stored++;
      else if (out === 'duplicate') c.duplicate++;
      else c.quarantined++;
    } catch (e) {
      if (
        e instanceof SourceFetchError &&
        ['tls_failure', 'host_not_allowed', 'rate_limited', 'timeout'].includes(e.cls)
      )
        throw e; // systemic: abort the run
      c.quarantined++;
      await db.withContext({ kind: 'worker' }, q =>
        q.query(
          'INSERT INTO ingest_quarantine (source_id, record_type, raw_payload, reason_codes, run_id) VALUES ($1,$2,$3,$4,$5)',
          [
            src.id,
            'official_alert',
            JSON.stringify({ link }),
            [`${classOf(e)}:${(e as Error).message.slice(0, 80)}`],
            runId,
          ],
        ),
      );
    }
    await sleep(500); // gentle: one document at a time
  }
}

async function observationsJson(
  db: Db,
  src: SourceConfig,
  runId: string,
  now: Date,
  fo: Fo,
  c: Counts,
  note: (r: { status: number; body: Buffer; sha256: string }) => void,
) {
  const res = await safeFetch(src.dataset_url!, fo(['application/json']));
  note(res);
  await recordRaw(db, src, runId, res.sha256, res.contentType, res.body);
  let doc: unknown;
  try {
    doc = JSON.parse(res.body.toString('utf8'));
  } catch {
    throw new PipelineError('parse_error', 'invalid JSON');
  }
  const items = Array.isArray(doc) ? doc : (doc as { items?: unknown[] })?.items;
  if (!Array.isArray(items)) throw new PipelineError('schema_error', 'expected an array of observations');
  const defs = await db.withContext(
    { kind: 'worker' },
    async q =>
      (
        await q.query(
          'SELECT id, record_type, value_bounds, schema_version FROM dataset_definitions WHERE source_id = $1',
          [src.id],
        )
      ).rows,
  );
  await ingestItems(db, src, runId, now, items.slice(0, 5000), defs, c);
}

type DefRow = {
  id: string;
  record_type: string;
  value_bounds: { min?: number; max?: number } | null;
  schema_version: string;
};
async function ingestItems(
  db: Db,
  src: SourceConfig,
  runId: string,
  now: Date,
  items: unknown[],
  defs: DefRow[],
  c: Counts,
) {
  for (const raw of items) {
    c.seen++;
    const type = (raw as { type?: string })?.type;
    const def = defs.find(d => d.record_type === type);
    const v = def
      ? validateObservation(raw, { now, bounds: def.value_bounds })
      : {
          ok: false,
          issues: [{ code: 'no_dataset_definition_for_type', severity: 'error' as const }] as Issue[],
        };
    if (!v.ok || !v.normalized || !def) {
      c.quarantined++;
      await db.withContext({ kind: 'worker' }, async q => {
        await q.query(
          'INSERT INTO ingest_quarantine (source_id, record_type, raw_payload, reason_codes, run_id, content_hash) VALUES ($1,$2,$3,$4,$5,$6)',
          [
            src.id,
            typeof type === 'string' ? type.slice(0, 80) : null,
            JSON.stringify(raw ?? null),
            errorsOf(v.issues)
              .map(i => i.code)
              .slice(0, 10),
            runId,
            stableHash(raw),
          ],
        );
        await q.query(
          'INSERT INTO data_quality_issues (source_id, run_id, subject_table, code, severity, detail) VALUES ($1,$2,$3,$4,$5,$6)',
          [src.id, runId, 'ingest_quarantine', errorsOf(v.issues)[0]?.code ?? 'invalid', 'error', null],
        );
      });
      continue;
    }
    const n = v.normalized,
      hash = stableHash(n);
    const out = await db.withContext({ kind: 'worker' }, async q =>
      storeObservation(q, src, def, runId, n, hash, now),
    );
    if (out === 'duplicate') c.duplicate++;
    else c.stored++;
  }
}

export async function storeObservation(
  q: Queryable,
  src: SourceConfig,
  def: { id: string; record_type: string; schema_version: string },
  runId: string,
  n: NonNullable<ReturnType<typeof validateObservation>['normalized']>,
  hash: string,
  now: Date,
  importBatchId: string | null = null,
): Promise<'stored' | 'duplicate' | 'conflict'> {
  const originalId = `${n.stationRef}|${n.observedAt ?? n.validFrom}`;
  const same = await q.query(
    `SELECT id, content_hash, record_version, (payload->>'value')::float8 AS value, verification FROM data_records WHERE source_id = $1 AND record_type = $2 AND original_record_id = $3 ORDER BY record_version DESC`,
    [src.id, def.record_type, originalId],
  );
  if (same.rows.some(r => r.content_hash === hash)) return 'duplicate';
  const latest = same.rows[0];
  const conflict = isConflict(latest ?? null, { value: n.value });
  // Expiry is per source: a forecast expires when its own validity ends; observations use the source's configured window (none => unknown, never a default).
  const obsAt = n.observedAt ?? n.validFrom;
  const win = src.freshness_window_seconds;
  const expiry = n.validTo ?? (obsAt && win ? new Date(Date.parse(obsAt) + win * 1000).toISOString() : null);
  const flags = conflict ? ['conflicting_observation_preserved'] : [];
  // Geographic attribution is only claimed when a verified boundary uniquely contains the point; otherwise it stays unknown and says why.
  let areaId: string | null = null;
  if (n.lng == null || n.lat == null) flags.push('no_location');
  else {
    const att = (
      await q.query(
        'SELECT area_id, matches FROM app.attribute_point(ST_SetSRID(ST_MakePoint($1,$2),4326))',
        [n.lng, n.lat],
      )
    ).rows[0];
    areaId = att?.area_id ?? null;
    if (!areaId)
      flags.push(att?.matches > 1 ? 'geographic_attribution_ambiguous' : 'geographic_attribution_unknown');
  }
  await q.query(
    `INSERT INTO data_records (source_id, run_id, dataset_id, original_record_id, record_type, payload, geom, classification, observed_at, published_at, ingested_at, expires_at,
        schema_version, licence, record_version, supersedes_id, content_hash, original_unit, station_ref, quality_flags, verification, import_batch_id, area_id)
     VALUES ($1,$2,$3,$4,$5,$6, CASE WHEN $7::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($7,$8),4326) END,$9,$10,$11,$12,
        $13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24)`,
    [
      src.id,
      runId,
      def.id,
      originalId,
      def.record_type,
      JSON.stringify({
        value: n.value,
        unit: n.unit,
        originalValue: n.originalValue,
        originalUnit: n.originalUnit,
        basis: n.basis,
        validFrom: n.validFrom ?? null,
        validTo: n.validTo ?? null,
      }),
      n.lng ?? null,
      n.lat ?? null,
      src.classification,
      n.observedAt ?? n.validFrom ?? null,
      n.publishedAt ?? null,
      now,
      expiry,
      def.schema_version,
      src.licence,
      (latest?.record_version ?? 0) + 1,
      latest?.id ?? null,
      hash,
      n.originalUnit,
      n.stationRef,
      flags,
      conflict ? 'conflicting' : 'unverified',
      importBatchId,
      areaId,
    ],
  );
  return conflict ? 'conflict' : 'stored';
}

async function recordRaw(
  db: Db,
  src: SourceConfig,
  runId: string,
  hash: string,
  contentType: string,
  body: Buffer,
) {
  const keep =
    src.raw_retention === 'store_raw' &&
    ['open_licence_confirmed', 'permission_granted'].includes(src.licence); // never retain bytes we may not redistribute
  await db.withContext({ kind: 'worker' }, q =>
    q.query(
      `INSERT INTO raw_payloads (run_id, source_id, content_hash, content_type, size_bytes, body) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (source_id, content_hash) DO NOTHING`,
      [runId, src.id, hash, contentType, body.length, keep ? body : null],
    ),
  );
}

/** data.gov.in style paginated JSON API. Records are mapped through a human-reviewed field_map, then validated like any observation. */
async function restApi(
  db: Db,
  src: SourceConfig,
  runId: string,
  now: Date,
  o: RunOptions,
  fo: Fo,
  c: Counts,
  meta: RunMeta,
  token: string | undefined,
  note: (r: { status: number; bytes: number; digest: string }) => void,
) {
  if (!token) throw new OgdError('missing_credentials', 'API key not present in the environment');
  const defs = await db.withContext(
    { kind: 'worker' },
    async q =>
      (
        await q.query(
          'SELECT id, record_type, value_bounds, schema_version, field_map FROM dataset_definitions WHERE source_id = $1',
          [src.id],
        )
      ).rows,
  );
  const mapped = defs.filter(d => d.field_map);
  if (!mapped.length)
    throw new PipelineError(
      'schema_error',
      'no dataset definition has a reviewed field_map; fields must be inspected by a person before ingestion',
    );
  if (mapped.length > 1)
    throw new PipelineError('schema_error', 'one reviewed field_map per source is supported');
  const def = mapped[0];
  if (!validateFieldMap(def.field_map)) throw new PipelineError('schema_error', 'field_map is invalid');
  const res = await fetchAllRecords({
    resourceUrl: src.dataset_url!,
    apiKey: token,
    fetchOpts: fo,
    sleep: o.sleep,
    onPage: (status, bytes) => note({ status, bytes, digest: '' }),
  });
  note({ status: res.lastStatus, bytes: 0, digest: res.digest.slice(0, 200) });
  meta.available = res.totalReported;
  meta.incomplete = res.completeness !== 'complete';
  const items = res.records.slice(0, o.maxItems ?? 20000).map(r => mapRecord(r, def.field_map as FieldMap));
  await ingestItems(db, src, runId, now, items, defs as DefRow[], c);
}

/**
 * In-process scheduler (single instance). It only polls sources that are enabled in the registry, and runSource itself enforces
 * the per-source interval and exponential backoff, so a tight tick cannot cause a request storm. Disabled unless explicitly started.
 */
export function startScheduler(db: Db, tickMs = 60_000): () => void {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const ids = await db.withContext({ kind: 'worker' }, async q =>
        (await q.query('SELECT id FROM data_sources WHERE enabled = true')).rows.map(r => r.id as string),
      );
      for (const id of ids) {
        const r = await runSource(db, id, { trigger: 'scheduled' });
        if (r.errorClass && r.errorClass !== 'rate_limited')
          log.warn('scheduled_ingest', { sourceId: id, status: r.status, class: r.errorClass });
      }
    } catch (e) {
      log.error('scheduler_tick_failed', { error: (e as Error).message });
    } finally {
      busy = false;
    }
  };
  const t = setInterval(() => void tick(), tickMs);
  t.unref();
  return () => clearInterval(t);
}
