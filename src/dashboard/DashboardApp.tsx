import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Bell,
  Bot,
  BriefcaseMedical,
  CloudRain,
  Cpu,
  Database,
  House,
  Landmark,
  LayoutDashboard,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Map as MapIcon,
  MessageSquare,
  Mountain,
  Phone,
  Radio,
  RefreshCw,
  Satellite,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  TriangleAlert,
  Truck,
  User,
  Waves,
  Zap,
} from 'lucide-react';
import { useAuth } from '../lib/auth';
import { nice, t, when } from '../lib/i18n';
import { go, Tabs, usePath } from '../lib/router';
import { emitLive, setLiveState, useLive, useLiveState, openStream } from '../lib/live';
import { useGet, useListing } from '../lib/useApi';
import { usePrefs } from '../lib/prefs';
import { NonOfficialNotice } from '../components/Provenance';
import { LangButton, Logo, SpaceHead, ThemeSelect, type Art } from '../components/Chrome';
import GlobalSearch from '../components/GlobalSearch';
import { btn, primary } from '../components/ui';
import HomePanel, { type Summary } from './panels/HomePanel';
import MapPanel from './panels/MapPanel';
import ReportForm from './panels/ReportForm';
import CitizenPortal from './panels/CitizenPortal';
import AuthPanel, { AccountPanel } from './panels/AuthPanel';
import { MyReports, TriageQueue } from './panels/ReportsPanel';
import IncidentsPanel, { type Incident } from './panels/IncidentsPanel';
import RecoveryPanel from './panels/RecoveryPanel';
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
import {
  Assistant,
  Climate,
  Events,
  IntelNote,
  Model,
  Overview,
  Records,
  SatelliteStudies,
} from './panels/IntelPanel';
import BriefPanel from './panels/BriefPanel';
import Wait, { Guard } from '../components/Wait';
import ImportPanel from './panels/ImportPanel';
import HydrologyPanel from './panels/HydrologyPanel';
const TwinPanel = lazy(() => import('./panels/TwinPanel')); // the 3D library is only downloaded when this page is opened

type Space = {
  key: string;
  label: string;
  icon: typeof User;
  show: boolean;
  page: () => React.ReactNode;
  badge?: number;
  staff?: boolean;
  sub: string;
  art: Art;
  accent?: string;
};
const SIDE = 'resqnet-side';
const WeatherPanel = lazy(() => import('./panels/WeatherPanel')),
  SatellitePanel = lazy(() => import('./panels/SatellitePanel')),
  TimelinePanel = lazy(() => import('./panels/TimelinePanel')),
  AnalysisPanel = lazy(() => import('./panels/AnalysisPanel')),
  ReadyPanel = lazy(() => import('./panels/ReadyPanel')),
  ResponsePlanner = lazy(() => import('./panels/PlanningPanels').then(m => ({ default: m.ResponsePlanner }))),
  CyclonePath = lazy(() => import('./panels/PlanningPanels').then(m => ({ default: m.CyclonePath }))),
  Allocation = lazy(() => import('./panels/PlanningPanels').then(m => ({ default: m.Allocation })));
