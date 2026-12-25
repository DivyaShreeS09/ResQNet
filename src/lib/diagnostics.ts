/** A short record of faults in this browser tab. It stays in the tab, holds no names, places typed in or tokens, and is sent to nobody. */
export interface Fault {
  at: string;
  what: string;
  detail: string;
  page: string;
  hidden: boolean;
  online: boolean;
  openSeconds: number;
  memoryMB: number | null;
}
const KEY = 'resqnet-faults',
  OPEN = 'resqnet-open',
  MOST = 40;
const store = {
  get: (k: string) => {
    try {
      return sessionStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k: string, v: string | null) => {
    try {
      if (v === null) sessionStorage.removeItem(k);
      else sessionStorage.setItem(k, v);
    } catch {
      /* private mode: the console line remains */
    }
  },
};
/** Removes what could name a person or a place: addresses' queries, e-mail addresses, long numbers and tokens. */
export const plain = (s: string) =>
  s
    .replace(/[?#][^\s)'"]*/g, '')
    .replace(/[^\s@]+@[^\s@]+/g, '(address)')
    .replace(/\d+\.\d{3,}|\d{6,}/g, '(number)')
    .replace(/[\w-]{25,}(\.[\w-]+)*/g, x => (/^[\w-]*\.(js|css)$/.test(x) ? x : '(id)'))
    .slice(0, 300);
export const faults = (): Fault[] => {
  try {
    return JSON.parse(store.get(KEY) ?? '[]');
  } catch {
    return [];
  }
};
export function noteFault(what: string, detail = '') {
  const m = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  const f: Fault = {
    at: new Date().toISOString(),
    what,
    detail: plain(detail),
    page: window.location.pathname,
    hidden: document.hidden,
    online: navigator.onLine,
    openSeconds: Math.round(performance.now() / 1000),
    memoryMB: m ? Math.round(m.usedJSHeapSize / 1048576) : null,
  };
  store.set(KEY, JSON.stringify([...faults(), f].slice(-MOST)));
  console.warn('[resqnet fault]', JSON.stringify(f));
}
/** Says whether the browser still draws: a page whose files have all arrived but which draws nothing is a stalled browser, not a slow server. */
export const drawing = () =>
  new Promise<boolean>(r => {
    const t = setTimeout(() => r(false), 1000);
    requestAnimationFrame(() => {
      clearTimeout(t);
      r(true);
    });
  });
export function watchFaults() {
  if (store.get(OPEN)) noteFault('page ended without closing', `last page ${store.get(OPEN)}`); // the mark is removed on a normal close, so it is left only by a crash
  const mark = () => store.set(OPEN, window.location.pathname);
  mark();
  window.addEventListener('popstate', mark);
  window.addEventListener('pageshow', mark);
  window.addEventListener('pagehide', () => store.set(OPEN, null));
  window.addEventListener('error', e =>
    noteFault('script error', `${e.message} ${e.filename?.split('/').pop() ?? ''}:${e.lineno}`),
  );
  window.addEventListener('unhandledrejection', e =>
    noteFault('unhandled rejection', String((e.reason as Error)?.message ?? e.reason)),
  );
  window.addEventListener('vite:preloadError', e =>
    noteFault('page file not loaded', String((e as unknown as { payload?: Error }).payload?.message ?? '')),
  );
}
