import React from 'react';
import { LANGS, setLang, t, useLang } from '../lib/i18n';
import { setTheme, useTheme, type Theme } from '../lib/theme';

/** Controls shared by the landing page and the application header. Both sit on navy in either colour mode. */
export const Brand = () => <span className="flex items-center gap-2 text-lg font-bold"><img src="/icon.svg" alt="" width={26} height={26} className="rounded ring-1 ring-white/25" />ResQNet</span>;
export function LangButton() {
  const other = useLang() === 'en' ? 'ta' : 'en';   // named in its own language, so the person who needs it can read it
  return <button lang={other} onClick={() => void setLang(other)} className="min-h-9 rounded border border-white/30 px-2.5 text-sm text-white hover:bg-nav-active">{LANGS[other]}</button>;
}
export function ThemeSelect() {
  const theme = useTheme(); const names: Record<Theme, string> = { system: t('Auto'), light: t('Light'), dark: t('Dark') };
  return <select aria-label={t('Colours')} value={theme} onChange={e => setTheme(e.target.value as Theme)} className="border-white/30! bg-nav! text-sm text-white!">{(Object.keys(names) as Theme[]).map(k => <option key={k} value={k}>{names[k]}</option>)}</select>;
}
