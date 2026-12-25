import dns from 'node:dns/promises';
import net from 'node:net';
import https from 'node:https';
import type { IncomingMessage } from 'node:http';
import { createHash } from 'node:crypto';

export type FetchErrorClass =
  | 'host_not_allowed'
  | 'tls_failure'
  | 'timeout'
  | 'http_error'
  | 'rate_limited'
  | 'too_large'
  | 'bad_content_type'
  | 'redirect_refused'
  | 'network_error';
export class SourceFetchError extends Error {
  constructor(
    public cls: FetchErrorClass,
    message: string,
    public httpStatus?: number,
  ) {
    super(message);
  }
}

export interface SafeFetchOptions {
  allowedHosts: string[]; // exact hostnames; wildcards are not supported on purpose
  timeoutMs?: number;
  maxBytes?: number;
  allowedContentTypes: string[]; // matched against the media type, e.g. 'text/xml'
  maxRedirects?: number; // redirects only within allowedHosts, https only
  headers?: Record<string, string>;
  /** Conditional requests: a 304 is returned as a result (status 304, empty body) instead of an error. */
  acceptNotModified?: boolean;
  resolve?: (host: string) => Promise<string[]>; // injectable for tests
  /** Test hook only: replaces the network request. Never used in production code paths. */
  transport?: (
    url: URL,
    headers: Record<string, string>,
    signal: AbortSignal,
  ) => Promise<{
    status: number;
    headers: Record<string, string | string[] | undefined>;
    body: AsyncIterable<Buffer>;
  }>;
}
export interface SafeFetchResult {
  status: number;
  contentType: string;
  body: Buffer;
  sha256: string;
  finalUrl: string;
  etag?: string;
  lastModified?: string;
}

/** Private, loopback, link-local, CGNAT, multicast and metadata ranges: never reachable from ingestion (SSRF). */
export function isForbiddenAddress(ip: string): boolean {
  if (net.isIPv6(ip)) {
    const l = ip.toLowerCase();
    if (
      l === '::1' ||
      l === '::' ||
      l.startsWith('fe80') ||
      l.startsWith('fc') ||
      l.startsWith('fd') ||
      l.startsWith('ff')
    )
      return true;
    const m = l.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return m ? isForbiddenAddress(m[1]) : false;
  }
  if (!net.isIPv4(ip)) return true;
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function checkUrl(u: URL, allowed: string[]) {
  if (u.protocol !== 'https:')
    throw new SourceFetchError('host_not_allowed', 'only https sources are permitted');
  if (u.username || u.password)
    throw new SourceFetchError('host_not_allowed', 'credentials in URLs are not permitted');
  if (u.port && u.port !== '443')
    throw new SourceFetchError('host_not_allowed', 'non-standard ports are not permitted');
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, '')))
    throw new SourceFetchError('host_not_allowed', 'IP-literal hosts are not permitted');
  if (!allowed.includes(u.hostname.toLowerCase()))
    throw new SourceFetchError('host_not_allowed', `host ${u.hostname} is not in the source's allowed hosts`);
}

const realTransport: NonNullable<SafeFetchOptions['transport']> = (url, headers, signal) =>
  new Promise((resolve, reject) => {
    // TLS verification is Node's default and is never relaxed here.
    const req = https.request(
      url,
      { method: 'GET', headers, signal, rejectUnauthorized: true },
      (res: IncomingMessage) =>
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers as never,
          body: res as unknown as AsyncIterable<Buffer>,
        }),
    );
    req.on('error', reject);
    req.end();
  });

