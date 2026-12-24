import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { Bell, Bot, BriefcaseMedical, Cpu, Database, House, Landmark, LayoutDashboard, LogOut, Map as MapIcon, MessageSquare, Mountain, Phone, Radio, RefreshCw, Satellite, Settings, ShieldAlert, SlidersHorizontal, TriangleAlert, Truck, User, Waves, Zap } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { nice, t, when } from '../lib/i18n';
import { go, Tabs, usePath } from '../lib/router';
import { emitLive, setLiveState, useLive, useLiveState } from '../lib/live';
import { openStream } from '../lib/sse';
import { useGet, useListing } from '../lib/useApi';
import { usePrefs } from '../lib/prefs';
import { NonOfficialNotice } from '../components/Provenance';
import { Brand, LangButton, ThemeSelect } from '../components/Chrome';
import { btn, primary } from '../components/ui';
import HomePanel, { type Summary } from './panels/HomePanel';
import MapPanel from './panels/MapPanel';
import ReportForm from './panels/ReportForm';
import CitizenPortal from './panels/CitizenPortal';
import AuthPanel, { AccountPanel } from './panels/AuthPanel';
import { MyReports, TriageQueue } from './panels/ReportsPanel';
import IncidentsPanel, { type Incident } from './panels/IncidentsPanel';
import { FacilitiesPanel, NotificationsPanel, ResourcesPanel } from './panels/OpsPanels';
import FleetPanel from './panels/FleetPanel';
import CarePanel from './panels/CarePanel';
import CascadePanel from './panels/CascadePanel';
import AuthorityPanel from './panels/AuthorityPanel';
import SimulationPanel, { KnowledgeBase } from './panels/SimulationPanel';
import SensorsPanel from './panels/SensorsPanel';
import SettingsPanel from './panels/SettingsPanel';
import AdminPanel, { AuditPanel } from './panels/AdminPanel';
import { PublicCoverage, AdminDataQuality } from './panels/DataCoverage';
import { Assistant, Climate, Events, IntelNote, Model, Overview, Records, SatelliteStudies } from './panels/IntelPanel';
import BriefPanel from './panels/BriefPanel';
import HydrologyPanel from './panels/HydrologyPanel';
const TwinPanel = lazy(() => import('./panels/TwinPanel'));   // the 3D library is only downloaded when this page is opened

