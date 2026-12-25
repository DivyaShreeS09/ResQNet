import { useEffect, useRef, useSyncExternalStore } from 'react';

/** Fetch-based SSE so the token travels in the Authorization header, never in the URL. Reconnects with backoff. */
export function openStream(
  path: string,
  getToken: () => Promise<string | null>,
  onEvent: (type: string, data: any) => void,
  onState: (s: 'connecting' | 'open' | 'closed') => void,
) {
  let stop = false;
  let ctl: AbortController | null = null;
  let delay = 1000;
  let quiet: ReturnType<typeof setTimeout> | undefined;
  const heard = () => {
    clearTimeout(quiet);
    quiet = setTimeout(() => ctl?.abort(), 60_000);
  }; // the server sends a sign of life every 25 s; a line that stays silent is dead
  (async function loop() {
    while (!stop) {
      onState('connecting');
      ctl = new AbortController();
      heard();
      try {
        const t = await getToken();
        const headers: Record<string, string> = { Accept: 'text/event-stream' };
        if (t) headers.Authorization = `Bearer ${t}`;
        const res = await fetch(`/api${path}`, { headers, signal: ctl.signal, cache: 'no-store' }); // Firefox would otherwise make a second tab wait for the first one's stream to end
        if (!res.ok || !res.body) {
          if (res.status === 401 || res.status === 403) {
            onState('closed');
            return;
          }
          throw new Error('stream_failed');
        }
        onState('open');
        delay = 1000;
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          heard();
          buf += dec.decode(value, { stream: true });
          let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i);
            buf = buf.slice(i + 2);
            let type = 'message';
            let data = '';
            for (const line of block.split('\n')) {
              if (line.startsWith('event:')) type = line.slice(6).trim();
              else if (line.startsWith('data:')) data += line.slice(5).trim();
            }
            if (data) {
              try {
                onEvent(type, JSON.parse(data));
              } catch {
                /* ignore malformed */
              }
            } else if (type === 'auth_expired') onEvent(type, {});
          }
        }
      } catch {
        /* fall through to reconnect */
      }
      if (stop) return;
      onState('connecting');
      await new Promise(r => setTimeout(r, delay));
      delay = Math.min(delay * 2, 30000);
    }
  })();
  return () => {
    stop = true;
    clearTimeout(quiet);
    ctl?.abort();
    onState('closed');
  };
}

/** One private event stream per page, opened by the shell and shared by every panel. */
export type LiveState = 'connecting' | 'open' | 'closed';
type Listener = (type: string, data: any) => void;
const listeners = new Set<Listener>(),
  subs = new Set<() => void>();
let state: LiveState = 'closed';
export const emitLive: Listener = (type, data) => listeners.forEach(f => f(type, data));
export const setLiveState = (s: LiveState) => {
  state = s;
  subs.forEach(f => f());
};
export const useLiveState = () =>
  useSyncExternalStore(
    f => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => state,
  );
export function useLive(f: Listener) {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    const l: Listener = (a, b) => ref.current(a, b);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
}
