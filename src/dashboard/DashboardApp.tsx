import React, { lazy, Suspense, useEffect, useRef } from 'react';
import { Activity, Bot, Boxes, Database, FileWarning, LayoutDashboard, LogOut, Map as MapIcon, Mountain, Satellite, User, Waves } from 'lucide-react';
import { useAuth } from '../lib/auth';
import { nice, t } from '../lib/i18n';
import { go, Tabs, usePath } from '../lib/router';
import { NonOfficialNotice } from '../components/Provenance';
import { Brand, LangButton, ThemeSelect } from '../components/Chrome';
import HomePanel from './panels/HomePanel';
import MapPanel from './panels/MapPanel';
import ReportForm from './panels/ReportForm';
import AuthPanel, { AccountPanel } from './panels/AuthPanel';
import { MyReports, TriageQueue } from './panels/ReportsPanel';
import IncidentsPanel from './panels/IncidentsPanel';
import { FacilitiesPanel, NotificationsPanel, ResourcesPanel } from './panels/OpsPanels';
import AdminPanel, { AuditPanel } from './panels/AdminPanel';
import { PublicCoverage, AdminDataQuality } from './panels/DataCoverage';
import { Assistant, Climate, Events, IntelNote, Model, Overview, Records, SatelliteStudies } from './panels/IntelPanel';
import BriefPanel from './panels/BriefPanel';
import HydrologyPanel from './panels/HydrologyPanel';
const TwinPanel = lazy(() => import('./panels/TwinPanel'));   // the 3D library is only downloaded when this page is opened