const Later = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<Wait what="page file" />}>{children}</Suspense>
);
/** Workspaces are shown from server-reported permissions for convenience only; every call is authorised again by the server. */
export default function DashboardApp({ entered }: { entered: boolean }) {
  const { me, may, signOut, config, loading, configError, token, asCitizen, setAsCitizen, isStaff } =
    useAuth();
  const path = usePath();
  const here = path[1] ?? 'home';
  const main = useRef<HTMLElement>(null);
  const first = useRef(!entered);
  const [slim, setSlim] = useState(() => {
    try {
      return localStorage.getItem(SIDE) === 'slim';
    } catch {
      return false;
    }
  });
  const fold = () => {
    setSlim(!slim);
    try {
      localStorage.setItem(SIDE, slim ? 'wide' : 'slim');
    } catch {
      /* applies until reload */
    }
  };
  const prefs = usePrefs(),
    live = useLiveState();
  const [tick, setTick] = useState(0);
  const [bell, setBell] = useState(false);
  const [seen, setSeen] = useState<string[]>([]);
  const intel = may('intel.read'),
    hydro = may('hydrology.validation.read'),
    drills = may('simulation.access') && Boolean(config?.features.simulation),
    figures =
      may('incidents.read') || may('reports.read') || may('resources.read') || may('facilities.read_detail');
  useEffect(
    () => (me && prefs.live ? openStream('/events/private', token, emitLive, setLiveState) : undefined),
    [me?.id, prefs.live],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  useLive(() => setTick(n => n + 1));
  useEffect(() => {
    if (!prefs.everySeconds) return;
    const i = setInterval(() => {
      if (!document.hidden) setTick(n => n + 1);
    }, prefs.everySeconds * 1000);
    return () => clearInterval(i);
  }, [prefs.everySeconds]);
  const fresh = useGet<{ data: Summary }>(figures ? `/incidents/summary?v=${tick}` : null).value?.data;
  const kept = useRef<Summary | undefined>(undefined);
  if (fresh) kept.current = fresh;
  const sum = figures ? kept.current : undefined; // keep the last figures while new ones load
  const alerts =
    useListing<{ id: string; event: string | null; headline: string | null; sender: string; sentAt: string }>(
      '/alerts/active',
      [tick],
    ).value?.data ?? [];
  const cases = useListing<Incident>(may('incidents.read') ? '/incidents' : null, [tick]).value?.data ?? [];
  const critical = cases.filter(i => i.priority === 'critical' && i.status !== 'closed');
  const posts =
    useListing<{ id: string; title: string; createdAt: string }>(
      may('notifications.read') ? '/notifications' : null,
      [tick],
    ).value?.data ?? [];
  const news: { id: string; kind: string; title: string; at: string; to: string }[] = [
    ...alerts.map(a => ({
      id: `a${a.id}`,
      kind: t('Official alert'),
      title: `${a.event ?? ''}: ${a.headline ?? ''}`,
      at: a.sentAt,
      to: '/app/map',
    })),
    ...critical.map(i => ({
      id: `i${i.id}`,
      kind: t('Critical incident'),
      title: `#${i.number} ${i.title}`,
      at: i.createdAt,
      to: `/app/operations/incidents?id=${i.id}`,
    })),
    ...posts.slice(0, 5).map(n => ({
      id: `n${n.id}`,
      kind: t('Notification'),
      title: n.title,
      at: n.createdAt,
      to: '/app/operations/notifications',
    })),
  ];
  const unseen = news.filter(n => !seen.includes(n.id)),
    top = unseen.find(n => !n.id.startsWith('n'));
  const open = sum ? Object.values(sum.openByPriority).reduce((a, b) => a + b, 0) : 0;
  const openly = (x: React.ReactNode) => (
    <div className="space-y-4" data-testid="intel-panel">
      <IntelNote />
      {x}
    </div>
  ); // openly licensed, so a public demonstration shows it too
  const note = (x: React.ReactNode) =>
    config?.demo ? (
      <p className="max-w-prose" data-testid="demo-no-data">
        {t(
          'This page needs past records and analysis files. They are not part of this public demonstration, so nothing is shown. An installed copy of ResQNet can hold them.',
        )}
      </p>
    ) : (
      openly(x)
    );
  const command: Space[] = [
    {
      key: 'home',
      sub: t('Situation, stock and analysis for the areas you may see'),
      art: 'contour',
      label: t('Command Centre'),
      icon: LayoutDashboard,
      show: true,
      page: () => <HomePanel sum={sum} tick={tick} />,
    },
    {
      key: 'cascading',
      sub: t('Follow one failure through power, roads, hospitals and relief'),
      art: 'network',
      accent: 'var(--color-gold)',
      label: t('Cascading AI'),
      icon: Zap,
      show: drills,
      staff: true,
      page: () => <CascadePanel />,
    },
    {
      key: 'operations',
      sub: t('Every report, decision and assignment, kept with its history'),
      art: 'sheet',
      accent: 'var(--color-critical)',
      label: t('Incidents'),
      icon: ShieldAlert,
      show: may('incidents.read') || may('reports.read') || may('notifications.read'),
      staff: true,
      badge: open,
      page: () => (
        <Tabs
          base="operations"
          label={t('Incidents')}
          tabs={[
            ['incidents', t('Incident list'), () => <IncidentsPanel />, may('incidents.read')],
            ['reports', t('Reports queue'), () => <TriageQueue />, may('reports.read')],
            ['recovery', t('Recovery'), () => <RecoveryPanel />, may('incidents.read')],
            ['notifications', t('Notifications'), () => <NotificationsPanel />, may('notifications.read')],
          ]}
        />
      ),
    },
    {
      key: 'map',
      sub: t('Layers, routes and records on one map of Tamil Nadu'),
      art: 'route',
      label: t('Map View'),
      icon: MapIcon,
      show: true,
      page: () => <MapPanel />,
    },
    {
      key: 'weather',
      sub: t('Weather now, the week ahead, past years, rivers and sea'),
      art: 'waves',
      label: t('Weather'),
      icon: CloudRain,
      show: true,
      page: () => (
        <Later>
          <WeatherPanel />
        </Later>
      ),
    },
    {
      key: 'resources',
      sub: t('Boats, pumps, supplies and centres, as staff last entered them'),
      art: 'grid',
      accent: 'var(--color-safe)',
      label: t('Resources'),
      icon: Truck,
      show: may('resources.read') || may('facilities.read_detail'),
      staff: true,
      page: () => (
        <Tabs
          base="resources"
          label={t('Resources')}
          tabs={[
            ['fleet', t('Fleet and supplies'), () => <FleetPanel />, may('resources.read')],
            ['inventory', t('Inventory'), () => <ResourcesPanel />, may('resources.read')],
            [
              'allocation',
              t('Stock and needs'),
              () => (
                <Later>
                  <Allocation />
                </Later>
              ),
              may('resources.read') && may('incidents.read'),
            ],
            [
              'centres',
              t('Relief centres and facilities'),
              () => <FacilitiesPanel />,
              may('facilities.read_detail'),
            ],
          ]}
        />
      ),
    },
    {
      key: 'shelters',
      sub: t('Relief centres, free places and the way there'),
      art: 'relief',
      accent: 'var(--color-safe)',
      label: t('Shelters'),
      icon: House,
      show: true,
      page: () => <CarePanel kind="shelter" />,
    },
    {
      key: 'hospitals',
      sub: t('Beds as reported, mapped hospitals and the way there'),
      art: 'pulse',
      accent: 'var(--color-critical)',
      label: t('Hospitals'),
      icon: BriefcaseMedical,
      show: true,
      page: () => <CarePanel kind="hospital" />,
    },
    {
      key: 'authority',
      sub: t('Three agents gather, plan and check. A person decides.'),
      art: 'network',
      label: t('Authority HQ'),
      icon: Cpu,
      show: may('ai.use'),
      staff: true,
      badge: sum?.unassigned,
      page: () => <AuthorityPanel />,
    },
    {
      key: 'simulation',
      sub: t('What-if runs on real terrain. Never a forecast.'),
      art: 'waves',
      accent: 'var(--color-gold)',
      label: t('Simulations'),
      icon: SlidersHorizontal,
      show: drills,
      staff: true,
      page: () => (
        <Tabs
          base="simulation"
          label={t('Simulations')}
          tabs={[
            ['engine', t('Simulation engine'), () => <SimulationPanel />],
            [
              'response',
              t('Shelters, rescue and supplies'),
              () => (
                <Later>
                  <ResponsePlanner />
                </Later>
              ),
            ],
            [
              'cyclone',
              t('Cyclone path'),
              () => (
                <Later>
                  <CyclonePath />
                </Later>
              ),
            ],
            ['knowledge', t('Decision knowledge base'), () => <KnowledgeBase />, intel],
          ]}
        />
      ),
    },
    {
      key: 'report',
      sub: t('Report an incident, find a route, follow your report'),
      art: 'route',
      accent: 'var(--color-safe)',
      label: t('Reports'),
      icon: MessageSquare,
      show: true,
      page: () => (
        <Tabs
          base="report"
          label={t('Reports')}
          tabs={[
            ['new', t('Citizen portal'), () => <CitizenPortal />],
            [
              'ready',
              t('Be ready'),
              () => (
                <Later>
                  <ReadyPanel />
                </Later>
              ),
            ],
            ['mine', t('My reports'), () => <MyReports />, Boolean(me)],
          ]}
        />
      ),
    },
    {
      key: 'settings',
      sub: t('Language, colours, updates and offline copy'),
      art: 'sheet',
      label: t('Settings'),
      icon: Settings,
      show: true,
      page: () => <SettingsPanel />,
    },
  ];
  const research: Space[] = [
    {
      key: 'twin',
      sub: t('Real terrain and mapped places in three dimensions'),
      art: 'relief',
      label: t('3D digital twin'),
      icon: Mountain,
      show: true,
      page: () => (
        <Suspense fallback={<p role="status">{t('Loading the 3D view…')}</p>}>
          <TwinPanel />
        </Suspense>
      ),
    },
    {
      key: 'analytics',
      sub: t('What is connected, what is on record and what is not'),
      art: 'pulse',
      label: t('Sensors and analytics'),
      icon: Radio,
      show: true,
      page: () => <SensorsPanel />,
    },
    {
      key: 'history',
      sub: t('Past events, gauges, hazard records and climate'),
      art: 'waves',
      label: t('Hydrology and history'),
      icon: Waves,
      show: true,
      page: () => (
        <Tabs
          base="history"
          label={t('Hydrology and history')}
          tabs={[
            [
              'timeline',
              t('Timeline'),
              () => (
                <Later>
                  <TimelinePanel />
                </Later>
              ),
            ],
            ['events', t('Past events'), () => openly(<Events />), intel],
            ['hydrology', t('River and rain gauges'), () => <HydrologyPanel />, hydro],
            ['records', t('Hazard records'), () => openly(<Records />), intel],
            ['climate', t('Heat and rain'), () => openly(<Climate />), intel],
          ]}
        />
      ),
    },
    {
      key: 'satellite',
      sub: t('Dated pictures of any place in Tamil Nadu, with water and plant maps'),
      art: 'orbit',
      accent: 'var(--color-gold)',
      label: t('Satellite'),
      icon: Satellite,
      show: true,
      page: () => (
        <Tabs
          base="satellite"
          label={t('Satellite')}
          tabs={[
            [
              'pictures',
              t('Dated pictures'),
              () => (
                <Later>
                  <SatellitePanel />
                </Later>
              ),
            ],
            ['studies', t('Water from space'), () => openly(<SatelliteStudies />), intel],
            ['model', t('Model study'), () => note(<Model />), intel],
          ]}
        />
      ),
    },
    {
      key: 'assistant',
      sub: t('Answers and summaries that cite stored records'),
      art: 'orbit',
      label: t('Assistant'),
      icon: Bot,
      show: true,
      page: () => (
        <Tabs
          base="assistant"
          label={t('Assistant')}
          tabs={[
            [
              'agents',
              t('Ask the agents'),
              () => (
                <Later>
                  <AnalysisPanel />
                </Later>
              ),
            ],
            ['ask', t('Ask the evidence'), () => note(<Assistant />), intel],
            ['brief', t('Incident summary'), () => <BriefPanel />, may('ai.use')],
          ]}
        />
      ),
    },
    {
      key: 'data',
      sub: t('Sources, quality, people and audit history'),
      art: 'sheet',
      label: t('Data and administration'),
      icon: Database,
      show: true,
      page: () => (
        <Tabs
          base="data"
          label={t('Data and administration')}
          tabs={[
            ['coverage', t('Data coverage'), () => <PublicCoverage />],
            ['hazards', t('Hazard register'), () => openly(<Overview />), intel],
            ['quality', t('Data quality'), () => <AdminDataQuality />, may('datasources.manage')],
            ['import', t('Import data'), () => <ImportPanel />, may('data.import')],
            ['admin', t('People and areas'), () => <AdminPanel />, may('users.manage')],
            ['audit', t('Audit history'), () => <AuditPanel />, may('audit.read')],
          ]}
        />
      ),
    },
    {
      key: 'account',
      sub: t('Your sign-in and your roles'),
      art: 'contour',
      label: me ? t('Account') : t('Sign in'),
      icon: User,
      show: true,
      page: () => (me ? <AccountPanel /> : <AuthPanel />),
    },
  ];
  const all = [...command, ...research];
  const cur = all.find(s => s.key === here && s.show),
    hidden = all.find(s => s.key === here && !s.show);
  const title = cur?.label ?? t('Page not available'),
    staffView = isStaff && !asCitizen;
  useEffect(() => {
    document.title = `${title} · ResQNet`;
  }, [title]);
  useEffect(() => {
    // a new page starts at its top, for the eye and for a screen reader; the first load keeps the browser's own focus
    document.querySelector('nav [aria-current=page]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
    setBell(false);
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [here]);
  const Side = slim ? PanelLeftOpen : PanelLeftClose;
  const item = (s: Space) => (
    <button
      key={s.key}
      onClick={() => go(s.key === 'home' ? '/app' : `/app/${s.key}`)}
      aria-current={here === s.key ? 'page' : undefined}
      title={slim ? s.label : undefined}
      className={`relative flex min-h-10 shrink-0 items-center gap-3 rounded-md px-3 text-left text-[13px] font-medium -outline-offset-2 lg:min-h-9 ${slim ? 'lg:justify-center lg:px-0' : ''} ${here === s.key ? 'bg-brand/15 font-semibold text-text shadow-[inset_3px_0_0_var(--color-brand)]' : 'text-text-muted hover:bg-surface-2 hover:text-text'}`}
    >
      <s.icon size={18} aria-hidden className={`shrink-0 ${here === s.key ? 'text-brand' : ''}`} />
      <span
        className={`grow whitespace-nowrap lg:whitespace-normal lg:leading-snug ${slim ? 'lg:sr-only' : ''}`}
      >
        {s.label}
      </span>
      {Boolean(s.badge) && (
        <span
          aria-label={
            s.key === 'authority' ? t('{0} open with nobody assigned', [s.badge]) : t('{0} open', [s.badge])
          }
          className={`border border-brand/50 bg-surface px-1.5 font-mono text-[11px] text-brand ${slim ? 'lg:absolute lg:right-0.5 lg:top-0.5 lg:px-1 lg:text-[10px]' : ''}`}
        >
          {s.badge}
        </span>
      )}
    </button>
  );
  const found = {
    pages: all
      .filter(s => s.show)
      .map(s => ({ label: s.label, kind: t('page'), to: s.key === 'home' ? '/app' : `/app/${s.key}` })),
    cases: cases.map(i => ({
      label: `#${i.number} ${i.title}`,
      kind: 'incident',
      to: `/app/operations/incidents?id=${i.id}`,
    })),
  };
  const Light = ({ on, children }: { on: boolean | null; children: React.ReactNode }) => (
    <span
      className={`flex items-center gap-1.5 ${on ? 'text-safe' : on === null ? 'text-text-muted' : 'text-warning'}`}
    >
      <span
        aria-hidden
        className={`h-1.5 w-1.5 rounded-full ${on ? 'bg-safe' : on === null ? 'bg-text-muted' : 'bg-warning'}`}
      />
      {children}
    </span>
  );
  const ai = config?.features.ai;
  return (
    <div className="min-h-screen bg-bg text-text lg:flex">
      <a
        href="#main"
        onClick={e => {
          e.preventDefault();
          main.current?.focus();
        }}
        className="sr-only z-[2000] bg-brand px-4 py-2 font-semibold text-ink focus:not-sr-only focus:fixed focus:left-2 focus:top-2"
      >
        {t('Skip to the content')}
      </a>
      <div
        className={`side sticky top-0 z-[1100] border-op-border bg-surface lg:flex lg:h-[calc(100vh-1.55rem)] lg:shrink-0 lg:flex-col lg:border-r ${slim ? 'lg:w-[4.5rem]' : 'lg:w-64'}`}
      >
        <div className="flex items-center px-3 py-2 lg:border-b lg:border-op-border lg:px-4 lg:py-3.5">
          <button onClick={() => go('/')} className="flex min-h-10 items-center rounded-md">
            {slim ? (
              <>
                <span className="hidden lg:block">
                  <Logo kind="emblem" className="h-9 w-9" />
                </span>
                <span className="lg:hidden">
                  <Logo kind="nav" className="h-9" />
                </span>
              </>
            ) : (
              <Logo kind="nav" className="h-9 lg:h-11" />
            )}
            <span className="sr-only">{t('ResQNet, about this project')}</span>
          </button>
        </div>
        <nav
          aria-label={t('Sections')}
          className="flex gap-1 overflow-x-auto border-y border-op-border p-1.5 [scrollbar-width:thin] lg:min-h-0 lg:grow lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:border-0 lg:p-3"
        >
          {command.filter(s => s.show).map(item)}
          <p
            className={`hidden px-3 pb-1 pt-5 text-[11px] font-semibold text-text-muted ${slim ? 'lg:sr-only' : 'lg:block'}`}
          >
            {t('Research and records')}
          </p>
          {research.filter(s => s.show).map(item)}
        </nav>
        <section aria-label={t('Account')} className="hidden border-t border-op-border p-3 lg:block">
          {!slim && (
            <>
              <section aria-label={t('System status')}>
                <dl className="space-y-1.5 px-1 pb-3 text-[11px] text-text-muted">
                  <div className="flex justify-between">
                    <dt>{t('System status')}</dt>
                    <dd>
                      <Light on={!configError && Boolean(config)}>
                        {configError ? t('No connection') : config ? t('Server answers') : t('Loading…')}
                      </Light>
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>{t('Updates')}</dt>
                    <dd>
                      <Light on={me && prefs.live ? live === 'open' : null}>
                        {!me
                          ? t('After sign-in')
                          : !prefs.live
                            ? t('Switched off')
                            : live === 'open'
                              ? t('Connected')
                              : t('Connecting')}
                      </Light>
                    </dd>
                  </div>
                </dl>
              </section>
              <p className="flex items-center gap-3 rounded-lg bg-surface-2 p-2.5">
                <span
                  aria-hidden
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ocean text-white"
                >
                  <User size={17} />
                </span>
                <span
                  className="min-w-0 text-xs leading-snug"
                  title={me?.assignments.map(a => nice(a.roleKey)).join(', ')}
                >
                  <b className="block truncate text-[13px]">
                    {me ? (me.displayName ?? me.email ?? me.id) : t('Public visitor')}
                  </b>
                  <span className="block truncate text-text-muted">
                    {me
                      ? me.assignments.map(a => nice(a.roleKey)).join(', ') || t('citizen')
                      : t('No account needed')}
                  </span>
                </span>
              </p>
            </>
          )}
          <button
            onClick={fold}
            aria-expanded={!slim}
            className={`mt-2 flex min-h-9 w-full items-center gap-3 rounded-md px-2 text-xs text-text-muted hover:bg-surface-2 hover:text-text ${slim ? 'justify-center' : ''}`}
          >
            <Side size={17} aria-hidden />
            <span className={slim ? 'sr-only' : ''}>{slim ? t('Widen the menu') : t('Narrow the menu')}</span>
          </button>
        </section>
      </div>
      <div className="flex min-w-0 grow flex-col">
        <header className="flex min-h-14 flex-wrap items-center gap-2 border-b border-op-border bg-surface px-4 py-2 lg:px-6">
          <GlobalSearch pages={found.pages} incidents={found.cases} />
          {critical.length > 0 && (
            <button
              onClick={() => go('/app/operations/incidents')}
              className="hidden min-h-9 items-center gap-2 border border-critical/60 bg-critical/10 px-3 text-xs xl:flex"
            >
              <TriangleAlert size={14} aria-hidden className="text-critical" />
              <b className="text-critical">
                {critical.length === 1
                  ? t('1 critical incident open')
                  : t('{0} critical incidents open', [critical.length])}
              </b>
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-2 text-sm max-sm:ml-0 max-sm:w-full max-sm:flex-nowrap max-sm:*:min-w-0 max-sm:*:flex-1 max-sm:[&>select]:flex-[1.6] max-sm:[&>button]:justify-center max-sm:[&_svg]:mx-auto max-sm:[&>span>button]:w-full">
            <LangButton />
            <ThemeSelect />
            <button
              className={btn}
              aria-label={t('Load the newest figures')}
              onClick={() => {
                setTick(tick + 1);
                emitLive('incident.refresh', null);
              }}
            >
              <RefreshCw size={14} aria-hidden />
            </button>
            <span className="relative">
              <button
                className={btn}
                aria-expanded={bell}
                aria-controls="bell"
                aria-label={unseen.length ? t('Notices, {0} not seen', [unseen.length]) : t('Notices')}
                onClick={() => setBell(!bell)}
              >
                <Bell size={14} aria-hidden />
                {unseen.length > 0 && (
                  <span
                    aria-hidden
                    className="absolute -right-1.5 -top-1.5 rounded-full bg-critical px-1.5 text-[11px] font-bold leading-4 text-ink"
                  >
                    {unseen.length}
                  </span>
                )}
              </button>
              {bell && (
                <div
                  id="bell"
                  onKeyDown={e => e.key === 'Escape' && setBell(false)}
                  className="absolute right-0 top-11 z-[1200] w-80 max-w-[85vw] border border-op-border bg-surface p-3 shadow-xl"
                >
                  {news.length === 0 ? (
                    <p>{t('Nothing new. This does not mean there is no hazard.')}</p>
                  ) : (
                    <ul className="max-h-80 space-y-2 overflow-y-auto">
                      {news.map(n => (
                        <li key={n.id}>
                          <button
                            className="w-full border border-op-border p-2 text-left text-xs hover:border-brand"
                            onClick={() => {
                              setSeen([...seen, n.id]);
                              setBell(false);
                              go(n.to);
                            }}
                          >
                            <b className="text-brand">{n.kind}</b>
                            <span className="block text-sm">{n.title}</span>
                            <span className="text-text-muted">{when(n.at)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {unseen.length > 0 && (
                    <button className="mt-2 text-xs underline" onClick={() => setSeen(news.map(n => n.id))}>
                      {t('Mark all as seen')}
                    </button>
                  )}
                </div>
              )}
            </span>
            <span
              aria-hidden
              className="hidden h-9 items-center rounded-md bg-brand sm:flex px-2 font-mono text-[11px] font-semibold text-ink"
            >
              {staffView ? 'GOV' : 'PUB'}
            </span>
            <span
              className="hidden max-w-48 truncate text-xs md:inline lg:hidden"
              title={me?.assignments.map(a => nice(a.roleKey)).join(', ')}
            >
              {me ? (
                <>
                  <b>{me.displayName ?? me.email ?? me.id}</b> ·{' '}
                  {me.assignments.map(a => nice(a.roleKey)).join(', ') || t('citizen')}
                </>
              ) : (
                t('Public visitor')
              )}
            </span>
            {me && (
              <button onClick={() => signOut()} className={`${btn} flex items-center gap-1.5`}>
                <LogOut size={14} aria-hidden />
                <span className="max-sm:sr-only">{t('Sign out')}</span>
              </button>
            )}
          </div>
        </header>
        <aside
          aria-label={t('Access mode')}
          className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 border-b border-op-border px-4 py-1.5 text-xs lg:px-6 ${staffView ? 'bg-surface-2/60' : 'bg-info/10'}`}
        >
          <p className="flex min-w-0 grow basis-0 items-center gap-2 sm:basis-72">
            {staffView ? (
              <Landmark size={14} aria-hidden className="shrink-0 text-brand" />
            ) : (
              <User size={14} aria-hidden className="shrink-0 text-brand" />
            )}
            <span>
              <b>{staffView ? t('Authority mode:') : t('Citizen view:')}</b>{' '}
              <span className="max-sm:sr-only">
                {staffView
                  ? t('You see what your verified role allows.')
                  : t('Public map, relief centres and reporting.')}
              </span>
            </span>
          </p>
          <p className="max-sm:order-last max-sm:basis-full">
            {t('Research build. Not an official emergency service.')} <b>{t('Emergency: call 112')}</b>
          </p>
          {isStaff ? (
            <button
              className={`${btn} min-h-8! py-0.5!`}
              onClick={() => {
                setAsCitizen(!asCitizen);
                go('/app');
              }}
            >
              {asCitizen ? t('Switch back to authority view') : t('Switch to citizen view')}
            </button>
          ) : (
            !me && (
              <button className={`${btn} min-h-8! py-0.5!`} onClick={() => go('/app/account')}>
                {t('Authority sign-in')}
              </button>
            )
          )}
        </aside>
        {top && (
          <section
            aria-label={t('Most urgent notice')}
            className="flex items-center gap-3 border-b border-critical/40 bg-critical/8 px-4 py-1.5 lg:px-6"
          >
            <ShieldAlert size={20} aria-hidden className="shrink-0 text-critical" />
            <p className="min-w-0 grow basis-0 sm:basis-64">
              <span className="mr-2 inline-block border text-xs font-semibold border-critical px-1.5 py-0.5 text-critical">
                {top.kind}
              </span>
              <span className="font-mono text-xs text-text-muted max-sm:hidden">{when(top.at)}</span>{' '}
              <button
                className="text-left sm:ml-2 text-sm font-bold hover:underline"
                onClick={() => go(top.to)}
              >
                {top.title}
              </button>
            </p>
            <button className={btn} onClick={() => setSeen([...seen, top.id])}>
              {t('Acknowledge')}
            </button>
          </section>
        )}
        <main id="main" ref={main} tabIndex={-1} className="min-w-0 grow outline-none">
          {!loading && !configError && cur && (
            <SpaceHead
              key={cur.key}
              icon={cur.icon}
              title={title}
              sub={cur.sub}
              art={cur.art}
              accent={cur.accent}
            />
          )}
          <div className={here === 'map' || here === 'twin' ? '' : 'px-4 py-5 lg:px-6'}>
            {(loading || configError || !cur) && <h1 className="sr-only">{title}</h1>}
            {loading ? (
              <Wait what="settings and sign-in" className="p-4" />
            ) : configError && cur && (here === 'map' || here === 'twin' || path[2] === 'ready') ? (
              <>
                <p
                  role="alert"
                  className={`border border-critical/50 bg-critical/10 p-3 ${here === 'report' ? 'mb-4' : 'm-4'}`}
                >
                  {t(
                    'Could not reach the server. This is the copy kept on this device; nothing on it is current. Reports can be written on the Reports page and are kept until they can be sent.',
                  )}
                </p>
                <Guard key={here}>{cur.page()}</Guard>
              </>
            ) : configError ? (
              <div className="p-4">
                <p role="alert" className="mb-4 border border-critical/50 bg-critical/10 p-3">
                  {t(
                    'Could not reach the server: {0} No data is shown. You can still write a report; it is kept on this device until it can be sent.',
                    [configError],
                  )}{' '}
                  {t(
                    'The page keeps asking and opens by itself when the server answers. A server that nobody has used for a while needs about a minute to start.',
                  )}
                </p>
                <ReportForm />
              </div>
            ) : cur ? (
              <div key={here === 'map' ? window.location.search : here} className="page-in">
                <Guard>{cur.page()}</Guard>
              </div>
            ) : hidden?.staff && !me ? (
              <section className="panel mx-auto mt-10 max-w-lg space-y-3 p-8 text-center">
                <ShieldAlert size={36} aria-hidden className="mx-auto text-critical" />
                <h2 className="text-lg font-bold">{t('Restricted command view')}</h2>
                <p className="text-sm">
                  {t('This page does not exist, or you need to sign in to open it.')}{' '}
                  {t('Citizens can use the map, relief centres and reporting without an account.')}
                </p>
                <p className="flex flex-wrap justify-center gap-2">
                  <button className={primary} onClick={() => go('/app/account')}>
                    {t('Authority sign-in')}
                  </button>
                  <button className={btn} onClick={() => go('/app/report')}>
                    <Phone size={13} aria-hidden className="inline" /> {t('Citizen portal')}
                  </button>
                </p>
              </section>
            ) : (
              <p className="p-4 text-sm">
                {me
                  ? t('This page does not exist, or your account cannot open it.')
                  : t('This page does not exist, or you need to sign in to open it.')}{' '}
                <button className="underline" onClick={() => go('/app')}>
                  {t('Go to the dashboard')}
                </button>
              </p>
            )}
          </div>
        </main>
        <footer className="space-y-1 border-t border-op-border px-4 py-3 lg:px-6">
          <NonOfficialNotice text={config?.notice} />
          <p className="text-xs text-text-muted">
            {t(
              'Names, records, source documents and AI answers are shown in the language they were written in.',
            )}
            {ai === 'none' ? ` ${t('AI is switched off on this server.')}` : ''}
          </p>
        </footer>
      </div>
    </div>
  );
}
