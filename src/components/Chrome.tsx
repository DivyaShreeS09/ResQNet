import React from 'react';
import { Activity, Waves } from 'lucide-react';
import { LANGS, setLang, t, useLang } from '../lib/i18n';
import { setTheme, useTheme, type Theme } from '../lib/theme';

/** The original marks: a wave in a square on the landing page, a pulse in a turned square in the console. */
export const LandingBrand = () => <span className="flex items-center gap-2.5 text-sm font-bold uppercase tracking-tight"><span aria-hidden className="flex h-6 w-6 items-center justify-center border border-brand text-brand"><Waves size={14} /></span><span>ResQNet<span className="text-brand"> AI</span></span></span>;
export const Brand = () => <span className="flex items-center gap-4"><span aria-hidden className="ml-1 flex h-8 w-8 shrink-0 rotate-45 items-center justify-center bg-brand"><Activity size={17} className="-rotate-45 text-ink" /></span><span className="text-left leading-tight"><span className="block text-[17px] font-bold tracking-tight">RESQ<span className="text-brand">NET</span></span><span className="micro block text-[10px]! text-text-muted">{t('AI Emergency Command')}</span></span></span>;
const tool = 'min-h-9 border border-op-border bg-surface px-2.5 text-xs font-medium hover:border-brand';
export function LangButton() {
  const other = useLang() === 'en' ? 'ta' : 'en';   // named in its own language, so the person who needs it can read it
  return <button lang={other} onClick={() => void setLang(other)} className={tool}>{LANGS[other]}</button>;
}
export function ThemeSelect() {
  const theme = useTheme(); const names: Record<Theme, string> = { system: t('Auto'), light: t('Light'), dark: t('Dark') };
  return <select aria-label={t('Colours')} value={theme} onChange={e => setTheme(e.target.value as Theme)} className="border-op-border! text-xs">{(Object.keys(names) as Theme[]).map(k => <option key={k} value={k}>{names[k]}</option>)}</select>;
}
