import { useSyncExternalStore } from 'react';

/** Choices kept on this device only. */
export interface Prefs {
  live: boolean;
  everySeconds: 0 | 15 | 60 | 300;
  useModel: boolean;
}
const KEY = 'resqnet-prefs';
const subs = new Set<() => void>();
let prefs: Prefs = { live: true, everySeconds: 60, useModel: true };
try {
  prefs = { ...prefs, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
} catch {
  /* start with the defaults */
}
export const setPrefs = (p: Partial<Prefs>) => {
  prefs = { ...prefs, ...p };
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* applies until reload */
  }
  subs.forEach(f => f());
};
export const usePrefs = () =>
  useSyncExternalStore(
    f => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => prefs,
  );
