import { describe, it, expect } from 'vitest';
import {
  fetchAllRecords,
  mapRecord,
  validateFieldMap,
  redact,
  OgdError,
} from '../../src/backend/ingest/datagovin.js';
import { SourceFetchError, type SafeFetchOptions } from '../../src/backend/ingest/net.js';
import { PgRateLimitStore } from '../../src/backend/security/rateLimitStore.js';
import { HttpError } from '../../src/backend/errors.js';

// SYNTHETIC FIXTURES. The OGD response shape below follows third-party client documentation and has NOT been compared with a live
// response (no API key was available). These tests prove the connector's own behaviour, not that data.gov.in matches this shape.
const RES = 'https://api.data.gov.in/resource/12345678-1234-4234-8234-123456789abc';
const KEY = 'TEST-KEY-do-not-use-0123456789';
const body = (s: string) => ({
  [Symbol.asyncIterator]: async function* () {
    yield Buffer.from(s);
  },
});
type T = NonNullable<SafeFetchOptions['transport']>;

/** A fake API holding `n` records, optionally lying about its total. */
const api =
  (n: number, o: { total?: number | null; status?: number; seen?: string[] } = {}): T =>
  async url => {
    o.seen?.push(url.toString());
    if (o.status) return { status: o.status, headers: {}, body: body('') };
    const off = Number(url.searchParams.get('offset')),
      lim = Number(url.searchParams.get('limit'));
    const records = Array.from({ length: Math.max(0, Math.min(lim, n - off)) }, (_, i) => ({
      id: off + i,
      station: `S${off + i}`,
      rain: String(i),
    }));
    const doc: Record<string, unknown> = { count: records.length, offset: off, limit: lim, records };
    if (o.total !== null) doc.total = o.total ?? n;
    return { status: 200, headers: { 'content-type': 'application/json' }, body: body(JSON.stringify(doc)) };
  };
const fo =
  (transport: T) =>
  (types: string[], extra: Partial<SafeFetchOptions> = {}): SafeFetchOptions => ({
    allowedHosts: ['api.data.gov.in'],
    allowedContentTypes: types,
    transport,
    ...extra,
  });
const run = (transport: T, over: Partial<Parameters<typeof fetchAllRecords>[0]> = {}) =>
  fetchAllRecords({
    resourceUrl: RES,
    apiKey: KEY,
    fetchOpts: fo(transport),
    sleep: async () => {},
    ...over,
  });

describe('data.gov.in connector: pagination and completeness', () => {
  it('retrieves every page and reports complete retrieval against the source-reported total', async () => {
    const seen: string[] = [];
    const r = await run(api(250, { seen }), { pageSize: 100 });
    expect(r.records).toHaveLength(250);
    expect(r.totalReported).toBe(250);
    expect(r.completeness).toBe('complete');
    expect(r.pages).toBe(3);
    expect(seen.map(u => new URL(u).searchParams.get('offset'))).toEqual(['0', '100', '200']);
  });
  it('flags INCOMPLETE retrieval when the source reports more than it delivers', async () => {
    const r = await run(api(120, { total: 300 }), { pageSize: 100 });
    expect(r.records).toHaveLength(120);
    expect(r.totalReported).toBe(300);
    expect(r.completeness).toBe('incomplete');
  });
  it('says so when the source gives no total: completeness is unknown, never assumed', async () => {
    const r = await run(api(40, { total: null }));
    expect(r.records).toHaveLength(40);
    expect(r.totalReported).toBeNull();
    expect(r.completeness).toBe('total_unknown');
  });
  it('stops at the page cap instead of looping forever', async () => {
    const r = await run(api(100000), { pageSize: 10, maxPages: 3 });
    expect(r.pages).toBe(3);
    expect(r.records).toHaveLength(30);
    expect(r.completeness).toBe('incomplete');
  });
  it('an empty resource is a complete, empty retrieval - not an error and not "all clear" data', async () => {
    const r = await run(api(0));
    expect(r.records).toEqual([]);
    expect(r.totalReported).toBe(0);
    expect(r.completeness).toBe('complete');
  });
});

