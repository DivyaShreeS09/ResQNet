import { safeFetch, SourceFetchError, type SafeFetchOptions } from './net.js';

/**
 * Connector for the Open Government Data (OGD) Platform India resource API.
 * Request shape used (as described by third-party client libraries; official documentation could not be retrieved without an
 * account, so this contract is UNVERIFIED against a live response):
 *   GET https://api.data.gov.in/resource/<resource-uuid>?api-key=<key>&format=json&offset=<n>&limit=<n>
 * Nothing here guesses resource identifiers: the resource UUID comes from the registered dataset_url, which a person copies
 * from the dataset's own API tab. The key is read from the environment by NAME and never logged, stored or put in an error.
 */
export const OGD_HOST = 'api.data.gov.in';
const RESOURCE_URL =
  /^https:\/\/api\.data\.gov\.in\/resource\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export type Completeness = 'complete' | 'incomplete' | 'total_unknown';
export interface OgdResult {
  records: Record<string, unknown>[];
  totalReported: number | null;
  pages: number;
  completeness: Completeness;
  bytes: number;
  lastStatus: number;
  digest: string;
}
export class OgdError extends Error {
  constructor(
    public cls:
      'auth_failed' | 'rate_limited' | 'schema_error' | 'bad_resource_url' | 'missing_credentials' | string,
    m: string,
  ) {
    super(m);
  }
}

export const redact = (text: string, key: string) =>
  key ? text.split(key).join('[redacted]').split(encodeURIComponent(key)).join('[redacted]') : text;

export async function fetchAllRecords(a: {
  resourceUrl: string;
  apiKey: string;
  fetchOpts: (types: string[], extra?: Partial<SafeFetchOptions>) => SafeFetchOptions;
  pageSize?: number;
  maxPages?: number;
  sleep?: (ms: number) => Promise<void>;
  onPage?: (status: number, bytes: number) => void;
}): Promise<OgdResult> {
  if (!RESOURCE_URL.test(a.resourceUrl))
    throw new OgdError(
      'bad_resource_url',
      'dataset_url must be https://api.data.gov.in/resource/<uuid> with no query string',
    );
  if (!a.apiKey) throw new OgdError('missing_credentials', 'API key not present in the environment');
  const limit = Math.min(Math.max(a.pageSize ?? 100, 1), 1000),
    maxPages = a.maxPages ?? 200,
    sleep = a.sleep ?? (ms => new Promise<void>(r => setTimeout(r, ms)));
  const records: Record<string, unknown>[] = [];
  let total: number | null = null,
    pages = 0,
    bytes = 0,
    status = 0;
  const digests: string[] = [];
  for (let offset = 0; pages < maxPages;) {
    const url = `${a.resourceUrl}?api-key=${encodeURIComponent(a.apiKey)}&format=json&offset=${offset}&limit=${limit}`;
    let res;
    try {
      res = await safeFetch(
        url,
        a.fetchOpts(['application/json'], { headers: {}, allowedHosts: [OGD_HOST] }),
      );
    } catch (e) {
      if (e instanceof SourceFetchError) {
        const msg = redact(e.message, a.apiKey);
        if (e.httpStatus === 401 || e.httpStatus === 403)
          throw new OgdError('auth_failed', `the API rejected the credentials (HTTP ${e.httpStatus})`);
        if (e.httpStatus === 429 || e.cls === 'rate_limited')
          throw new OgdError('rate_limited', 'the API rate limit was reached');
        throw new SourceFetchError(e.cls, msg, e.httpStatus);
      }
      throw e;
    }
    pages++;
    status = res.status;
    bytes += res.body.length;
    digests.push(res.sha256);
    a.onPage?.(res.status, res.body.length);
    let doc: any;
    try {
      doc = JSON.parse(res.body.toString('utf8'));
    } catch {
      throw new OgdError('parse_error', 'response was not valid JSON');
    }
    if (!doc || !Array.isArray(doc.records))
      throw new OgdError('schema_error', 'response has no "records" array; the contract may have changed');
    if (doc.total !== undefined && doc.total !== null) {
      const t = Number(doc.total);
      if (Number.isFinite(t) && t >= 0) total = t;
    }
    for (const r of doc.records)
      if (r && typeof r === 'object' && !Array.isArray(r)) records.push(r as Record<string, unknown>);
    if (doc.records.length === 0) break;
    offset += doc.records.length;
    if (total !== null && offset >= total) break;
    await sleep(500); // gentle: one page at a time
  }
  const completeness: Completeness =
    total === null ? 'total_unknown' : records.length >= total ? 'complete' : 'incomplete';
  const digest = digests.join(':');
  return { records, totalReported: total, pages, completeness, bytes, lastStatus: status, digest };
}

/** Declarative per-dataset mapping, written only after a person has looked at the real field names. */
export interface FieldMap {
  constants?: Record<string, string | number>;
  fields: Record<string, string>;
}
const MAPPABLE = new Set([
  'type',
  'stationRef',
  'value',
  'unit',
  'basis',
  'observedAt',
  'validFrom',
  'validTo',
  'publishedAt',
  'lng',
  'lat',
]);
export function validateFieldMap(m: unknown): m is FieldMap {
  if (!m || typeof m !== 'object') return false;
  const fm = m as FieldMap;
  if (!fm.fields || typeof fm.fields !== 'object') return false;
  return (
    Object.keys(fm.fields).every(k => MAPPABLE.has(k) && typeof fm.fields[k] === 'string') &&
    Object.keys(fm.constants ?? {}).every(k => MAPPABLE.has(k))
  );
}
/** Missing source fields stay missing (undefined); nothing is defaulted, so validation rejects incomplete records. */
export function mapRecord(rec: Record<string, unknown>, m: FieldMap): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(m.constants ?? {}) };
  for (const [target, src] of Object.entries(m.fields)) {
    const v = rec[src];
    if (v === undefined || v === null || v === '') continue;
    out[target] =
      (target === 'value' || target === 'lng' || target === 'lat') && typeof v === 'string' ? Number(v) : v;
  }
  return out;
}
