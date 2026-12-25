import { useSyncExternalStore } from 'react';

export type Theme = 'system' | 'light' | 'dark';
const KEY = 'resqnet-theme';
const media = matchMedia('(prefers-color-scheme: dark)');
const subs = new Set<() => void>();
let theme: Theme = 'system';
try {
  const x = localStorage.getItem(KEY);
  if (x === 'light' || x === 'dark') theme = x;
} catch {
  /* follow the system */
}
/** Canvas maps cannot read CSS colours, so they ask here. */
export const isDark = () => theme === 'dark' || (theme === 'system' && media.matches);
const apply = () => {
  document.documentElement.dataset.mode = isDark() ? 'dark' : 'light';
  document.documentElement.style.colorScheme = theme === 'system' ? 'light dark' : theme;
  subs.forEach(f => f());
};
apply();
media.addEventListener('change', apply);
export const setTheme = (x: Theme) => {
  // Saved before the cross-fade starts, so a reload straight afterwards keeps the choice.
  theme = x;
  try {
    if (x === 'system') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, x);
  } catch {
    /* applies until reload */
  }
  if (document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches)
    document.startViewTransition(apply);
  else apply();
};
export const onTheme = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const useTheme = () => useSyncExternalStore(onTheme, () => theme);
export const useDark = () => useSyncExternalStore(onTheme, isDark);