type Space = { key: string; label: string; icon: typeof User; show: boolean; page: () => React.ReactNode; badge?: number; staff?: boolean };
/** Workspaces are shown from server-reported permissions for convenience only; every call is authorised again by the server. */
export default function DashboardApp({ entered }: { entered: boolean }) {
  const { me, may, signOut, config, loading, configError, token, asCitizen, setAsCitizen, isStaff } = useAuth(); const path = usePath(); const here = path[1] ?? 'home'; const main = useRef<HTMLElement>(null); const first = useRef(!entered);
  const prefs = usePrefs(), live = useLiveState(); const [tick, setTick] = useState(0); const [bell, setBell] = useState(false); const [seen, setSeen] = useState<string[]>([]);
  const intel = may('intel.read'), hydro = may('hydrology.validation.read'), drills = may('simulation.access') && Boolean(config?.features.simulation), figures = may('incidents.read') || may('reports.read') || may('resources.read') || may('facilities.read_detail');
  useEffect(() => (me && prefs.live ? openStream('/events/private', token, emitLive, setLiveState) : undefined), [me?.id, prefs.live]); // eslint-disable-line react-hooks/exhaustive-deps
  useLive(() => setTick(n => n + 1));
  useEffect(() => { if (!prefs.everySeconds) return; const i = setInterval(() => { if (!document.hidden) setTick(n => n + 1); }, prefs.everySeconds * 1000); return () => clearInterval(i); }, [prefs.everySeconds]);
  const fresh = useGet<{ data: Summary }>(figures ? `/incidents/summary?v=${tick}` : null).value?.data; const kept = useRef<Summary | undefined>(undefined); if (fresh) kept.current = fresh; const sum = figures ? kept.current : undefined;   // keep the last figures while new ones load
  const alerts = useListing<{ id: string; event: string | null; headline: string | null; sender: string; sentAt: string }>('/alerts/active', [tick]).value?.data ?? []; const critical = useListing<Incident>(may('incidents.read') ? '/incidents' : null, [tick]).value?.data.filter(i => i.priority === 'critical' && i.status !== 'closed') ?? [];
  const posts = useListing<{ id: string; title: string; createdAt: string }>(may('notifications.read') ? '/notifications' : null, [tick]).value?.data ?? [];
  const news: { id: string; kind: string; title: string; at: string; to: string }[] = [...alerts.map(a => ({ id: `a${a.id}`, kind: t('Official alert'), title: `${a.event ?? ''}: ${a.headline ?? ''}`, at: a.sentAt, to: '/app/map' })), ...critical.map(i => ({ id: `i${i.id}`, kind: t('Critical incident'), title: `#${i.number} ${i.title}`, at: i.createdAt, to: `/app/operations/incidents?id=${i.id}` })), ...posts.slice(0, 5).map(n => ({ id: `n${n.id}`, kind: t('Notification'), title: n.title, at: n.createdAt, to: '/app/operations/notifications' }))];
  const unseen = news.filter(n => !seen.includes(n.id)), top = unseen.find(n => !n.id.startsWith('n')); const open = sum ? Object.values(sum.openByPriority).reduce((a, b) => a + b, 0) : 0;
  const openly = (x: React.ReactNode) => <div className="space-y-4" data-testid="intel-panel"><IntelNote />{x}</div>;   // openly licensed, so a public demonstration shows it too
  const note = (x: React.ReactNode) => config?.demo ? <p className="max-w-prose" data-testid="demo-no-data">{t('This page needs past records and analysis files. They are not part of this public demonstration, so nothing is shown. An installed copy of ResQNet can hold them.')}</p> : openly(x);
  const command: Space[] = [
    { key: 'home', label: t('Dashboard'), icon: LayoutDashboard, show: true, page: () => <HomePanel sum={sum} tick={tick} /> },
    { key: 'cascading', label: t('Cascading AI'), icon: Zap, show: drills, staff: true, page: () => <CascadePanel /> },
    { key: 'operations', label: t('Incidents'), icon: ShieldAlert, show: may('incidents.read') || may('reports.read') || may('notifications.read'), staff: true, badge: open, page: () => <Tabs base="operations" label={t('Incidents')} tabs={[['incidents', t('Incident list'), () => <IncidentsPanel />, may('incidents.read')], ['reports', t('Reports queue'), () => <TriageQueue />, may('reports.read')], ['notifications', t('Notifications'), () => <NotificationsPanel />, may('notifications.read')]]} /> },
    { key: 'map', label: t('Map View'), icon: MapIcon, show: true, page: () => <MapPanel /> },
    { key: 'resources', label: t('Resources'), icon: Truck, show: may('resources.read') || may('facilities.read_detail'), staff: true, page: () => <Tabs base="resources" label={t('Resources')} tabs={[['fleet', t('Fleet and supplies'), () => <FleetPanel />, may('resources.read')], ['inventory', t('Inventory'), () => <ResourcesPanel />, may('resources.read')], ['centres', t('Relief centres and facilities'), () => <FacilitiesPanel />, may('facilities.read_detail')]]} /> },
    { key: 'shelters', label: t('Shelters'), icon: House, show: true, page: () => <CarePanel kind="shelter" /> },
    { key: 'hospitals', label: t('Hospitals'), icon: BriefcaseMedical, show: true, page: () => <CarePanel kind="hospital" /> },
    { key: 'authority', label: t('Authority HQ'), icon: Cpu, show: may('ai.use'), staff: true, badge: sum?.unassigned, page: () => <AuthorityPanel /> },
    { key: 'simulation', label: t('Simulations'), icon: SlidersHorizontal, show: drills, staff: true, page: () => <Tabs base="simulation" label={t('Simulations')} tabs={[['engine', t('Simulation engine'), () => <SimulationPanel />], ['knowledge', t('Decision knowledge base'), () => <KnowledgeBase />, intel]]} /> },
    { key: 'report', label: t('Reports'), icon: MessageSquare, show: true, page: () => <Tabs base="report" label={t('Reports')} tabs={[['new', t('Citizen portal'), () => <CitizenPortal />], ['mine', t('My reports'), () => <MyReports />, Boolean(me)]]} /> },
    { key: 'settings', label: t('Settings'), icon: Settings, show: true, page: () => <SettingsPanel /> },
  ];
  const research: Space[] = [
    { key: 'twin', label: t('3D digital twin'), icon: Mountain, show: true, page: () => <Suspense fallback={<p role="status">{t('Loading the 3D view…')}</p>}><TwinPanel /></Suspense> },
    { key: 'analytics', label: t('Sensors and analytics'), icon: Radio, show: true, page: () => <SensorsPanel /> },
    { key: 'history', label: t('Hydrology and history'), icon: Waves, show: intel || hydro, staff: true, page: () => <Tabs base="history" label={t('Hydrology and history')} tabs={[['events', t('Past events'), () => openly(<Events />), intel], ['hydrology', t('River and rain gauges'), () => <HydrologyPanel />, hydro], ['records', t('Hazard records'), () => note(<Records />), intel], ['climate', t('Heat and rain'), () => openly(<Climate />), intel]]} /> },
    { key: 'satellite', label: t('Satellite'), icon: Satellite, show: intel, staff: true, page: () => <Tabs base="satellite" label={t('Satellite')} tabs={[['studies', t('Water from space'), () => openly(<SatelliteStudies />)], ['model', t('Model study'), () => note(<Model />)]]} /> },
    { key: 'assistant', label: t('Assistant'), icon: Bot, show: may('ai.use'), staff: true, page: () => <Tabs base="assistant" label={t('Assistant')} tabs={[['ask', t('Ask the evidence'), () => note(<Assistant />), intel], ['brief', t('Incident summary'), () => <BriefPanel />]]} /> },
    { key: 'data', label: t('Data and administration'), icon: Database, show: true, page: () => <Tabs base="data" label={t('Data and administration')} tabs={[['coverage', t('Data coverage'), () => <PublicCoverage />], ['hazards', t('Hazard register'), () => note(<Overview />), intel], ['quality', t('Data quality'), () => <AdminDataQuality />, may('datasources.manage')], ['admin', t('People and areas'), () => <AdminPanel />, may('users.manage')], ['audit', t('Audit history'), () => <AuditPanel />, may('audit.read')]]} /> },
    { key: 'account', label: me ? t('Account') : t('Sign in'), icon: User, show: true, page: () => (me ? <AccountPanel /> : <AuthPanel />) },
  ];
  const all = [...command, ...research]; const cur = all.find(s => s.key === here && s.show), hidden = all.find(s => s.key === here && !s.show); const title = cur?.label ?? t('Page not available'), staffView = isStaff && !asCitizen;
  useEffect(() => { document.title = `${title} · ResQNet`; }, [title]);
  useEffect(() => {   // a new page starts at its top, for the eye and for a screen reader; the first load keeps the browser's own focus
    document.querySelector('nav [aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); setBell(false);
    if (first.current) { first.current = false; return; } window.scrollTo(0, 0); main.current?.focus({ preventScroll: true });
  }, [here]);
  const item = (s: Space) => <button key={s.key} onClick={() => go(s.key === 'home' ? '/app' : `/app/${s.key}`)} aria-current={here === s.key ? 'page' : undefined} className={`micro flex min-h-9 shrink-0 items-center gap-3 px-3 text-left text-xs! font-bold tracking-wide! -outline-offset-2 lg:min-h-8 ${here === s.key ? 'bg-brand text-ink' : 'text-text-muted hover:bg-surface-2 hover:text-text'}`}><s.icon size={16} aria-hidden className="shrink-0" /><span className="grow">{s.label}</span>{Boolean(s.badge) && <span aria-label={s.key === 'authority' ? t('{0} open with nobody assigned', [s.badge]) : t('{0} open', [s.badge])} className={`border px-1.5 text-[11px] ${here === s.key ? 'border-ink/50' : 'border-brand/60 text-brand'}`}>{s.badge}</span>}</button>;
  const Light = ({ on, children }: { on: boolean | null; children: React.ReactNode }) => <span className={`flex items-center gap-1.5 ${on ? 'text-safe' : on === null ? 'text-text-muted' : 'text-warning'}`}><span aria-hidden className={`h-1.5 w-1.5 rounded-full ${on ? 'bg-safe' : on === null ? 'bg-text-muted' : 'bg-warning'}`} />{children}</span>;
  const ai = config?.features.ai;
  return (
    <div className="min-h-screen bg-bg text-text lg:flex">
      <a href="#main" onClick={e => { e.preventDefault(); main.current?.focus(); }} className="sr-only z-[2000] bg-brand px-4 py-2 font-semibold text-ink focus:not-sr-only focus:fixed focus:left-2 focus:top-2">{t('Skip to the content')}</a>
      <div className="sticky top-0 z-[1100] border-op-border bg-surface lg:flex lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:border-r">
        <button onClick={() => go('/')} className="flex w-full items-center px-4 py-3 lg:border-b lg:border-op-border lg:py-5"><Brand /><span className="sr-only">{t('ResQNet, about this project')}</span></button>
        <nav aria-label={t('Sections')} className="flex gap-1 overflow-x-auto border-y border-op-border p-1.5 [scrollbar-width:thin] lg:min-h-0 lg:grow lg:flex-col lg:overflow-y-auto lg:border-0 lg:p-3">{command.filter(s => s.show).map(item)}<p className="micro hidden px-3 pb-1 pt-4 text-[10px]! text-text-muted lg:block">{t('Research and records')}</p>{research.filter(s => s.show).map(item)}</nav>
        <section aria-label={t('System status')} className="hidden lg:block"><dl className="micro space-y-1.5 border-t border-op-border p-4 text-[10px]! text-text-muted"><div className="flex justify-between"><dt>{t('System status')}</dt><dd><Light on={!configError && Boolean(config)}>{configError ? t('No connection') : config ? t('Server answers') : t('Loading…')}</Light></dd></div><div className="flex justify-between"><dt>{t('Updates')}</dt><dd><Light on={me && prefs.live ? live === 'open' : null}>{!me ? t('After sign-in') : !prefs.live ? t('Switched off') : live === 'open' ? t('Connected') : t('Connecting')}</Light></dd></div></dl></section>
      </div>
      <div className="flex min-w-0 grow flex-col">
        <aside aria-label={t('Access mode')} className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-op-border px-4 py-1.5 text-xs lg:px-6 ${staffView ? 'bg-surface' : 'bg-info/15'}`}><p className="flex grow basis-72 items-center gap-2">{staffView ? <Landmark size={14} aria-hidden className="shrink-0 text-brand" /> : <User size={14} aria-hidden className="shrink-0 text-brand" />}<span><b className="micro">{staffView ? t('Authority mode:') : t('Citizen view:')}</b> {staffView ? t('You see what your verified role allows.') : t('Public map, relief centres and reporting.')}</span></p>
          <p>{t('Research build. Not an official emergency service.')} <b>{t('Emergency: call 112')}</b></p>
          {isStaff ? <button className={`${btn} min-h-8! py-0.5!`} onClick={() => { setAsCitizen(!asCitizen); go('/app'); }}>{asCitizen ? t('Switch back to authority view') : t('Switch to citizen view')}</button> : !me && <button className={`${btn} min-h-8! py-0.5!`} onClick={() => go('/app/account')}>{t('Authority sign-in')}</button>}</aside>
        {top && <section aria-label={t('Most urgent notice')} className="flex flex-wrap items-center gap-3 border-b border-brand bg-surface px-4 py-2.5 lg:px-6"><ShieldAlert size={20} aria-hidden className="shrink-0 text-critical" /><p className="grow basis-64"><span className="micro mr-2 border border-critical px-1.5 py-0.5 text-critical">{top.kind}</span><span className="font-mono text-xs text-text-muted">{when(top.at)}</span><button className="block text-left text-sm font-bold hover:underline" onClick={() => go(top.to)}>{top.title}</button></p><button className={primary} onClick={() => setSeen([...seen, top.id])}>{t('Acknowledge')}</button></section>}
        <header className="flex min-h-14 flex-wrap items-center gap-2 border-b border-op-border bg-surface px-4 py-2 lg:px-6">
          {critical.length > 0 && <button onClick={() => go('/app/operations/incidents')} className="hidden min-h-9 items-center gap-2 border border-critical/70 md:flex bg-critical/10 px-3 text-xs"><TriangleAlert size={14} aria-hidden className="text-critical" /><b className="micro text-critical">{critical.length === 1 ? t('1 critical incident open') : t('{0} critical incidents open', [critical.length])}</b></button>}
          <div className="ml-auto flex flex-wrap items-center gap-2 text-sm"><LangButton /><ThemeSelect />
            <button className={btn} aria-label={t('Load the newest figures')} onClick={() => { setTick(tick + 1); emitLive('incident.refresh', null); }}><RefreshCw size={14} aria-hidden /></button>
            <span className="relative"><button className={btn} aria-expanded={bell} aria-controls="bell" aria-label={unseen.length ? t('Notices, {0} not seen', [unseen.length]) : t('Notices')} onClick={() => setBell(!bell)}><Bell size={14} aria-hidden />{unseen.length > 0 && <span aria-hidden className="absolute -right-1.5 -top-1.5 bg-brand px-1 text-[11px] font-bold leading-4 text-ink">{unseen.length}</span>}</button>
              {bell && <div id="bell" onKeyDown={e => e.key === 'Escape' && setBell(false)} className="absolute right-0 top-11 z-[1200] w-80 max-w-[85vw] border border-brand bg-surface p-3 shadow-lg">{news.length === 0 ? <p>{t('Nothing new. This does not mean there is no hazard.')}</p> : <ul className="max-h-80 space-y-2 overflow-y-auto">{news.map(n => <li key={n.id}><button className="w-full border border-op-border p-2 text-left text-xs hover:border-brand" onClick={() => { setSeen([...seen, n.id]); setBell(false); go(n.to); }}><b className="micro text-brand">{n.kind}</b><span className="block text-sm">{n.title}</span><span className="text-text-muted">{when(n.at)}</span></button></li>)}</ul>}{unseen.length > 0 && <button className="mt-2 text-xs underline" onClick={() => setSeen(news.map(n => n.id))}>{t('Mark all as seen')}</button>}</div>}</span>
            <span aria-hidden className="micro flex h-9 items-center bg-brand px-2 font-bold text-ink">{staffView ? 'GOV' : 'PUB'}</span>
            <span className="hidden max-w-64 truncate font-mono text-xs md:inline" title={me?.assignments.map(a => nice(a.roleKey)).join(', ')}>{me ? <><b>{me.displayName ?? me.email ?? me.id}</b> · {me.assignments.map(a => nice(a.roleKey)).join(', ') || t('citizen')}</> : t('Public visitor')}</span>
            {me && <button onClick={() => signOut()} className={`${btn} flex items-center gap-1.5`}><LogOut size={14} aria-hidden />{t('Sign out')}</button>}</div>
        </header>
        <main id="main" ref={main} tabIndex={-1} className={`min-w-0 grow outline-none ${here === 'map' ? '' : 'px-4 py-5 lg:px-6'}`}>
          <h1 className="sr-only">{title}</h1>
          {loading ? <p role="status" className="p-4">{t('Loading…')}</p> : configError ? <div className="p-4"><p role="alert" className="mb-4 border border-critical/50 bg-critical/10 p-3">{t('Could not reach the server: {0} No data is shown. You can still write a report; it is kept on this device until it can be sent.', [configError])}</p><ReportForm /></div>
            : cur ? <React.Fragment key={cur.key}>{cur.page()}</React.Fragment>
            : hidden?.staff && !me ? <section className="panel mx-auto mt-10 max-w-lg space-y-3 p-8 text-center"><ShieldAlert size={36} aria-hidden className="mx-auto text-critical" /><h2 className="text-lg font-bold">{t('Restricted command view')}</h2><p className="text-sm">{t('This page does not exist, or you need to sign in to open it.')} {t('Citizens can use the map, relief centres and reporting without an account.')}</p><p className="flex flex-wrap justify-center gap-2"><button className={primary} onClick={() => go('/app/account')}>{t('Authority sign-in')}</button><button className={btn} onClick={() => go('/app/report')}><Phone size={13} aria-hidden className="inline" /> {t('Citizen portal')}</button></p></section>
            : <p className="p-4 text-sm">{me ? t('This page does not exist, or your account cannot open it.') : t('This page does not exist, or you need to sign in to open it.')} <button className="underline" onClick={() => go('/app')}>{t('Go to the dashboard')}</button></p>}
        </main>
        <footer className="space-y-1 border-t border-op-border px-4 py-3 lg:px-6"><NonOfficialNotice text={config?.notice} /><p className="text-xs text-text-muted">{t('Names, records, source documents and AI answers are shown in the language they were written in.')}{ai === 'none' ? ` ${t('AI is switched off on this server.')}` : ''}</p></footer>
      </div>
    </div>
  );
}
