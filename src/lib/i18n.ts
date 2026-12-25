import { useSyncExternalStore } from 'react';

/**
 * Interface language. Text is looked up by its English wording, so English needs no file and a missing translation shows English, never a code.
 * Records, source documents, names and AI answers are not translated: they are shown as they were written.
 */
export type Lang = 'en' | 'ta';
export const LANGS: Record<Lang, string> = { en: 'English', ta: 'தமிழ்' };
const KEY = 'resqnet-lang';
let lang: Lang = 'en',
  words: Record<string, string> = {};
const subs = new Set<() => void>();
/** English wordings that had no translation while another language was on. Read by the browser tests. */
export const missing = new Set<string>();
(window as unknown as { untranslated: Set<string> }).untranslated = missing;

type Value = string | number | null | undefined | false;
export function t(en: string, v?: readonly unknown[]): string {
  if (lang !== 'en' && !words[en] && /\p{L}{2}/u.test(en)) missing.add(en);
  const s = (lang !== 'en' && words[en]) || en;
  return v
    ? s.replace(/\{(\d+)\}/g, (_, i) => {
        const x = v[+i] as Value;
        return x === null || x === undefined || x === false ? '' : String(x);
      })
    : s;
}
export async function setLang(l: Lang) {
  if (l === 'ta') words = (await import('./ta')).default; // downloaded only when chosen
  lang = l;
  document.documentElement.lang = l;
  try {
    localStorage.setItem(KEY, l);
  } catch {
    /* private browsing: applies until reload */
  }
  subs.forEach(f => f());
}
export function savedLang(): Lang {
  try {
    const l = localStorage.getItem(KEY);
    if (l === 'en' || l === 'ta') return l;
  } catch {
    /* use the browser's */
  }
  return navigator.language.startsWith('ta') ? 'ta' : 'en';
}
export const onLang = (f: () => void) => {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
};
export const useLang = () =>
  useSyncExternalStore(
    f => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => lang,
  );

/** A stored code such as `in_progress`, in the reader's language. */
export const nice = (s: string) => t(s.replace(/_/g, ' '));
export const when = (x: string | number) =>
  new Date(x).toLocaleString(lang === 'ta' ? 'ta-IN' : 'en-IN', { dateStyle: 'medium', timeStyle: 'short' });
