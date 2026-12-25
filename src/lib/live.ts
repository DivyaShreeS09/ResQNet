import { useEffect, useRef, useSyncExternalStore } from 'react';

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
