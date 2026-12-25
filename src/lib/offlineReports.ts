import { api, ApiError } from './api';

/** Reports are saved on this device first, then sent. The same clientRequestId is used for every attempt, so a retry can never create a second report. */
export interface SavedReport {
  id: string;
  code: string;
  userId: string | null;
  savedAt: string;
  hazardType: string;
  state: 'queued' | 'received' | 'refused';
  body: Record<string, unknown> | null;
  photos: { type: string; data: ArrayBuffer }[]; // plain bytes: Safari cannot always store File objects
  problem?: string;
  reportId?: string;
  receivedAt?: string;
}
const open = () =>
  new Promise<IDBDatabase>((ok, no) => {
    const r = indexedDB.open('resqnet', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('reports', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => no(r.error);
  });
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction('reports', mode);
      const r = f(t.objectStore('reports'));
      t.oncomplete = () => ok(r.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally {
    db.close();
  }
}
export const savedReports = async () =>
  (await run('readonly', s => s.getAll() as IDBRequest<SavedReport[]>)).sort((a, b) =>
    b.savedAt.localeCompare(a.savedAt),
  );
export const saveReport = (r: SavedReport) => run('readwrite', s => s.put(r));
export const forgetReport = (id: string) => run('readwrite', s => s.delete(id));
export const newSecret = () =>
  [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

const final = (e: ApiError) => e.status >= 400 && e.status < 500 && ![401, 408, 429].includes(e.status);
async function sendOne(r: SavedReport, currentUser: string | null) {
  const auth = r.userId !== null && r.userId === currentUser; // never attach someone else's sign-in to a saved report
  if (r.state === 'queued') {
    try {
      const x = await api('/reports', { method: 'POST', body: r.body, auth });
      Object.assign(r, {
        state: 'received',
        reportId: x.id,
        receivedAt: x.receivedAt,
        body: null,
        problem: undefined,
      }); // the description, place and phone leave the device once the server has them
    } catch (e) {
      const a = e as ApiError;
      if (a.code === 'request_id_conflict') {
        // an earlier attempt arrived under a sign-in that has since ended: the server has it
        const t = await api('/reports/track', {
          method: 'POST',
          body: { trackingCode: r.code },
          auth: false,
        }).catch(() => null);
        if (t) {
          Object.assign(r, {
            state: 'received',
            reportId: t.data.id,
            receivedAt: t.data.receivedAt,
            body: null,
            problem: undefined,
          });
          await saveReport(r);
          return;
        }
      }
      r.problem = a.message; // already in the reader's language
      if (final(a)) r.state = 'refused';
      await saveReport(r);
      return;
    }
    await saveReport(r);
  }
  while (r.state === 'received' && r.photos.length) {
    const p = r.photos[0];
    let res: Response;
    try {
      res = await fetch(`/api/reports/${r.reportId}/photos`, {
        method: 'POST',
        headers: { 'Content-Type': p.type, 'X-Tracking-Code': r.code },
        body: p.data,
      });
    } catch {
      r.problem = 'A photo is still waiting to be sent.';
      break;
    }
    if (!res.ok && (res.status >= 500 || res.status === 429)) {
      r.problem = 'A photo is still waiting to be sent.';
      break;
    }
    r.problem = res.ok ? undefined : 'A photo was refused and was not stored.';
    r.photos = r.photos.slice(1);
    await saveReport(r);
  }
  await saveReport(r);
}
/** Sends everything that is waiting. A browser-wide lock stops two tabs from sending at once. */
export async function sendWaiting(currentUser: string | null): Promise<SavedReport[]> {
  const work = async () => {
    for (const r of await savedReports())
      if (r.state === 'queued' || (r.state === 'received' && r.photos.length)) await sendOne(r, currentUser);
  };
  await (navigator.locks ? navigator.locks.request('resqnet-send', work) : work());
  return savedReports();
}
