import React from 'react';
import { ArrowRight, ExternalLink, PhoneCall } from 'lucide-react';
import L from 'leaflet';
import { nice, t } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { go } from '../../lib/router';
import { useGet, useListing, Status } from '../../lib/useApi';
import LocalMap from '../../components/LocalMap';
import { incidentMarker } from '../../lib/localMap';
import { btn, primary, Priority } from '../../components/ui';
import { HAZARDS } from '../../shared/hazards';
import { PRIORITIES } from '../../shared/incidents';
import type { Incident } from './IncidentsPanel';

interface Summary { openByPriority: Record<string, number>; unassigned: number; mine: number; reportsWaiting: number; inventory: { records: number; units: number; allocated: number }; shelters: { records: number; withSpace: number; capacityUnknown: number } }
const HELD = { historical_analysis: 'Past records held', reference_only: 'Reference only', no_data: 'No data held' } as const;
/** One figure and where it leads. A row, not a card: the numbers line up and can be compared. */
const Figure = ({ value, label, to, warn }: { value: React.ReactNode; label: string; to: string; warn?: boolean }) =>
  <li><button onClick={() => go(to)} className="group flex w-full items-baseline gap-3 px-3 py-2.5 text-left hover:bg-surface-2"><span className={`min-w-14 text-right text-2xl font-semibold tabular-nums ${warn ? 'text-warning' : ''}`}>{value}</span><span className="grow text-sm">{label}{warn && <b className="ml-1 text-xs text-warning">{t('needs attention')}</b>}</span><ArrowRight size={14} aria-hidden className="shrink-0 self-center text-text-muted group-hover:text-text" /></button></li>;
const BAR: Record<string, string> = { critical: 'bg-critical', high: 'bg-warning', medium: 'bg-info', low: 'bg-text-muted' };

