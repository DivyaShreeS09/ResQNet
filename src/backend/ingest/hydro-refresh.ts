import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Db } from '../db/db.js';
import { safeFetch, SourceFetchError, type SafeFetchOptions } from './net.js';
import { importHydroFile, QUANTITY_SPEC, type HydroQuantity } from './hydro.js';

/**
 * Refresh of the published National Water Data Portal files.
 *
 * These are periodically re-published FILES, not a telemetry stream. A refresh downloads a file only if the publisher says it
 * changed (conditional request), verifies it arrived completely and has the expected columns, and imports it as a NEW snapshot:
 * rows already held are skipped (identical) or recorded as conflicts (changed value; both values kept), new rows are added.
 * Nothing is overwritten, deleted or interpolated. The job is gated by data_sources.enabled, which the database allows only after
 * the licence is cleared and the dataset verified, so it does not run for this source today. The portal's robots.txt asks for
 * a 10 s crawl delay between requests, which is honoured between resources.
 */
export class HydroRefreshError extends Error {
  constructor(
    public cls: 'schema_error' | 'incomplete_retrieval',
    m: string,
  ) {
    super(m);
  }
}

export interface RefreshOptions {
  now: Date;
  allowedHosts: string[];
  fetchOverrides?: Partial<SafeFetchOptions>;
  sleep?: (ms: number) => Promise<void>;
  crawlDelayMs?: number;
  maxBytes?: number;
  tmpDir?: string;
}
export interface ResourceOutcome {
  file: string;
  outcome: 'not_modified' | 'identical_content' | 'imported' | 'import_incomplete' | 'failed';
  errorClass?: string;
  imported?: number;
  duplicate?: number;
  rejected?: number;
  rowsTotal?: number;
}
export interface RefreshResult {
  seen: number;
  stored: number;
  duplicate: number;
  quarantined: number;
  incomplete: boolean;
  failure?: unknown;
  resources: ResourceOutcome[];
}

const BASE_COLUMNS = [
  'Station',
  'State LGD Code',
  'District LGD Code',
  'Latitude',
  'Longitude',
  'Data Acquisition Time',
];
const CSV_TYPES = [
  'text/csv',
  'application/csv',
  'application/vnd.ms-excel',
  'application/octet-stream',
  'text/plain',
];
const sleepDefault = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export function checkHeader(q: HydroQuantity, body: Buffer): void {
  const first = body
    .subarray(0, 4096)
    .toString('latin1')
    .split(/\r?\n/, 1)[0]
    .replace(/^\u00EF\u00BB\u00BF/, ''); // latin1: some headers carry a non-UTF-8 degree sign
  const cols = first.split(',').map(c => c.trim());
  const missing = BASE_COLUMNS.filter(c => !cols.includes(c));
  const last = cols[cols.length - 1] ?? '';
  if (!last.startsWith(QUANTITY_SPEC[q].valuePrefix))
    missing.push(`value column "${QUANTITY_SPEC[q].valuePrefix}…" (last column is "${last}")`);
  if (missing.length)
    throw new HydroRefreshError('schema_error', `file header lacks expected columns: ${missing.join('; ')}`);
}