export async function safeFetch(rawUrl: string, o: SafeFetchOptions): Promise<SafeFetchResult> {
  const timeoutMs = o.timeoutMs ?? 15_000,
    maxBytes = o.maxBytes ?? 2_000_000,
    maxRedirects = o.maxRedirects ?? 2;
  const resolve =
    o.resolve ?? (async (h: string) => (await dns.lookup(h, { all: true })).map(a => a.address));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    let url = new URL(rawUrl);
    for (let hop = 0; ; hop++) {
      checkUrl(
        url,
        o.allowedHosts.map(h => h.toLowerCase()),
      );
      if (!o.transport) {
        // DNS pinning check: every resolved address must be public
        let addrs: string[];
        try {
          addrs = await resolve(url.hostname);
        } catch {
          throw new SourceFetchError('network_error', 'DNS resolution failed');
        }
        if (!addrs.length || addrs.some(isForbiddenAddress))
          throw new SourceFetchError('host_not_allowed', 'host resolves to a non-public address');
      }
      let res;
      try {
        res = await (o.transport ?? realTransport)(
          url,
          { 'user-agent': 'ResQNet-ingest/0.1 (read-only)', accept: '*/*', ...o.headers },
          ctl.signal,
        );
      } catch (e) {
        const err = e as NodeJS.ErrnoException;
        if (ctl.signal.aborted) throw new SourceFetchError('timeout', 'request timed out');
        if (/CERT|SSL|TLS|altname|self.signed|unable to verify/i.test(`${err.code} ${err.message}`))
          throw new SourceFetchError(
            'tls_failure',
            `TLS verification failed (${err.code ?? 'error'}); not bypassed`,
          );
        throw new SourceFetchError('network_error', err.code ?? 'network error');
      }
      if ([301, 302, 303, 307, 308].includes(res.status)) {
        const loc = Array.isArray(res.headers.location) ? res.headers.location[0] : res.headers.location;
        for await (const _ of res.body) {
          /* drain */
        }
        if (!loc || hop >= maxRedirects)
          throw new SourceFetchError('redirect_refused', 'too many or invalid redirects');
        url = new URL(loc, url); // re-validated against the allow-list at the top of the loop
        continue;
      }
      if (res.status === 304 && o.acceptNotModified) {
        for await (const _ of res.body) {
          /* drain */
        }
        return {
          status: 304,
          contentType: '',
          body: Buffer.alloc(0),
          sha256: createHash('sha256').update('').digest('hex'),
          finalUrl: url.toString(),
        };
      }
      if (res.status === 429) {
        for await (const _ of res.body) {
          /* drain */
        }
        throw new SourceFetchError('rate_limited', 'source returned 429', 429);
      }
      if (res.status < 200 || res.status >= 300) {
        for await (const _ of res.body) {
          /* drain */
        }
        throw new SourceFetchError('http_error', `source returned HTTP ${res.status}`, res.status);
      }
      const ct = String(
        Array.isArray(res.headers['content-type'])
          ? res.headers['content-type'][0]
          : (res.headers['content-type'] ?? ''),
      )
        .split(';')[0]
        .trim()
        .toLowerCase();
      if (!o.allowedContentTypes.map(c => c.toLowerCase()).includes(ct)) {
        for await (const _ of res.body) {
          /* drain */
        }
        throw new SourceFetchError('bad_content_type', `unexpected content-type "${ct}"`);
      }
      const declared = Number(
        Array.isArray(res.headers['content-length'])
          ? res.headers['content-length'][0]
          : res.headers['content-length'],
      );
      if (Number.isFinite(declared) && declared > maxBytes)
        throw new SourceFetchError('too_large', 'declared size exceeds limit');
      const chunks: Buffer[] = [];
      let total = 0;
      for await (const c of res.body) {
        total += c.length;
        if (total > maxBytes) {
          ctl.abort();
          throw new SourceFetchError('too_large', 'response exceeded size limit');
        }
        chunks.push(c);
      }
      if (Number.isFinite(declared) && total !== declared)
        throw new SourceFetchError(
          'network_error',
          'incomplete download: received fewer bytes than declared',
        ); // truncated transfer: never imported
      const body = Buffer.concat(chunks);
      const h1 = (k: string) => {
        const v = res.headers[k];
        return Array.isArray(v) ? v[0] : v;
      };
      return {
        status: res.status,
        contentType: ct,
        body,
        sha256: createHash('sha256').update(body).digest('hex'),
        finalUrl: url.toString(),
        etag: h1('etag'),
        lastModified: h1('last-modified'),
      };
    }
  } catch (e) {
    if (e instanceof SourceFetchError) throw e;
    if (ctl.signal.aborted) throw new SourceFetchError('timeout', 'request timed out');
    throw new SourceFetchError('network_error', (e as Error).message);
  } finally {
    clearTimeout(timer);
  }
}
