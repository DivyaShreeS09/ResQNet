import React, { useEffect, useState } from 'react';
import { t } from './i18n';

/** Addresses look like /app/<workspace>/<tab>, so the back button, reload and shared links all work. */
export const go = (to: string) => {
  window.history.pushState(null, '', to);
  window.dispatchEvent(new PopStateEvent('popstate'));
};
export function usePath(): string[] {
  const [p, set] = useState(window.location.pathname);
  useEffect(() => {
    const f = () => set(window.location.pathname);
    window.addEventListener('popstate', f);
    return () => window.removeEventListener('popstate', f);
  }, []);
  return p.split('/').filter(Boolean);
}
export type TabDef = [key: string, label: string, content: () => React.ReactNode, allowed?: boolean];
/** A workspace made of tabs. Tabs the person cannot use are left out; the server checks every request again. */
export function Tabs({ base, label, tabs }: { base: string; label: string; tabs: TabDef[] }) {
  const path = usePath();
  const open = tabs.filter(x => x[3] !== false);
  const cur = open.find(x => x[0] === path[2]) ?? open[0];
  if (!cur) return <p className="text-sm">{t('Nothing here is available to your account.')}</p>;
  const move = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (n === null) return;
    e.preventDefault();
    const next = open[(n + open.length) % open.length];
    go(`/app/${base}/${next[0]}`);
    requestAnimationFrame(() => document.getElementById(`t-${base}-${next[0]}`)?.focus());
  };
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-op-border">
        {open.map(([k, l], i) => (
          <button
            key={k}
            role="tab"
            id={`t-${base}-${k}`}
            aria-selected={k === cur[0]}
            aria-controls={`p-${base}`}
            tabIndex={k === cur[0] ? 0 : -1}
            onKeyDown={e => move(e, i)}
            onClick={() => go(`/app/${base}/${k}`)}
            className={`-mb-px shrink-0 rounded-t-md border-b-2 px-3.5 py-2.5 text-sm -outline-offset-2 ${k === cur[0] ? 'border-brand bg-brand/8 font-semibold text-text' : 'border-transparent text-text-muted hover:text-text'}`}
          >
            {l}
          </button>
        ))}
      </div>
      <div
        className="page-in"
        role="tabpanel"
        id={`p-${base}`}
        aria-labelledby={`t-${base}-${cur[0]}`}
        key={cur[0]}
      >
        {cur[2]()}
      </div>
    </div>
  );
}
