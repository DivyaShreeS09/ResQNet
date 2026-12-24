import { t as tr } from './i18n';

/** The server writes its reasons in English; known ones are shown in the reader's language. */
const said = (m: string) => { const busy = /^Too many .+? requests\. ?(.*)$/.exec(m); return busy ? `${tr('Too many requests in a short time.')} ${busy[1] ? tr(busy[1]) : ''}`.trim() : / not found$/.test(m) ? tr('This record was not found.') : tr(m); };

/** Thin fetch wrapper. Never invents data: failures surface as ApiError with the server's explicit reason. */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfterSeconds?: number) { super(message); }
}

let tokenProvider: () => Promise<string | null> = async () => null;
let onAuthExpired: () => void = () => {};
export const setTokenProvider = (f: () => Promise<string | null>) => { tokenProvider = f; };
export const setAuthExpiredHandler = (f: () => void) => { onAuthExpired = f; };

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; auth?: boolean; signal?: AbortSignal } = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.auth !== false) { const t = await tokenProvider(); if (t) headers.Authorization = `Bearer ${t}`; }
  let res: Response;
  try { res = await fetch(`/api${path}`, { method: opts.method ?? 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined, signal: opts.signal }); }
  catch { throw new ApiError(0, 'network_unreachable', tr('Could not reach the ResQNet server. Check your connection.')); }
  let json: any = null;
  try { json = await res.json(); } catch { /* non-JSON body */ }
  if (!res.ok) {
    if (res.status === 401 && headers.Authorization) onAuthExpired();
    const e = json?.error ?? (json?.reason && { message: json.reason });
    throw new ApiError(res.status, e?.code ?? 'http_error', e?.message ? said(e.message) : tr('The request failed ({0}).', [res.status]), e?.retryAfterSeconds);
  }
  return json as T;
}

/** Protected images need the sign-in header, so they are fetched and shown from memory. The caller revokes the URL. */
export async function apiBlobUrl(path: string): Promise<string> {
  const t = await tokenProvider(); const res = await fetch(`/api${path}`, { headers: t ? { Authorization: `Bearer ${t}` } : {} }).catch(() => { throw new ApiError(0, 'network_unreachable', tr('Could not reach the ResQNet server. Check your connection.')); });
  if (!res.ok) throw new ApiError(res.status, 'http_error', tr('The request failed ({0}).', [res.status]));
  return URL.createObjectURL(await res.blob());
}

export interface Listing<T> { availability: 'available' | 'no_data' | 'unavailable'; reason?: string; data: T[]; asOf?: string }