/** The first page: where things are, then what is waiting. What it shows depends on the person's permissions; every number comes from the server. */
export default function HomePanel() {
  const { me, may, config } = useAuth(); const staff = may('incidents.read') || may('reports.read') || may('resources.read') || may('facilities.read_detail');
  const sum = useGet<{ data: Summary }>(staff ? '/incidents/summary' : null), s = sum.value?.data; const alerts = useListing<{ id: string; event: string | null; headline: string | null }>('/alerts/active');
  const incidents = useListing<Incident>(may('incidents.read') ? '/incidents' : null).value?.data.filter(i => i.status !== 'closed') ?? []; const reports = useListing<{ id: string; hazardType: string; lat: number; lng: number }>('/reports/public').value?.data ?? [];
  const pending = useListing<{ status: string }>(may('roles.verify') ? '/admin/assignments' : null).value?.data.filter(a => a.status === 'pending').length; const rev = useGet<{ counts: { status: string; n: number }[] }>(may('hydrology.validation.read') ? '/validation/hydrology/revisions' : null).value?.counts.filter(c => c.status === 'open').reduce((a, c) => a + c.n, 0);
  const open = s ? (Object.values(s.openByPriority) as number[]).reduce((a, b) => a + b, 0) : 0; const n = alerts.value?.data.length ?? 0; const placed = incidents.filter(i => i.lat != null);
  return <div className="space-y-7">
    <section className="flex flex-wrap items-center gap-3 border-l-4 border-critical bg-critical/10 px-4 py-3"><PhoneCall size={20} aria-hidden className="text-critical" /><p className="grow basis-64"><b>{t('In danger? Call 112.')}</b> {t('ResQNet does not send help. It stores reports for authorised staff to read.')}</p><button onClick={() => go('/app/report')} className={primary}>{t('Report an incident')}</button></section>
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <section aria-labelledby="hm-m"><div className="mb-2 flex flex-wrap items-baseline gap-x-3"><h2 id="hm-m" className="text-lg font-semibold">{staff ? t('Open incidents and verified reports') : t('Verified reports around Chennai')}</h2><button className="ml-auto text-sm underline" onClick={() => go('/app/map')}>{t('Open the full map')}</button></div>
        <LocalMap label={t('Map of open incidents and human-verified reports')} center={[13.06, 80.2]} zoom={11} chennai className="h-[22rem] xl:h-[36rem]" deps={[incidents.length, reports.length]} draw={g => {
          reports.forEach(r => L.circleMarker([r.lat, r.lng], { radius: 8, color: '#0a1b2d', weight: 1.5, fillColor: '#e0a63c', fillOpacity: 1 }).bindTooltip(t('{0}: report checked by a person, approximate place', [nice(r.hazardType)])).addTo(g));
          placed.forEach(i => incidentMarker(i, () => go(`/app/operations/incidents?id=${i.id}`)).addTo(g)); }} />
        {placed.length + reports.length === 0 && <p className="text-sm text-text-muted">{t('Nothing is placed on the map now. An empty map does not mean there is no hazard.')}</p>}</section>
      <div className="space-y-6">
        {staff && !s && <Status s={sum} what={t('your area\'s figures')} />}
        {s && <section aria-labelledby="hm-w"><h2 id="hm-w" className="mb-2 text-lg font-semibold">{t('Your area now')}</h2><div className="panel">
          {may('incidents.read') && <div className="border-b border-op-border p-3"><p className="text-sm"><b className="text-2xl tabular-nums">{open}</b> {open === 1 ? t('open incident') : t('open incidents')}</p>
            {open > 0 && <><div aria-hidden className="mt-2 flex h-2.5 gap-0.5 overflow-hidden rounded-sm">{[...PRIORITIES].reverse().filter(p => s.openByPriority[p]).map(p => <span key={p} className={BAR[p]} style={{ flexGrow: s.openByPriority[p] }} />)}</div><ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">{[...PRIORITIES].reverse().filter(p => s.openByPriority[p]).map(p => <li key={p} className="tabular-nums">{s.openByPriority[p]} <Priority p={p} /></li>)}</ul></>}</div>}
          <ul className="divide-y divide-op-border">
            {may('incidents.read') && <><Figure value={s.mine} label={t('assigned to you')} to="/app/operations/incidents" /><Figure value={s.unassigned} label={t('open with nobody assigned')} to="/app/operations/incidents" warn={s.unassigned > 0} /></>}
            {may('reports.read') && <Figure value={s.reportsWaiting} label={t('citizen reports nobody has read')} to="/app/operations/reports" warn={s.reportsWaiting > 0} />}
            {may('resources.read') && <Figure value={s.inventory.allocated.toLocaleString()} label={t('of {0} units set aside, from {1} stock records', [s.inventory.units.toLocaleString(), s.inventory.records])} to="/app/resources/inventory" />}
            {may('facilities.read_detail') && <Figure value={s.shelters.withSpace} label={s.shelters.capacityUnknown ? t('of {0} relief centres report free places; {1} have not reported', [s.shelters.records, s.shelters.capacityUnknown]) : t('of {0} relief centres report free places', [s.shelters.records])} to="/app/resources/centres" />}
            {pending !== undefined && <Figure value={pending} label={t('role requests to verify')} to="/app/data/admin" warn={pending > 0} />}{rev !== undefined && <Figure value={rev} label={t('gauge readings the publisher changed or withdrew')} to="/app/history/hydrology" warn={rev > 0} />}</ul></div></section>}
        <section aria-labelledby="hm-o"><h2 id="hm-o" className="mb-1 text-lg font-semibold">{t('Official alerts')}</h2>{n > 0 ? <ul className="list-disc pl-5 text-sm">{alerts.value!.data.map(a => <li key={a.id}>{a.event}: {a.headline} <button className="underline" onClick={() => go('/app/map')}>{t('details')}</button></li>)}</ul>
          : <><p className="text-sm">{alerts.error ? t('The alert list could not be loaded.') : t('No official alert feed is connected.')} {t('This does not mean there is no hazard. Follow TNSDMA, IMD and the national alert site.')}</p>
            <a href="https://sachet.ndma.gov.in/" target="_blank" rel="noreferrer" className={`${btn} mt-2 inline-flex items-center gap-1.5`}>{t('National alerts (SACHET, NDMA)')}<ExternalLink size={13} aria-hidden /><span className="sr-only">{t('(opens in a new tab)')}</span></a></>}</section>
        {!me && <p className="text-sm text-text-muted">{t('Staff see incidents, resources and analysis after')} <button className="underline" onClick={() => go('/app/account')}>{t('signing in')}</button>.</p>}
      </div></div>
    {!config?.demo && <section aria-labelledby="hm-h"><h2 id="hm-h" className="text-lg font-semibold">{t('What ResQNet knows, hazard by hazard')}</h2><p className="mb-3 text-sm text-text-muted">{t('Past records only. Nothing here is live and nothing is predicted.')}</p>
      <ul className="grid gap-x-8 border-t border-op-border text-sm md:grid-cols-2 2xl:grid-cols-3" data-testid="hazard-grid">{HAZARDS.map(h => { const held = h.status !== 'no_data'; return <li key={h.key} className="flex gap-3 border-b border-op-border py-2.5"><span aria-hidden className={`mt-1 h-3 w-3 shrink-0 rounded-full border-2 ${held ? 'border-brand bg-brand' : 'border-text-muted'}`} />
        <div><p><b>{t(h.name)}</b> <span className={held ? 'text-brand' : 'text-text-muted'}>{t(HELD[h.status])}</span></p>{h.analysis[0] && <p>{t(h.analysis[0])}</p>}<p className="text-xs text-text-muted">{t('Responsible: {0}', [t(h.authority)])}</p></div></li>; })}</ul></section>}
  </div>;
}
