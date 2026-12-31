import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  BookOpen,
  ClipboardCheck,
  DatabaseZap,
  FileText,
  LifeBuoy,
  Scale,
  Sun,
  Tornado,
  Wrench,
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
import { go, usePath } from '../lib/router';
import { emitLive, setLiveState, useLive, useLiveState, openStream } from '../lib/live';
import { useGet, useListing } from '../lib/useApi';
import { usePrefs } from '../lib/prefs';
import { NonOfficialNotice } from '../components/Provenance';
import { LangButton, Logo, SpaceHead, ThemeSelect, type Art } from '../components/Chrome';
import GlobalSearch from '../components/GlobalSearch';
import Sos from '../components/Sos';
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
import { Assistant, Climate, Events, IntelNote, Model, Records, SatelliteStudies } from './panels/IntelPanel';
import BriefPanel from './panels/BriefPanel';
import Wait, { Guard } from '../components/Wait';
import HazardRegister from './panels/HazardRegister';
import ImportPanel from './panels/ImportPanel';
import HydrologyPanel from './panels/HydrologyPanel';
const TwinPanel = lazy(() => import('./panels/TwinPanel')); // the 3D library is only downloaded when this page is opened

type Group =
  'overview' | 'hazards' | 'maps' | 'prepare' | 'respond' | 'recover' | 'research' | 'data' | 'admin' | 'you';
