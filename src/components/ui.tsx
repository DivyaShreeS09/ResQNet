import React, { useEffect, useId, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Equal, FlaskConical, OctagonAlert, X } from 'lucide-react';
import { api } from '../lib/api';
import { nice, t } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { useListing } from '../lib/useApi';
import { RESEARCH_ONLY } from '../shared/simulation';

export const field = 'mt-1 block w-full text-sm';
export const btn =
  'min-h-9 border border-op-border bg-surface px-3 py-1.5 text-xs font-semibold hover:border-brand hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50';
export const primary =
  'min-h-10 rounded-md bg-brand px-4 py-2 text-[13px] font-semibold text-ink shadow-sm hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60';

/** The browser's own modal: it keeps focus inside, closes with Escape and gives focus back. */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const el = useRef<HTMLDialogElement>(null),
    id = useId();
  useEffect(() => {
    const d = el.current!;
    if (!d.open) d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={el}
      aria-labelledby={id}
      onClose={e => {
        if (e.target === el.current) onClose();
      }}
    >
      <div className="sticky top-0 z-10 flex items-center gap-3 border-b border-op-border bg-surface-2 px-5 py-3">
        <h1 id={id} className="grow text-base font-semibold">
          {title}
        </h1>
        <button autoFocus className={btn} onClick={() => el.current!.close()}>
          <X size={14} aria-hidden className="inline" /> {t('Close')}
        </button>
      </div>
      <div className="space-y-4 p-5">{children}</div>
    </dialog>
  );
}
/** A section that is read on request. Its content is loaded when it is first opened. */
export function Fold({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof X;
  title: string;
  children: React.ReactNode;
}) {
  const [seen, setSeen] = useState(false);
  return (
    <details className="group panel" onToggle={e => e.currentTarget.open && setSeen(true)}>
      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-5 py-3">
        <Icon size={17} aria-hidden className="shrink-0 text-brand" />
        <h2 className="grow text-[15px] font-semibold">{title}</h2>
        <ChevronDown size={16} aria-hidden className="group-open:rotate-180" />
      </summary>
      {seen && <div className="border-t border-op-border p-5">{children}</div>}
    </details>
  );
}
/** The square panel heading used across the command screens. */
export const Head = ({
  icon: Icon,
  title,
  id,
  children,
}: {
  icon: typeof X;
  title: string;
  id?: string;
  children?: React.ReactNode;
}) => (
  <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-op-border pb-3">
    <Icon size={17} aria-hidden className="shrink-0 text-brand" />
    <h2 id={id} className="text-[15px] font-semibold tracking-tight">
      {title}
    </h2>
    {children && <div className="ml-auto flex flex-wrap items-center gap-2">{children}</div>}
  </div>
);
/** Beside every single made-up record of the public demonstration, so that it is never read as a real one. */
export const Practice = () =>
  useAuth().config?.demo ? (
    <span className="inline-block whitespace-nowrap border border-warning/60 bg-warning/10 px-1.5 text-[11px] font-semibold text-warning">
      {t('Practice record')}
    </span>
  ) : null;
/** Stands where a number will be. A zero shown too early would be a false statement. */
export const Loading = () => (
  <span role="status" className="skeleton inline-block h-6 w-12 align-middle">
    <span className="sr-only">{t('Loading…')}</span>
  </span>
);
/** Marks everything that comes from a scenario, so it can never be read as a real situation. */
export const Hypothetical = ({ children, checked }: { children?: React.ReactNode; checked?: string }) => (
  <p role="note" className="flex items-start gap-2 border border-warning/50 bg-warning/10 px-3 py-2 text-sm">
    <FlaskConical size={16} aria-hidden className="mt-0.5 shrink-0 text-warning" />
    <span>
      <b className="micro text-warning">{t('Exercise')}</b>{' '}
      {children ??
        t(
          'Hypothetical scenario on real terrain and mapped places. Not a forecast and not a flood extent.',
        )}{' '}
      <b data-testid="research-only">{t(RESEARCH_ONLY)}</b>
      {checked && <> {checked}</>}
    </span>
  </p>
);
export const Range = ({
  label,
  unit,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (n: number) => void;
}) => (
  <label className="block text-sm">
    <span className="flex items-baseline justify-between gap-3">
      <span>{label}</span>
      <b className="font-mono tabular-nums text-brand">
        {value} {unit}
      </b>
    </span>
    <input
      type="range"
      className="mt-1 w-full"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={e => onChange(Number(e.target.value))}
    />
    <span aria-hidden className="flex justify-between font-mono text-[11px] text-text-muted">
      <span>{min}</span>
      <span>
        {max} {unit}
      </span>
    </span>
  </label>
);

