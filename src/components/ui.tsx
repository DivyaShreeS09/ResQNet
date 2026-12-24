import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Equal, OctagonAlert } from 'lucide-react';
import { nice, t } from '../lib/i18n';
import { useAuth } from '../lib/auth';
import { useListing } from '../lib/useApi';

export const field = 'mt-1 block w-full text-sm';
export const btn = 'min-h-9 rounded border border-op-border bg-surface px-3 py-1.5 text-sm font-medium hover:border-brand hover:bg-surface-2 disabled:cursor-not-allowed disabled:opacity-50';
export const primary = 'min-h-10 rounded bg-brand px-4 py-2 text-sm font-semibold text-ink hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60';

export interface Area { id: string; name: string; level: string; parentId: string | null }
/** Areas in which the signed-in person holds a permission, including the areas below them. */
export function useMyAreas(perm: string): Area[] {
  const { me } = useAuth(); const all = useListing<Area>('/areas').value?.data ?? []; const mine = new Set((me?.assignments ?? []).filter(a => a.permissions?.includes(perm) && a.areaId).map(a => a.areaId!));
  const by = new Map(all.map(a => [a.id, a])); const covered = (a?: Area): boolean => Boolean(a) && (mine.has(a!.id) || covered(by.get(a!.parentId ?? '')));
  return all.filter(covered);
}
export function AreaSelect({ perm, value, onChange, label = t('Area') }: { perm: string; value: string; onChange: (id: string) => void; label?: string }) {
  const areas = useMyAreas(perm);
  return <label className="block text-sm">{label}<select required className={field} value={value} onChange={e => onChange(e.target.value)}><option value="">{t('Choose…')}</option>{areas.map(a => <option key={a.id} value={a.id}>{a.name} ({nice(a.level)})</option>)}</select></label>;
}
/** Runs a change, blocks double clicks and shows the server's own reason when it fails. */
export function useAction(after?: () => unknown) {
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (f: () => Promise<unknown>, done?: string) => { if (busy) return false; setBusy(true); setMsg(null); try { await f(); await after?.(); if (done) setMsg({ ok: true, text: done }); return true; } catch (e) { setMsg({ ok: false, text: (e as Error).message }); return false; } finally { setBusy(false); } };
  return { busy, run, note: msg && <p role={msg.ok ? 'status' : 'alert'} className={`text-sm ${msg.ok ? '' : 'text-critical'}`}>{msg.text}</p> };
}
const PRI: Record<string, string> = { critical: 'border-critical text-critical', high: 'border-warning text-warning', medium: 'border-info text-info', low: 'border-op-border text-text-muted' };
const PRI_ICON = { critical: OctagonAlert, high: ArrowUp, medium: Equal, low: ArrowDown } as Record<string, typeof ArrowUp>;
/** Shape and word carry the meaning; colour only repeats it. */
export const Priority = ({ p }: { p: string }) => { const Icon = PRI_ICON[p]; return <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-xs font-semibold ${PRI[p] ?? ''}`}>{Icon && <Icon size={12} aria-hidden />}{nice(p)}</span>; };