type Space = {
  key: string;
  group: Group;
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
const RiverStudy = lazy(() => import('./panels/RiverStudy')),
  WeatherPanel = lazy(() => import('./panels/WeatherPanel')),
  SatellitePanel = lazy(() => import('./panels/SatellitePanel')),
  TimelinePanel = lazy(() => import('./panels/TimelinePanel')),
  AnalysisPanel = lazy(() => import('./panels/AnalysisPanel')),
  DataHealth = lazy(() => import('./panels/DataHealth')),
  AfterPanel = lazy(() => import('./panels/AfterPanel')),
  OutcomePanel = lazy(() => import('./panels/OutcomePanel')),
  ReadyPanel = lazy(() => import('./panels/ReadyPanel')),
  ResponsePlanner = lazy(() => import('./panels/PlanningPanels').then(m => ({ default: m.ResponsePlanner }))),
  CyclonePath = lazy(() => import('./panels/PlanningPanels').then(m => ({ default: m.CyclonePath }))),
  Allocation = lazy(() => import('./panels/PlanningPanels').then(m => ({ default: m.Allocation })));
const Later = ({ children }: { children: React.ReactNode }) => (
  <Suspense fallback={<Wait what="page file" />}>{children}</Suspense>
);
/** Workspaces are shown from server-reported permissions for convenience only; every call is authorised again by the server. */
export default function DashboardApp({ entered }: { entered: boolean }) {
  const {
    me,
    may,
    signOut,
    config,
    loading,
    checking,
    configError,
    waking,
    token,
    asCitizen,
    setAsCitizen,
    isStaff,
  } = useAuth();
  const path = usePath();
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
      to: '/app/maps/map',
    })),
    ...critical.map(i => ({
      id: `i${i.id}`,
      kind: t('Critical incident'),
      title: `#${i.number} ${i.title}`,
      at: i.createdAt,
      to: `/app/respond/incidents?id=${i.id}`,
    })),
    ...posts.slice(0, 5).map(n => ({
      id: `n${n.id}`,
      kind: t('Notification'),
      title: n.title,
      at: n.createdAt,
      to: '/app/respond/notices',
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
  // Past records and analysis files are not part of the public demonstration, so pages that only show them are left out there.
  const past = intel && !config?.demo;
  const pages: Space[] = [
    {
      key: 'home',
      group: 'overview',
      label: t('Overview'),
      sub: t('What is expected, what is known and what to do for your place'),
      icon: LayoutDashboard,
      art: 'contour',
      show: true,
      page: () => <HomePanel sum={sum} tick={tick} />,
    },
    {
      key: 'weather',
      group: 'hazards',
      label: t('Weather and outlook'),
      sub: t('Weather now, the week ahead, and how far each forecast can be trusted'),
      icon: CloudRain,
      art: 'waves',
      show: true,
      page: () => (
        <Later>
          <WeatherPanel />
        </Later>
      ),
    },
    {
      key: 'register',
      group: 'hazards',
      label: t('What can be forecast'),
      sub: t('Hazard by hazard: what is forecast, what is only watched, what is not known'),
      icon: ShieldAlert,
      art: 'sheet',
      show: true,
      page: () => <HazardRegister />,
    },
    {
      key: 'timeline',
      group: 'hazards',
      label: t('Past disasters'),
      sub: t('Cyclones, earthquakes and floods on record, with the weather of those days'),
      icon: Waves,
      art: 'waves',
      show: true,
      page: () => (
        <Later>
          <TimelinePanel />
        </Later>
      ),
    },
    {
      key: 'events',
      group: 'hazards',
      label: t('Event studies'),
      sub: t('Documented past events with their sources'),
      icon: FileText,
      art: 'sheet',
      show: intel,
      page: () => openly(<Events />),
    },
    {
      key: 'records',
      group: 'hazards',
      label: t('Hazard records'),
      sub: t('Catalogues of storms, earthquakes, fires and tsunamis'),
      icon: Database,
      art: 'sheet',
      show: intel,
      page: () => openly(<Records />),
    },
    {
      key: 'climate',
      group: 'hazards',
      label: t('Heat and rain by year'),
      sub: t('How hot and how wet past years were'),
      icon: Sun,
      art: 'waves',
      show: intel,
      page: () => openly(<Climate />),
    },
    {
      key: 'hydrology',
      group: 'hazards',
      label: t('River and rain gauges'),
      sub: t('Past gauge readings and how complete they are. Not live.'),
      icon: Waves,
      art: 'waves',
      show: hydro,
      page: () => <HydrologyPanel />,
    },
    {
      key: 'map',
      group: 'maps',
      label: t('Map and routes'),
      sub: t('Places, layers and routes for all of Tamil Nadu'),
      icon: MapIcon,
      art: 'route',
      show: true,
      page: () => <MapPanel />,
    },
    {
      key: 'satellite',
      group: 'maps',
      label: t('Satellite pictures'),
      sub: t('Dated pictures of any place in Tamil Nadu, with water and plant maps'),
      icon: Satellite,
      art: 'orbit',
      show: true,
      page: () => (
        <Later>
          <SatellitePanel />
        </Later>
      ),
    },
    {
      key: 'twin',
      group: 'maps',
      label: t('Terrain in 3D'),
      sub: t('Ground heights and mapped places around Chennai'),
      icon: Mountain,
      art: 'relief',
      show: true,
      page: () => (
        <Later>
          <TwinPanel />
        </Later>
      ),
    },
    {
      key: 'water',
      group: 'maps',
      label: t('Water from space'),
      sub: t('Radar and optical studies of open water'),
      icon: Satellite,
      art: 'orbit',
      show: intel,
      page: () => openly(<SatelliteStudies />),
    },
    {
      key: 'ready',
      group: 'prepare',
      label: t('Be ready'),
      sub: t('Who to call, what to do and what to pack'),
      icon: ClipboardCheck,
      art: 'relief',
      show: true,
      page: () => (
        <Later>
          <ReadyPanel />
        </Later>
      ),
    },
    {
      key: 'shelters',
      group: 'prepare',
      label: t('Relief centres'),
      sub: t('Relief centres on record and the way there'),
      icon: House,
      art: 'relief',
      show: true,
      page: () => <CarePanel kind="shelter" />,
    },
    {
      key: 'hospitals',
      group: 'prepare',
      label: t('Hospitals'),
      sub: t('Hospitals near your place, sorted by what is known about them'),
      icon: BriefcaseMedical,
      art: 'pulse',
      show: true,
      page: () => <CarePanel kind="hospital" />,
    },
    {
      key: 'report',
      group: 'respond',
      label: t('Report an incident'),
      sub: t('Report an incident, find a route, follow your report'),
      icon: MessageSquare,
      art: 'route',
      show: true,
      page: () => <CitizenPortal />,
    },
    {
      key: 'mine',
      group: 'respond',
      label: t('My reports'),
      sub: t('Reports sent from this account and what became of them'),
      icon: MessageSquare,
      art: 'sheet',
      show: Boolean(me),
      page: () => <MyReports />,
    },
    {
      key: 'incidents',
      group: 'respond',
      label: t('Incidents'),
      sub: t('Every decision and assignment, kept with its history'),
      icon: ShieldAlert,
      art: 'sheet',
      show: may('incidents.read'),
      staff: true,
      accent: 'var(--color-critical)',
      badge: open,
      page: () => <IncidentsPanel />,
    },
    {
      key: 'queue',
      group: 'respond',
      label: t('Reports to check'),
      sub: t('Citizen reports that wait for a person to read them'),
      icon: FileText,
      art: 'sheet',
      show: may('reports.read'),
      staff: true,
      page: () => <TriageQueue />,
    },
    {
      key: 'authority',
      group: 'respond',
      label: t('Authority HQ'),
      sub: t('Three agents gather, plan and check. A person decides.'),
      icon: Cpu,
      art: 'network',
      show: may('ai.use'),
      staff: true,
      badge: sum?.unassigned,
      page: () => <AuthorityPanel />,
    },
    {
      key: 'fleet',
      group: 'respond',
      label: t('Teams and supplies'),
      sub: t('Vehicles, people, pumps, boats and supplies, as staff last entered them'),
      icon: Truck,
      art: 'grid',
      show: may('resources.read'),
      staff: true,
      accent: 'var(--color-safe)',
      page: () => <FleetPanel />,
    },
    {
      key: 'inventory',
      group: 'respond',
      label: t('Stock list'),
      sub: t('Every stock record, to add and correct'),
      icon: Truck,
      art: 'grid',
      show: may('resources.read'),
      staff: true,
      accent: 'var(--color-safe)',
      page: () => <ResourcesPanel />,
    },
    {
      key: 'allocation',
      group: 'respond',
      label: t('Stock and needs'),
      sub: t('What incidents need beside what is in stock'),
      icon: Truck,
      art: 'grid',
      show: may('resources.read') && may('incidents.read'),
      staff: true,
      accent: 'var(--color-safe)',
      page: () => (
        <Later>
          <Allocation />
        </Later>
      ),
    },
    {
      key: 'centres',
      group: 'respond',
      label: t('Centres and facilities'),
      sub: t('Add relief centres and update free places'),
      icon: House,
      art: 'relief',
      show: may('facilities.read_detail'),
      staff: true,
      accent: 'var(--color-safe)',
      page: () => <FacilitiesPanel />,
    },
    {
      key: 'notices',
      group: 'respond',
      label: t('Notices'),
      sub: t('Notices written for staff of your areas'),
      icon: Bell,
      art: 'sheet',
      show: may('notifications.read'),
      staff: true,
      page: () => <NotificationsPanel />,
    },
    {
      key: 'after',
      group: 'recover',
      label: t('After a disaster'),
      sub: t('Going home safely, records to keep and who helps'),
      icon: LifeBuoy,
      art: 'relief',
      show: true,
      page: () => (
        <Later>
          <AfterPanel />
        </Later>
      ),
    },
    {
      key: 'needs',
      group: 'recover',
      label: t('Needs and repairs'),
      sub: t('What is still needed and what has to be put back'),
      icon: Wrench,
      art: 'grid',
      show: may('incidents.read'),
      staff: true,
      page: () => <RecoveryPanel />,
    },
    {
      key: 'outcomes',
      group: 'recover',
      label: t('Forecast and outcome'),
      sub: t('What was forecast before the day, beside what was measured after it'),
      icon: Scale,
      art: 'pulse',
      show: true,
      page: () => (
        <Later>
          <OutcomePanel />
        </Later>
      ),
    },
    {
      key: 'agents',
      group: 'research',
      label: t('Ask the agents'),
      sub: t('Agents that read weather, map, history and stock for one place'),
      icon: Bot,
      art: 'orbit',
      show: true,
      page: () => (
        <Later>
          <AnalysisPanel />
        </Later>
      ),
    },
    {
      key: 'ask',
      group: 'research',
      label: t('Ask past records'),
      sub: t('Answers from stored past records, with their sources'),
      icon: Bot,
      art: 'orbit',
      show: past,
      page: () => openly(<Assistant />),
    },
    {
      key: 'brief',
      group: 'research',
      label: t('Incident summary'),
      sub: t('A draft summary of open incidents for a person to check'),
      icon: FileText,
      art: 'sheet',
      show: may('ai.use') && config?.features.ai !== 'none', // without a model there is no summary to offer
      staff: true,
      page: () => <BriefPanel />,
    },
    {
      key: 'cascading',
      group: 'research',
      label: t('Chain effects'),
      sub: t('Follow one failure through power, roads, hospitals and relief'),
      icon: Zap,
      art: 'network',
      show: drills,
      staff: true,
      accent: 'var(--color-gold)',
      page: () => <CascadePanel />,
    },
    {
      key: 'simulation',
      group: 'research',
      label: t('Rain and flood scenario'),
      sub: t('What-if runs on real terrain. Never a forecast.'),
      icon: SlidersHorizontal,
      art: 'waves',
      show: drills,
      staff: true,
      accent: 'var(--color-gold)',
      page: () => <SimulationPanel />,
    },
    {
      key: 'response',
      group: 'research',
      label: t('Rescue scenario'),
      sub: t('Where shelters, teams and supplies would be needed in a scenario'),
      icon: SlidersHorizontal,
      art: 'grid',
      show: drills,
      staff: true,
      accent: 'var(--color-gold)',
      page: () => (
        <Later>
          <ResponsePlanner />
        </Later>
      ),
    },
    {
      key: 'cyclone',
      group: 'research',
      label: t('Cyclone scenario'),
      sub: t('Wind along a past or invented cyclone path'),
      icon: Tornado,
      art: 'waves',
      show: drills,
      staff: true,
      accent: 'var(--color-gold)',
      page: () => (
        <Later>
          <CyclonePath />
        </Later>
      ),
    },
    {
      key: 'knowledge',
      group: 'research',
      label: t('Decision knowledge base'),
      sub: t('Past events matched with a scenario by open rules'),
      icon: BookOpen,
      art: 'sheet',
      show: drills && intel,
      staff: true,
      accent: 'var(--color-gold)',
      page: () => <KnowledgeBase />,
    },
    {
      key: 'model',
      group: 'research',
      label: t('Model study'),
      sub: t('Models that were tested and not put into use'),
      icon: Cpu,
      art: 'network',
      show: intel,
      page: () => (
        <Later>
          {past && openly(<Model />)}
          <RiverStudy />
        </Later>
      ),
    },
    {
      key: 'health',
      group: 'data',
      label: t('Data sources'),
      sub: t('What works now, what is held and what is missing'),
      icon: DatabaseZap,
      art: 'pulse',
      show: true,
      page: () => (
        <Later>
          <DataHealth />
        </Later>
      ),
    },
    {
      key: 'coverage',
      group: 'data',
      label: t('Government data checks'),
      sub: t('Every government dataset found, how far it got and what limits it'),
      icon: Database,
      art: 'sheet',
      show: true,
      page: () => <PublicCoverage />,
    },
    {
      key: 'sensors',
      group: 'data',
      label: t('Sensors and services'),
      sub: t('What is measured, what is only designed, and which services run'),
      icon: Radio,
      art: 'pulse',
      show: true,
      page: () => <SensorsPanel />,
    },
    {
      key: 'quality',
      group: 'data',
      label: t('Data quality'),
      sub: t('Rejected records, open problems and coverage'),
      icon: Activity,
      art: 'sheet',
      show: may('datasources.manage'),
      staff: true,
      page: () => <AdminDataQuality />,
    },
    {
      key: 'import',
      group: 'data',
      label: t('Import data'),
      sub: t('Check a file first, then load it'),
      icon: Database,
      art: 'sheet',
      show: may('data.import') && !config?.demo, // the demonstration refuses every import, so the form is not offered
      staff: true,
      page: () => <ImportPanel />,
    },
    {
      key: 'people',
      group: 'admin',
      label: t('People and areas'),
      sub: t('Accounts, roles and areas'),
      icon: User,
      art: 'sheet',
      show: may('users.manage'),
      staff: true,
      page: () => <AdminPanel />,
    },
    {
      key: 'audit',
      group: 'admin',
      label: t('Audit history'),
      sub: t('Who did what, and when'),
      icon: FileText,
      art: 'sheet',
      show: may('audit.read'),
      staff: true,
      page: () => <AuditPanel />,
    },
    {
      key: 'account',
      group: 'you',
      label: me ? t('Account') : t('Sign in'),
      sub: t('Your sign-in and your roles'),
      icon: User,
      art: 'contour',
      show: true,
      page: () => (me ? <AccountPanel /> : <AuthPanel />),
    },
    {
      key: 'settings',
      group: 'you',
      label: t('Settings'),
      sub: t('Language, colours, updates and offline copy'),
      icon: Settings,
      art: 'sheet',
      show: true,
      page: () => <SettingsPanel />,
    },
  ];
  const GROUPS: [Group, string, typeof User][] = [
    ['overview', t('Overview'), LayoutDashboard],
    ['hazards', t('Hazards and weather'), CloudRain],
    ['maps', t('Maps and Earth observation'), MapIcon],
    ['prepare', t('Preparedness'), ClipboardCheck],
    ['respond', t('Response'), ShieldAlert],
    ['recover', t('Recovery'), LifeBuoy],
    ['research', t('Research and AI'), Bot],
    ['data', t('Data and system health'), DatabaseZap],
    ['admin', t('Administration'), Landmark],
    ['you', me ? t('Account and settings') : t('Sign in and settings'), User],
  ];
  const all = pages,
    group = (GROUPS.find(g => g[0] === path[1])?.[0] ?? 'overview') as Group,
    inGroup = pages.filter(p => p.group === group && p.show),
    here = path[2] ?? inGroup[0]?.key ?? 'home';
  const cur = all.find(s => s.key === here && s.group === group && s.show),
    hidden = all.find(s => s.key === here && s.group === group && !s.show);
  const title = cur?.label ?? t('Page not available'),
    staffView = isStaff && !asCitizen;
  useEffect(() => {
    document.title = `${title} · ResQNet`;
  }, [title]);
  useEffect(() => {
    // a new page starts at its top, for the eye and for a screen reader; the first load keeps the browser's own focus
    document
      .querySelectorAll('nav [aria-current=page]')
      .forEach(e => e.scrollIntoView({ block: 'nearest', inline: 'center' }));
    setBell(false);
    if (first.current) {
      first.current = false;
      return;
    }
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [here]);
  const unsure = checking && !configError,
    whoName = unsure
      ? t('Checking your sign-in…')
      : me
        ? (me.displayName ?? me.email ?? t('Signed in'))
        : t('Public visitor'),
    whoRole = unsure
      ? '…'
      : me
        ? me.assignments.map(a => nice(a.roleKey)).join(', ') || t('citizen')
        : t('No account needed');
  const Side = slim ? PanelLeftOpen : PanelLeftClose;
  const to = (p: Space) => (p.group === 'overview' ? '/app' : `/app/${p.group}/${p.key}`);
  const item = ([g, label, Icon]: (typeof GROUPS)[number]) => {
    const own = pages.filter(p => p.group === g && p.show),
      badge = own.reduce((n, p) => n + (p.badge ?? 0), 0);
    return (
      own.length > 0 && (
        <button
          key={g}
          onClick={() => go(to(own[0]))}
          aria-current={g === group ? 'page' : undefined}
          title={slim ? label : undefined}
          className={`relative flex min-h-11 shrink-0 items-center gap-3 rounded-md px-3 text-left text-[13px] font-medium -outline-offset-2 ${slim ? 'lg:justify-center lg:px-0' : ''} ${g === group ? 'bg-brand/15 font-semibold text-text shadow-[inset_3px_0_0_var(--color-brand)]' : 'text-text-muted hover:bg-surface-2 hover:text-text'}`}
        >
          <Icon size={18} aria-hidden className={`shrink-0 ${g === group ? 'text-brand' : ''}`} />
          <span
            className={`grow whitespace-nowrap lg:whitespace-normal lg:leading-snug ${slim ? 'lg:sr-only' : ''}`}
          >
            {label}
          </span>
          {badge > 0 && (
            <span
              aria-label={t('{0} open', [badge])}
              className={`border border-brand/50 bg-surface px-1.5 font-mono text-[11px] text-brand ${slim ? 'lg:absolute lg:right-0.5 lg:top-0.5 lg:px-1 lg:text-[10px]' : ''}`}
            >
              {badge}
            </span>
          )}
        </button>
      )
    );
  };
  const found = {
    pages: all.filter(s => s.show).map(s => ({ label: s.label, kind: t('page'), to: to(s) })),
    cases: cases.map(i => ({
      label: `#${i.number} ${i.title}`,
      kind: 'incident',
      to: `/app/respond/incidents?id=${i.id}`,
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
          <Sos className="ml-auto lg:hidden" />
        </div>
        <nav
          aria-label={t('Sections')}
          className="flex gap-1 overflow-x-auto border-y border-op-border p-1.5 [scrollbar-width:thin] lg:min-h-0 lg:grow lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden lg:border-0 lg:p-3"
        >
          {GROUPS.map(item)}
        </nav>
        <section aria-label={t('Account')} className="hidden border-t border-op-border p-3 lg:block">
          {!slim && <Sos className="mb-3 w-full" />}
          {!slim && (
            <>
              <section aria-label={t('System status')}>
                <dl className="space-y-1.5 px-1 pb-3 text-[11px] text-text-muted">
                  <div className="flex justify-between">
                    <dt>{t('System status')}</dt>
                    <dd>
                      <Light on={!configError && Boolean(config)}>
                        {configError
                          ? t('No connection')
                          : config
                            ? t('Server answers')
                            : waking
                              ? t('Starting…')
                              : t('Loading…')}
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
                  <b className="block truncate text-[13px]">{whoName}</b>
                  <span className="block truncate text-text-muted">{whoRole}</span>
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
              onClick={() => go('/app/respond/incidents')}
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
          <div className="ml-auto flex items-center gap-2 text-sm">
            <LangButton />
            <span className="max-sm:hidden">
              <ThemeSelect />
            </span>
            <button
              className={`${btn} max-sm:hidden`}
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
              {unsure ? '…' : staffView ? 'GOV' : 'PUB'}
            </span>
            <span
              className="hidden max-w-48 truncate text-xs md:inline lg:hidden"
              title={me?.assignments.map(a => nice(a.roleKey)).join(', ')}
            >
              <b>{whoName}</b>
              {me && !unsure && ` · ${whoRole}`}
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
          <p
            className={`flex min-w-0 grow basis-full items-center gap-2 sm:basis-72 ${me ? '' : 'max-sm:hidden'}`}
          >
            {staffView ? (
              <Landmark size={14} aria-hidden className="shrink-0 text-brand" />
            ) : (
              <User size={14} aria-hidden className="shrink-0 text-brand" />
            )}
            <span>
              {unsure ? (
                <b>{t('Checking your sign-in…')}</b>
              ) : (
                <>
                  <b>{staffView ? t('Authority mode:') : t('Citizen view:')}</b>{' '}
                  <span className="max-sm:sr-only">
                    {staffView
                      ? t('You see what your verified role allows.')
                      : t('Public map, relief centres and reporting.')}
                  </span>
                </>
              )}
            </span>
          </p>
          <p className="max-sm:grow max-sm:basis-0">
            {t('Research build. Not an official emergency service.')}
            {slim && (
              <a className="ml-1 font-bold underline" href="tel:112">
                {t('Emergency: call 112')}
              </a>
            )}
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
            !me &&
            !unsure && (
              <button
                className={`${btn} min-h-8! py-0.5! max-sm:hidden`}
                onClick={() => go('/app/you/account')}
              >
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
        {waking && !configError && (
          <p
            role="status"
            className="fixed inset-x-3 bottom-3 z-[1100] mx-auto max-w-xl border border-op-border bg-surface p-3 text-sm shadow-lg max-lg:bottom-20"
          >
            {t(
              'The server is starting; this takes about a minute. Weather and emergency numbers are ready now, the rest fills in by itself.',
            )}
          </p>
        )}
        <main id="main" ref={main} tabIndex={-1} className="min-h-dvh min-w-0 grow outline-none">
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
          {!loading && cur && inGroup.length > 1 && (
            <nav
              aria-label={t('Pages of this workspace')}
              className="flex gap-1 overflow-x-auto border-b border-op-border bg-surface px-4 [scrollbar-width:thin] lg:flex-wrap lg:px-6"
            >
              {inGroup.map(p => (
                <button
                  key={p.key}
                  onClick={() => go(to(p))}
                  aria-current={p.key === here ? 'page' : undefined}
                  className={`-mb-px min-h-11 shrink-0 border-b-2 px-3 text-sm -outline-offset-2 ${p.key === here ? 'border-brand font-semibold text-text' : 'border-transparent text-text-muted hover:text-text'}`}
                >
                  {p.label}
                  {Boolean(p.badge) && (
                    <span className="ml-1.5 border border-brand/50 px-1 font-mono text-[11px] text-brand">
                      {p.badge}
                    </span>
                  )}
                </button>
              ))}
            </nav>
          )}
          <div className={here === 'map' || here === 'twin' ? '' : 'px-4 py-5 lg:px-6'}>
            {(loading || configError || !cur) && <h1 className="sr-only">{title}</h1>}
            {loading || (unsure && here !== 'account') ? (
              <Wait what="settings and sign-in" className="p-4" />
            ) : configError && cur && (here === 'map' || here === 'twin' || here === 'ready') ? (
              <>
                <p
                  role="alert"
                  className={`border border-critical/50 bg-critical/10 p-3 ${here === 'ready' ? 'mb-4' : 'm-4'}`}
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
                  <button className={primary} onClick={() => go('/app/you/account')}>
                    {t('Authority sign-in')}
                  </button>
                  <button className={btn} onClick={() => go('/app/respond/report')}>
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