describe('data.gov.in connector: credentials and errors', () => {
  it('sends the key only in the query string of api.data.gov.in', async () => {
    const seen: string[] = [];
    await run(api(5, { seen }));
    const u = new URL(seen[0]);
    expect(u.hostname).toBe('api.data.gov.in');
    expect(u.searchParams.get('api-key')).toBe(KEY);
    expect(u.searchParams.get('format')).toBe('json');
  });
  it('rejects a missing key and non-resource URLs before any request', async () => {
    const seen: string[] = [];
    await expect(run(api(1, { seen }), { apiKey: '' })).rejects.toMatchObject({ cls: 'missing_credentials' });
    for (const bad of [
      'https://api.data.gov.in/resource/not-a-uuid',
      `${RES}?api-key=x`,
      'https://evil.invalid/resource/12345678-1234-4234-8234-123456789abc',
      'http://api.data.gov.in/resource/12345678-1234-4234-8234-123456789abc',
    ])
      await expect(run(api(1, { seen }), { resourceUrl: bad })).rejects.toMatchObject({
        cls: 'bad_resource_url',
      });
    expect(seen).toEqual([]);
  });
  it.each([
    [401, 'auth_failed'],
    [403, 'auth_failed'],
    [429, 'rate_limited'],
  ])('HTTP %i is classified as %s and never leaks the key', async (status, cls) => {
    const err = (await run(api(1, { status })).catch(e => e)) as Error;
    expect(err).toBeInstanceOf(OgdError);
    expect((err as OgdError).cls).toBe(cls);
    expect(err.message).not.toContain(KEY);
  });
  it('a server error is a source error with the key redacted from any message', async () => {
    const err = (await run(api(1, { status: 500 })).catch(e => e)) as Error;
    expect(err).toBeInstanceOf(SourceFetchError);
    expect(err.message).not.toContain(KEY);
    expect(redact(`x ${KEY} y ${encodeURIComponent(KEY)}`, KEY)).toBe('x [redacted] y [redacted]');
  });
  it('non-JSON, wrong content type, and a response without "records" are classified, not guessed at', async () => {
    const t =
      (ct: string, b: string): T =>
      async () => ({ status: 200, headers: { 'content-type': ct }, body: body(b) });
    await expect(run(t('application/json', '<html>'))).rejects.toMatchObject({ cls: 'parse_error' });
    await expect(run(t('application/json', '{"total":3}'))).rejects.toMatchObject({ cls: 'schema_error' });
    await expect(run(t('text/html', '{}'))).rejects.toMatchObject({ cls: 'bad_content_type' });
  });
  it('refuses oversized responses', async () => {
    const big: T = async () => ({
      status: 200,
      headers: { 'content-type': 'application/json' },
      body: body('x'.repeat(5000)),
    });
    await expect(
      run(big, { fetchOpts: (types, extra) => ({ ...fo(big)(types, extra), maxBytes: 1000 }) }),
    ).rejects.toMatchObject({ cls: 'too_large' });
  });
});

describe('field mapping: declared by a person, never inferred', () => {
  const map = {
    constants: { type: 'rainfall_observation', unit: 'mm', basis: 'observation' },
    fields: { stationRef: 'station', value: 'rain', observedAt: 'ts' },
  };
  it('maps named fields, converts numeric strings, and leaves missing fields missing (nothing defaulted)', () => {
    expect(mapRecord({ station: 'S1', rain: '12.5', ts: '2026-12-01T00:00:00Z' }, map)).toEqual({
      type: 'rainfall_observation',
      unit: 'mm',
      basis: 'observation',
      stationRef: 'S1',
      value: 12.5,
      observedAt: '2026-12-01T00:00:00Z',
    });
    const partial = mapRecord({ station: 'S1', rain: '', ts: null }, map);
    expect(partial).not.toHaveProperty('value');
    expect(partial).not.toHaveProperty('observedAt'); // validation then rejects it; no zero is invented
  });
  it('rejects maps that target unknown fields or are malformed', () => {
    expect(validateFieldMap(map)).toBe(true);
    expect(validateFieldMap({ fields: { isSafe: 'x' } })).toBe(false);
    expect(validateFieldMap({ fields: { value: 3 } })).toBe(false);
    expect(validateFieldMap({ constants: { riskScore: 1 }, fields: {} })).toBe(false);
    expect(validateFieldMap(null)).toBe(false);
    expect(validateFieldMap({})).toBe(false);
  });
});

describe('rate-limit store outage behaviour', () => {
  const down = {
    withContext: async () => {
      throw new Error('database down');
    },
  } as never;
  it('FAIL OPEN for citizen and emergency routes: the request is allowed', async () => {
    const s = new PgRateLimitStore(down, 'reports');
    s.init({ windowMs: 60_000 } as never);
    const r = await s.increment('1.2.3.4');
    expect(r.totalHits).toBe(1);
  });
  it('FAIL CLOSED for privileged routes: an explicit 503 with retry guidance, never a silent pass', async () => {
    const s = new PgRateLimitStore(down, 'admin', true);
    s.init({ windowMs: 60_000 } as never);
    const err = await s.increment('1.2.3.4').catch(e => e);
    expect(err).toBeInstanceOf(HttpError);
    expect(err).toMatchObject({
      status: 503,
      code: 'rate_limit_unavailable',
      extra: { retryAfterSeconds: 30 },
    });
  });
});