export interface Area {
  id: string;
  name: string;
  level: string;
  parentId: string | null;
}
/** Areas in which the signed-in person holds a permission, including the areas below them. */
function useMyAreas(perm: string): Area[] {
  const { me } = useAuth();
  const all = useListing<Area>('/areas').value?.data ?? [];
  const mine = new Set(
    (me?.assignments ?? []).filter(a => a.permissions?.includes(perm) && a.areaId).map(a => a.areaId!),
  );
  const by = new Map(all.map(a => [a.id, a]));
  const covered = (a?: Area): boolean =>
    Boolean(a) && (mine.has(a!.id) || covered(by.get(a!.parentId ?? '')));
  return all.filter(covered);
}
export function AreaSelect({
  perm,
  value,
  onChange,
  label = t('Area'),
}: {
  perm: string;
  value: string;
  onChange: (id: string) => void;
  label?: string;
}) {
  const areas = useMyAreas(perm);
  return (
    <label className="block text-sm">
      {label}
      <select required className={field} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">{t('Choose…')}</option>
        {areas.map(a => (
          <option key={a.id} value={a.id}>
            {a.name} ({nice(a.level)})
          </option>
        ))}
      </select>
    </label>
  );
}
/** Runs a change, blocks double clicks and shows the server's own reason when it fails. */
export function useAction(after?: () => unknown) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (f: () => Promise<unknown>, done?: string) => {
    if (busy) return false;
    setBusy(true);
    setMsg(null);
    try {
      await f();
      await after?.();
      if (done) setMsg({ ok: true, text: done });
      return true;
    } catch (e) {
      setMsg({ ok: false, text: (e as Error).message });
      return false;
    } finally {
      setBusy(false);
    }
  };
  return {
    busy,
    run,
    note: msg && (
      <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? '' : 'text-critical'}`}>
        {msg.text}
      </p>
    ),
  };
}
/** Working a scenario out stores nothing; this button is how a person keeps one. */
export function SaveRun({ kind, params }: { kind: 'studio' | 'cascade' | 'cyclone'; params: object }) {
  const a = useAction();
  return (
    <>
      <button
        className={btn}
        disabled={a.busy}
        onClick={() =>
          void a.run(
            () => api('/simulation/run', { method: 'POST', body: { kind, params, save: true } }),
            t('Saved.'),
          )
        }
      >
        {t('Save this scenario')}
      </button>
      {a.note}
    </>
  );
}
const PRI: Record<string, string> = {
  critical: 'border-critical text-critical',
  high: 'border-warning text-warning',
  medium: 'border-info text-info',
  low: 'border-op-border text-text-muted',
};
const PRI_ICON = { critical: OctagonAlert, high: ArrowUp, medium: Equal, low: ArrowDown } as Record<
  string,
  typeof ArrowUp
>;
/** Shape and word carry the meaning; colour only repeats it. */
export const Priority = ({ p }: { p: string }) => {
  const Icon = PRI_ICON[p];
  return (
    <span
      className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-xs font-semibold ${PRI[p] ?? ''}`}
    >
      {Icon && <Icon size={12} aria-hidden />}
      {nice(p)}
    </span>
  );
};