export async function refreshHydroResources(
  db: Db,
  sourceId: string,
  o: RefreshOptions,
): Promise<RefreshResult> {
  const sleep = o.sleep ?? sleepDefault;
  const delay = o.crawlDelayMs ?? 10_000;
  const res: RefreshResult = {
    seen: 0,
    stored: 0,
    duplicate: 0,
    quarantined: 0,
    incomplete: false,
    resources: [],
  };
  const resources = (
    await db.withContext({ kind: 'worker' }, q =>
      q.query('SELECT * FROM hydro_resources WHERE source_id = $1 ORDER BY file_name', [sourceId]),
    )
  ).rows;
  const dir = fs.mkdtempSync(path.join(o.tmpDir ?? os.tmpdir(), 'resqnet-hydro-refresh-'));
  try {
    for (let i = 0; i < resources.length; i++) {
      const r = resources[i];
      if (i > 0) await sleep(delay);
      const fail = async (e: unknown, cls: string) => {
        await db.withContext({ kind: 'worker' }, q =>
          q.query(
            `UPDATE hydro_resources SET last_checked_at=$2, last_error_class=$3, consecutive_failures=consecutive_failures+1, last_http_status=$4 WHERE id=$1`,
            [r.id, o.now, cls, e instanceof SourceFetchError ? (e.httpStatus ?? null) : null],
          ),
        );
        res.resources.push({ file: r.file_name, outcome: 'failed', errorClass: cls });
        res.incomplete = true;
        res.failure ??= e;
      };
      let got;
      try {
        const headers: Record<string, string> = {};
        if (r.etag) headers['if-none-match'] = r.etag;
        if (r.last_modified_header) headers['if-modified-since'] = r.last_modified_header;
        got = await safeFetch(r.resource_url, {
          allowedHosts: o.allowedHosts,
          allowedContentTypes: CSV_TYPES,
          timeoutMs: 120_000,
          maxBytes: o.maxBytes ?? 64_000_000,
          headers,
          acceptNotModified: true,
          ...o.fetchOverrides,
        });
      } catch (e) {
        await fail(e, e instanceof SourceFetchError ? e.cls : 'internal');
        continue;
      }
      res.seen++;
      if (got.status === 304) {
        await db.withContext({ kind: 'worker' }, q =>
          q.query(
            `UPDATE hydro_resources SET last_checked_at=$2, last_http_status=304, last_error_class=NULL, consecutive_failures=0 WHERE id=$1`,
            [r.id, o.now],
          ),
        );
        res.duplicate++;
        res.resources.push({ file: r.file_name, outcome: 'not_modified' });
        continue;
      }
      try {
        checkHeader(r.quantity, got.body);
        const known = (
          await db.withContext({ kind: 'worker' }, q =>
            q.query(
              `SELECT id FROM hydro_snapshots WHERE source_id=$1 AND file_sha256=$2 AND status='complete'`,
              [sourceId, got.sha256],
            ),
          )
        ).rows[0];
        const touch = (snap: string | null, changed: boolean) =>
          db.withContext({ kind: 'worker' }, q =>
            q.query(
              `UPDATE hydro_resources SET last_checked_at=$2, last_http_status=200, last_error_class=NULL, consecutive_failures=0, etag=$3, last_modified_header=$4, last_changed_at=CASE WHEN $5 THEN $2 ELSE last_changed_at END, last_snapshot_id=COALESCE($6::uuid, last_snapshot_id) WHERE id=$1`,
              [r.id, o.now, got.etag ?? null, got.lastModified ?? null, changed, snap],
            ),
          );
        if (known) {
          await touch(known.id, false);
          res.duplicate++;
          res.resources.push({ file: r.file_name, outcome: 'identical_content' });
          continue;
        }
        const file = path.join(dir, `${i}-${path.basename(r.file_name)}`);
        fs.writeFileSync(file, got.body);
        const lm = got.lastModified ? new Date(got.lastModified) : null;
        const imp = await importHydroFile(db, {
          sourceId,
          quantity: r.quantity,
          filePath: file,
          fileName: r.file_name,
          sourceUrl: r.resource_url,
          resourceId: r.resource_id ?? undefined,
          sourceLastModified: lm && !Number.isNaN(lm.getTime()) ? lm : null,
          retrievedAt: o.now,
          asWorker: true,
        });
        res.stored += imp.imported;
        res.duplicate += imp.duplicate;
        res.quarantined += imp.rejected;
        if (imp.status !== 'complete') {
          res.incomplete = true;
          res.resources.push({
            file: r.file_name,
            outcome: 'import_incomplete',
            imported: imp.imported,
            rowsTotal: imp.rowsTotal,
          });
          continue;
        }
        await touch(imp.snapshotId, true);
        res.resources.push({
          file: r.file_name,
          outcome: 'imported',
          imported: imp.imported,
          duplicate: imp.duplicate,
          rejected: imp.rejected,
          rowsTotal: imp.rowsTotal,
        });
      } catch (e) {
        await fail(e, e instanceof HydroRefreshError ? e.cls : 'internal');
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  return res;
}