/** Workspaces are shown from server-reported permissions for convenience only; every call is authorised again by the server. */
export default function DashboardApp({ entered }: { entered: boolean }) {
  const { me, may, signOut, config, loading, configError } = useAuth(); const path = usePath(); const here = path[1] ?? 'home'; const main = useRef<HTMLElement>(null); const first = useRef(!entered);
  const intel = may('intel.read'), hydro = may('hydrology.validation.read');
  const note = (x: React.ReactNode) => config?.demo ? <p className="max-w-prose" data-testid="demo-no-data">{t('This page needs past records and analysis files. They are not part of this public demonstration, so nothing is shown. An installed copy of ResQNet can hold them.')}</p> : <div className="space-y-4" data-testid="intel-panel"><IntelNote />{x}</div>;
  const spaces: [string, string, typeof User, boolean, () => React.ReactNode][] = [
    ['home', t('Overview'), LayoutDashboard, true, () => <HomePanel />],
    ['map', t('Map'), MapIcon, true, () => <MapPanel />],
    ['report', t('Report an incident'), FileWarning, true, () => <Tabs base="report" label={t('Reports')} tabs={[['new', t('New report'), () => <ReportForm />], ['mine', t('My reports'), () => <MyReports />, Boolean(me)]]} />],
    ['operations', t('Operations'), Activity, may('incidents.read') || may('reports.read') || may('notifications.read'), () => <Tabs base="operations" label={t('Operations')} tabs={[
      ['incidents', t('Incidents'), () => <IncidentsPanel />, may('incidents.read')], ['reports', t('Reports queue'), () => <TriageQueue />, may('reports.read')], ['notifications', t('Notifications'), () => <NotificationsPanel />, may('notifications.read')]]} />],
    ['resources', t('Resources and relief'), Boxes, may('resources.read') || may('facilities.read_detail'), () => <Tabs base="resources" label={t('Resources and relief')} tabs={[['inventory', t('Inventory'), () => <ResourcesPanel />, may('resources.read')], ['centres', t('Relief centres and facilities'), () => <FacilitiesPanel />, may('facilities.read_detail')]]} />],
    ['twin', t('Digital twin'), Mountain, true, () => <Suspense fallback={<p role="status">{t('Loading the 3D view…')}</p>}><TwinPanel /></Suspense>],
    ['history', t('Hydrology and history'), Waves, intel || hydro, () => <Tabs base="history" label={t('Hydrology and history')} tabs={[['events', t('Past events'), () => note(<Events />), intel], ['hydrology', t('River and rain gauges'), () => <HydrologyPanel />, hydro], ['records', t('Hazard records'), () => note(<Records />), intel], ['climate', t('Heat and rain'), () => note(<Climate />), intel]]} />],
    ['satellite', t('Satellite'), Satellite, intel, () => <Tabs base="satellite" label={t('Satellite')} tabs={[['studies', t('Water from space'), () => note(<SatelliteStudies />)], ['model', t('Model study'), () => note(<Model />)]]} />],
    ['assistant', t('Assistant'), Bot, may('ai.use'), () => <Tabs base="assistant" label={t('Assistant')} tabs={[['ask', t('Ask the evidence'), () => note(<Assistant />), intel], ['brief', t('Incident summary'), () => <BriefPanel />]]} />],
    ['data', t('Data and administration'), Database, true, () => <Tabs base="data" label={t('Data and administration')} tabs={[['coverage', t('Data coverage'), () => <PublicCoverage />], ['hazards', t('Hazard register'), () => note(<Overview />), intel], ['quality', t('Data quality'), () => <AdminDataQuality />, may('datasources.manage')], ['admin', t('People and areas'), () => <AdminPanel />, may('users.manage')], ['audit', t('Audit history'), () => <AuditPanel />, may('audit.read')]]} />],
    ['account', me ? t('Account') : t('Sign in'), User, true, () => (me ? <AccountPanel /> : <AuthPanel />)],
  ];
  const shown = spaces.filter(s => s[3]); const cur = shown.find(s => s[0] === here); const title = cur?.[1] ?? t('Page not available');
  useEffect(() => { document.title = `${title} · ResQNet`; }, [title]);
  useEffect(() => {   // a new page starts at its top, for the eye and for a screen reader; the first load keeps the browser's own focus
    document.querySelector('nav [aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    if (first.current) { first.current = false; return; } window.scrollTo(0, 0); main.current?.focus({ preventScroll: true });
  }, [here]);
  return (
    <div className="flex min-h-screen flex-col bg-bg text-text">
      <a href="#main" onClick={e => { e.preventDefault(); main.current?.focus(); }} className="sr-only z-[2000] rounded bg-brand px-4 py-2 font-semibold text-ink focus:not-sr-only focus:fixed focus:left-2 focus:top-2">{t('Skip to the content')}</a>
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 bg-nav px-4 py-2 text-nav-text">
        <button onClick={() => go('/')} className="rounded text-white" aria-label={t('ResQNet, about this project')}><Brand /></button>
        <p className="order-last w-full text-xs sm:order-none sm:w-auto">{t('Research build. Not an official emergency service.')} <b className="text-white">{t('Emergency: call 112')}</b></p>
        <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
          {me && <span className="hidden max-w-72 truncate text-xs md:inline" title={me.assignments.map(a => nice(a.roleKey)).join(', ')}><b className="text-white">{me.displayName ?? me.email ?? me.id}</b> · {me.assignments.map(a => nice(a.roleKey)).join(', ') || t('citizen')}</span>}
          <LangButton /><ThemeSelect />
          {me && <button onClick={() => signOut()} className="flex min-h-9 items-center gap-1.5 rounded border border-white/30 px-2.5 text-white hover:bg-nav-active"><LogOut size={14} aria-hidden />{t('Sign out')}</button>}
        </div>
      </header>
      <div className="grow lg:flex">
        <nav aria-label={t('Sections')} className="sticky top-0 z-[1100] flex gap-1 overflow-x-auto border-t border-white/10 bg-nav p-1.5 text-nav-text [scrollbar-width:thin] lg:h-screen lg:w-60 lg:shrink-0 lg:flex-col lg:overflow-y-auto lg:p-2">
          {shown.map(([k, label, Icon]) => <button key={k} onClick={() => go(k === 'home' ? '/app' : `/app/${k}`)} aria-current={here === k ? 'page' : undefined} className={`flex min-h-10 shrink-0 items-center gap-2.5 rounded px-3 text-left text-sm -outline-offset-2 ${here === k ? 'bg-nav-active font-semibold text-white shadow-[inset_0_-3px_0_#45bdb6] lg:shadow-[inset_3px_0_0_#45bdb6]' : 'hover:bg-nav-active/60 hover:text-white'}`}><Icon size={17} aria-hidden className="shrink-0" />{label}</button>)}
        </nav>
        <main id="main" ref={main} tabIndex={-1} className="min-w-0 grow px-4 py-5 outline-none lg:px-6">
          <h1 className="sr-only">{title}</h1>
          {loading ? <p role="status">{t('Loading…')}</p> : configError ? <><p role="alert" className="mb-4 rounded border border-critical/50 bg-critical/10 p-3">{t('Could not reach the server: {0} No data is shown. You can still write a report; it is kept on this device until it can be sent.', [configError])}</p><ReportForm /></>
            : cur ? <React.Fragment key={cur[0]}>{cur[4]()}</React.Fragment> : <p className="text-sm">{me ? t('This page does not exist, or your account cannot open it.') : t('This page does not exist, or you need to sign in to open it.')} <button className="underline" onClick={() => go('/app')}>{t('Go to the overview')}</button></p>}
        </main>
      </div>
      <footer className="space-y-1 border-t border-op-border px-4 py-3 lg:pl-66"><NonOfficialNotice text={config?.notice} /><p className="text-xs text-text-muted">{t('Names, records, source documents and AI answers are shown in the language they were written in.')}</p></footer>
    </div>
  );
}
