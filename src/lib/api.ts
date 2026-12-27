import { t as tr } from './i18n';

/** The server writes its reasons in English; known ones are shown in the reader's language. */
const said = (m: string) => {
  const busy = /^Too many .+? requests\. ?(.*)$/.exec(m);
  return busy
    ? `${tr('Too many requests in a short time.')} ${busy[1] ? tr(busy[1]) : ''}`.trim()
    : / not found$/.test(m)
      ? tr('This record was not found.')
      : tr(m);
};

/** Thin fetch wrapper. Never invents data: failures surface as ApiError with the server's explicit reason. */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfterSeconds?: number,
  ) {
    super(message);
  }
}

let tokenProvider: () => Promise<string | null> = async () => null;
let onAuthExpired: () => void = () => {};
export const setTokenProvider = (f: () => Promise<string | null>) => {
  tokenProvider = f;
};
export const setAuthExpiredHandler = (f: () => void) => {
  onAuthExpired = f;
};

interface Opts {
  method?: string;
  body?: unknown;
  auth?: boolean;
  signal?: AbortSignal;
}
const asking = new Map<string, Promise<any>>();
/** After a change of person or role, answers still on their way belong to the old one and are not shared. */
export const forgetRequests = () => asking.clear();
/** Panels that ask the same question at the same moment share one request. */
export function api<T = any>(path: string, opts: Opts = {}): Promise<T> {
  if ((opts.method ?? 'GET') !== 'GET' || opts.signal) return ask<T>(path, opts);
  const key = `${opts.auth !== false} ${path}`;
  let p = asking.get(key);
  if (!p) {
    p = ask<T>(path, opts).finally(() => asking.get(key) === p && asking.delete(key));
    asking.set(key, p);
  }
  return p;
}
const WAITS = [1000, 3000];
async function ask<T>(path: string, opts: Opts): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const file = opts.body instanceof Blob,
    read = (opts.method ?? 'GET') === 'GET';
  if (opts.body !== undefined)
    headers['Content-Type'] = file ? 'application/octet-stream' : 'application/json';
  if (opts.auth !== false) {
    const t = await tokenProvider();
    if (t) headers.Authorization = `Bearer ${t}`;
  }
  const send = () =>
    fetch(`/api${path}`, {
      method: opts.method ?? 'GET',
      headers,
      body: file ? (opts.body as Blob) : opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      signal: opts.signal ?? (read ? AbortSignal.timeout(60_000) : undefined), // a sleeping server needs up to about 40 s
    });
  let res: Response;
  try {
    res = await send();
    // 502 and 504: the proxy lost the server. Reading again is safe, writing again is not. Twice at most, so a struggling server is not flooded.
    for (const ms of WAITS) {
      if (!read || (res.status !== 502 && res.status !== 504)) break;
      await new Promise(r => setTimeout(r, ms));
      res = await send();
    }
  } catch (e) {
    if ((e as Error).name === 'TimeoutError')
      throw new ApiError(0, 'timeout', tr('The server took too long to answer. Try again in a minute.'));
    throw new ApiError(
      0,
      'network_unreachable',
      tr('Could not reach the ResQNet server. Check your connection.'),
    );
  }
  let json: any = null,
    cut = false;
  try {
    json = await res.json();
  } catch {
    // a non-JSON body is fine for errors; a JSON answer that broke off must not be read as empty data
    cut = res.ok && Boolean(res.headers.get('content-type')?.includes('json'));
  }
  if (cut)
    throw new ApiError(
      0,
      'network_unreachable',
      tr('Could not reach the ResQNet server. Check your connection.'),
    );
  if (!res.ok) {
    if (res.status === 401 && headers.Authorization) onAuthExpired();
    const e = json?.error ?? (json?.reason && { message: json.reason });
    throw new ApiError(
      res.status,
      e?.code ?? 'http_error',
      e?.message ? said(e.message) : tr('The request failed ({0}).', [res.status]),
      e?.retryAfterSeconds,
    );
  }
  return json as T;
}

/** Protected images need the sign-in header, so they are fetched and shown from memory. The caller revokes the URL. */
export async function apiBlobUrl(path: string): Promise<string> {
  const t = await tokenProvider();
  const res = await fetch(`/api${path}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} }).catch(() => {
    throw new ApiError(
      0,
      'network_unreachable',
      tr('Could not reach the ResQNet server. Check your connection.'),
    );
  });
  if (!res.ok) throw new ApiError(res.status, 'http_error', tr('The request failed ({0}).', [res.status]));
  return URL.createObjectURL(await res.blob());
}

export interface Listing<T> {
  availability: 'available' | 'no_data' | 'unavailable';
  reason?: string;
  data: T[];
  asOf?: string;
}

/** Reads an answer that arrives as one JSON object a line, so each part can be shown when it is ready. */
export async function apiLines<T>(
  path: string,
  body: unknown,
  on: (x: T) => void,
  signal?: AbortSignal,
): Promise<void> {
  const t = await tokenProvider();
  const res = await fetch(`/api${path}`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', ...(t ? { Authorization: `Bearer ${t}` } : {}) },
    body: JSON.stringify(body),
  }).catch(() => {
    throw new ApiError(
      0,
      'network_unreachable',
      tr('Could not reach the ResQNet server. Check your connection.'),
    );
  });
  if (!res.ok || !res.body) {
    const j = await res.json().catch(() => null);
    throw new ApiError(
      res.status,
      j?.error?.code ?? 'http_error',
      j?.error?.message ? said(j.error.message) : tr('The request failed ({0}).', [res.status]),
    );
  }
  const r = res.body.getReader(),
    dec = new TextDecoder();
  let left = '';
  for (;;) {
    const { done, value } = await r.read();
    left += dec.decode(value, { stream: !done });
    const lines = left.split('\n');
    left = lines.pop()!;
    for (const l of lines) if (l) on(JSON.parse(l));
    if (done) break;
  }
}

/** Saves data the page already holds as a file. */
export function download(name: string, data: unknown) {
  const u = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })),
    a = document.createElement('a');
  a.href = u;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1000);
}
