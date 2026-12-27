import { indiaHour } from '../../shared/outlook';
import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowRight,
  Box,
  BriefcaseMedical,
  CloudLightning,
  CloudRain,
  Cpu,
  ExternalLink,
  FileText,
  Flame,
  House,
  Layers,
  Mountain,
  PhoneCall,
  Play,
  Plus,
  ShieldAlert,
  Sparkles,
  Sun,
  Tornado,
  TriangleAlert,
  Truck,
  Users,
  Waves,
} from 'lucide-react';
import L from 'leaflet';
import { nice, t, when } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { go } from '../../lib/router';
import { useGet, useListing } from '../../lib/useApi';
import { EDGE, mark, incidentMarker } from '../../lib/localMap';
import { PLACE_KINDS } from '../../shared/places';
import Outlook from '../../components/Outlook';
import { placeName, usePlaceState } from '../../components/Place';
import LocalMap from '../../components/LocalMap';
import { api } from '../../lib/api';
import { btn, Head, Loading, Practice, primary, Priority } from '../../components/ui';
import { AgentStream, factorText, STRENGTH } from '../../components/Plan';
import type { CommandPlan } from '../../shared/agents';
import { HAZARDS, HAZARD_NOW, NOW } from '../../shared/hazards';
import { PRIORITIES } from '../../shared/incidents';
import type { Incident } from './IncidentsPanel';

export interface Summary {
  openByPriority: Record<string, number>;
  unassigned: number;
  mine: number;
  reportsWaiting: number;
  inventory: { records: number; units: number; allocated: number };
  shelters: { records: number; withSpace: number; capacityUnknown: number };
}
/** One figure and where it leads. A row, not a card: the numbers line up and can be compared. */
const Figure = ({
  value,
  label,
  to,
  warn,
}: {
  value: React.ReactNode;
  label: string;
  to: string;
  warn?: boolean;
}) => (
  <li>
    <button
      onClick={() => go(to)}
      className="group flex w-full items-baseline gap-3 px-3 py-2.5 text-left hover:bg-surface-2"
    >
      <span
        className={`min-w-14 text-right text-2xl font-semibold tabular-nums ${warn ? 'text-warning' : ''}`}
      >
        {value}
      </span>
      <span className="grow text-sm">
        {label}
        {warn && <b className="ml-1 text-xs text-warning">{t('needs attention')}</b>}
      </span>
      <ArrowRight
        size={14}
        aria-hidden
        className="shrink-0 self-center text-text-muted group-hover:text-text"
      />
    </button>
  </li>
);
const BAR: Record<string, string> = {
  critical: 'bg-critical',
  high: 'bg-warning',
  medium: 'bg-info',
  low: 'bg-text-muted',
};

const TONE = {
  bad: 'text-critical border-critical/50 bg-critical/10',
  info: 'text-brand border-brand/50 bg-brand/10',
  good: 'text-safe border-safe/50 bg-safe/10',
  none: 'text-text-muted border-op-border bg-surface-2',
};
/** The original command cards. The tag says where the figure comes from. */
const Stat = ({
  label,
  value,
  sub,
  tag,
  tone,
  icon: Icon,
  to,
}: {
  label: string;
  value: React.ReactNode;
  sub: string;
  tag: string;
  tone: keyof typeof TONE;
  icon: typeof Truck;
  to: string;
}) => (
  <li>
    <button
      onClick={() => go(to)}
      className="panel group flex h-full w-full flex-col p-4 text-left hover:border-brand"
    >
      <span className="mb-3 flex items-center gap-3">
        <span aria-hidden className={`border p-2.5 ${TONE[tone]}`}>
          <Icon size={22} />
        </span>
        <span className="min-w-0">
          <span className="block text-[13px] text-text-muted">{label}</span>
          <span className="block wrap-anywhere font-display text-[26px] font-semibold leading-tight tabular-nums">
            {value}
          </span>
        </span>
      </span>
      <span className="mt-auto flex w-full flex-wrap items-baseline justify-between gap-x-3 border-t border-op-border pt-2 text-xs">
        <span>{sub}</span>
        <span className="text-[11px] text-text-muted">{tag}</span>
      </span>
    </button>
  </li>
);
type LayerKey = 'incidents' | 'reports' | 'shelter' | 'hospital' | 'stations' | 'photo';
interface Point {
  lat: number;
  lng: number;
  name: string;
}
const LOOK: [string, string, typeof Truck][] = [
  ['heavy_rain', '', CloudRain],
  ['urban_flood', 'flood waterlogging', Waves],
  ['cyclone', 'storm_damage', Tornado],
  ['heatwave', '', Sun],
  ['earthquake', '', Activity],
  ['urban_fire', 'fire', Flame],
  ['landslide', 'landslide', Mountain],
  ['lightning', '', CloudLightning],
];
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
/** Records created on each of the last seven days, counted from the list on this page. */
function Trend({ dates, label }: { dates: string[]; label: string }) {
  const days = [...Array(7)].map((_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - 6 + i);
      return d;
    }),
    by = new Map<string, number>();
  dates.forEach(x => {
    const k = dayKey(new Date(x));
    by.set(k, (by.get(k) ?? 0) + 1);
  });
  const n = days.map(d => by.get(dayKey(d)) ?? 0),
    top = Math.max(4, Math.ceil(Math.max(...n) / 4) * 4),
    [at, setAt] = useState<number | null>(null);
  const x = (i: number) => 34 + i * 45,
    y = (v: number) => 172 - (v / top) * 154,
    line = n.map((v, i) => `${i ? 'L' : 'M'}${x(i)} ${y(v)}`).join('');
  const day = (d: Date, long = false) =>
    d.toLocaleDateString(
      document.documentElement.lang === 'ta' ? 'ta-IN' : 'en-IN',
      long ? { day: 'numeric', month: 'short' } : { weekday: 'short' },
    );
  return (
    <figure>
      <svg
        viewBox="0 0 320 196"
        className="w-full"
        role="img"
        aria-label={`${label}: ${n.map((v, i) => `${day(days[i], true)} ${v}`).join(', ')}`}
      >
        {[0, 1, 2, 3, 4].map(i => (
          <g key={i}>
            <line
              x1={34}
              x2={304}
              y1={y((top * i) / 4)}
              y2={y((top * i) / 4)}
              stroke="var(--color-op-border)"
              strokeWidth={i ? 0.7 : 1.2}
            />
            <text
              x={27}
              y={y((top * i) / 4) + 3}
              textAnchor="end"
              fontSize="9"
              fill="var(--color-text-muted)"
            >
              {(top * i) / 4}
            </text>
          </g>
        ))}
        <path d={`${line}L304 172L34 172Z`} fill="var(--color-brand)" opacity=".16" />
        <path
          d={line}
          pathLength={1}
          className="draw"
          fill="none"
          stroke="var(--color-brand)"
          strokeWidth={2}
          strokeLinejoin="round"
        />
        {n.map((v, i) => (
          <g key={i} onMouseEnter={() => setAt(i)} onMouseLeave={() => setAt(null)}>
            <rect x={x(i) - 22} y={8} width={44} height={184} fill="transparent" />
            {at === i && (
              <line x1={x(i)} x2={x(i)} y1={18} y2={172} stroke="var(--color-text-muted)" strokeWidth=".7" />
            )}
            <circle
              cx={x(i)}
              cy={y(v)}
              r={at === i ? 5 : 4}
              fill="var(--color-brand)"
              stroke="var(--color-surface)"
              strokeWidth={2}
            />
            <text x={x(i)} y={189} textAnchor="middle" fontSize="9.5" fill="var(--color-text-muted)">
              {day(days[i])}
            </text>
          </g>
        ))}
      </svg>
      <figcaption className="mt-1 min-h-5 text-xs text-text-muted">
        {at === null ? (
          label
        ) : (
          <>
            <b className="text-text">{n[at]}</b> · {day(days[at], true)}
          </>
        )}
      </figcaption>
    </figure>
  );
}
let recent: { who: string; at: number; plan: CommandPlan } | null = null; // coming back to this page within two minutes does not run the agents again
function Agents({ who }: { who: string }) {
  const [plan, setPlan] = useState<CommandPlan | null>(
    recent && recent.who === who && Date.now() - recent.at < 120_000 ? recent.plan : null,
  );
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (plan) return;
    let live = true;
    api<{ plan: CommandPlan }>('/ai/command', {
      method: 'POST',
      body: { mode: 'live', useModel: false },
    }).then(
      r => {
        recent = { who, at: Date.now(), plan: r.plan };
        if (live) setPlan(r.plan);
      },
      e => live && setErr((e as Error).message),
    );
    return () => {
      live = false;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const top = plan?.ranked[0],
    rec = plan?.evidence.find(e => e.ref === top?.ref);
  return (
    <>
      <section aria-labelledby="hm-ai" className="panel p-4">
        <Head icon={Sparkles} title={t('AI situation summary')} id="hm-ai">
          <button className={btn} onClick={() => go('/app/respond/authority')}>
            {t('Open Authority HQ')}
          </button>
        </Head>
        {err ? (
          <p role="alert" className="text-sm">
            {err}
          </p>
        ) : !plan ? (
          <p role="status" className="text-sm">
            {t('The agents are reading your records…')}
          </p>
        ) : !rec || !top ? (
          <p className="text-sm">
            {t(
              'No open incident or unread report was found in your area. This does not mean there is no hazard.',
            )}
          </p>
        ) : (
          <div className="space-y-2 text-sm">
            <p>
              {t('Needs attention first:')} <b>{rec.title}</b>
            </p>
            <ul className="list-disc pl-5">
              {top.factors.map((f, i) => (
                <li key={i}>{factorText(f)}</li>
              ))}
            </ul>
            <p className="text-text-muted">
              {t('Evidence strength: {0}. Fixed rules wrote this from {1} records. A person decides.', [
                t(STRENGTH[plan.strength]),
                plan.evidence.filter(e => e.kind !== 'history').length,
              ])}
            </p>
          </div>
        )}
      </section>
      <section aria-labelledby="hm-3a" className="panel p-4">
        <Head icon={Cpu} title={t('3-agent activity feed')} id="hm-3a" />
        {plan ? (
          <AgentStream plan={plan} />
        ) : (
          <p className="text-sm text-text-muted">{err ? t('No activity to show.') : t('Loading…')}</p>
        )}
      </section>
    </>
  );
}

/** The first page: where things are, then what is waiting. What it shows depends on the person's permissions; every number comes from the server. */
export default function HomePanel({ sum: s, tick }: { sum: Summary | undefined; tick: number }) {
  const { me, may, config, who } = useAuth();
  const staff =
    may('incidents.read') || may('reports.read') || may('resources.read') || may('facilities.read_detail');
  const place = usePlaceState().spot;
  const alerts = useListing<{ id: string; event: string | null; headline: string | null }>('/alerts/active');
  const caseList = useListing<Incident>(may('incidents.read') ? '/incidents' : null, [tick]),
    cases = caseList.value?.data ?? [],
    incidents = cases.filter(i => i.status !== 'closed');
  const reportList = useListing<{
      id: string;
      hazardType: string;
      lat: number;
      lng: number;
      createdAt: string;
    }>('/reports/public', [tick]),
    reports = reportList.value?.data ?? [];
  const pending = useListing<{ status: string }>(
    may('roles.verify') ? '/admin/assignments' : null,
  ).value?.data.filter(a => a.status === 'pending').length;
  const rev = useGet<{ counts: { status: string; n: number }[] }>(
    may('hydrology.validation.read') ? '/validation/hydrology/revisions' : null,
  )
    .value?.counts.filter(c => c.status === 'open')
    .reduce((a, c) => a + c.n, 0);
  const open = s ? (Object.values(s.openByPriority) as number[]).reduce((a, b) => a + b, 0) : 0;
  const n = alerts.value?.data.length ?? 0,
    linked = Boolean((alerts.value as { connected?: boolean } | null)?.connected);
  const small = (x: string) => <span className="text-lg">{x}</span>; // words in place of a number that would mislead
  /** A figure from a list: nothing before the list has come, and "not known" when it failed. */
  const from = (l: { value: unknown; error: string | null }, v: () => React.ReactNode) =>
    l.value ? v() : l.error ? small(t('Not known')) : <Loading />;
  const entered = config?.demo ? t('Practice records') : t('Entered by staff');
  const placed = incidents.filter(i => i.lat != null);
  const critical = s?.openByPriority.critical ?? 0;
  const careList = useListing<{
      id: string;
      name: string;
      lat: number | null;
      lng: number | null;
      kind: string;
      capacityAvailable: number | null;
    }>(may('facilities.read_detail') ? '/facility-admin' : '/facilities', [tick]),
    care = careList.value?.data ?? [];
  const beds = care.filter(f => f.kind === 'hospital'),
    relief = care.filter(f => f.kind === 'shelter');
  const gauges =
      useListing<{ name: string; lat: number; lon: number; quantity: string; lastLocal: string }>(
        may('hydrology.validation.read') ? '/validation/hydrology/stations' : null,
      ).value?.data ?? [],
    newest = gauges
      .filter(x => x.quantity !== 'river_water_level_m' && x.lastLocal)
      .map(x => x.lastLocal.slice(0, 10))
      .sort()
      .at(-1);
  const [on, setOn] = useState<Set<LayerKey>>(
      () => new Set<LayerKey>(['incidents', 'reports', 'shelter', 'photo']),
    ),
    [mapped, setMapped] = useState<Point[]>([]),
    [panel, setPanel] = useState(() => matchMedia('(min-width: 640px)').matches);
  const drills = may('simulation.access') && Boolean(config?.features.simulation);
  useEffect(() => {
    let live = true;
    api<GeoJSON.FeatureCollection<GeoJSON.Point>>('/basemap/osm-infrastructure', { auth: false }).then(
      g =>
        live &&
        setMapped(
          g.features
            .filter(f => f.properties!.k === 'hospital')
            .map(f => ({
              lat: f.geometry.coordinates[1],
              lng: f.geometry.coordinates[0],
              name: f.properties!.n ?? t('unnamed'),
            })),
        ),
      () => {},
    );
    return () => {
      live = false;
    };
  }, []);
  const flip = (k: LayerKey) =>
    setOn(o => {
      const n = new Set(o);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  const LAYERS: [LayerKey, string, string, boolean][] = [
    ['incidents', t('Open incidents'), 'var(--color-critical)', may('incidents.read')],
    ['reports', t('Citizen reports'), '#f4b247', true],
    ['shelter', t('Shelters'), '#35c46a', true],
    ['hospital', t('Hospitals'), PLACE_KINDS.hospital.colour, true],
    ['stations', t('River and rain gauges'), '#27c4e8', gauges.length > 0],
    ['photo', t('Satellite photo'), 'transparent', true],
  ];
  const ACTIONS: [typeof Truck, string, string, boolean][] = [
    [
      Plus,
      may('incidents.write') ? t('Create an incident') : t('Report an incident'),
      may('incidents.write') ? '/app/respond/incidents' : '/app/respond/report',
      true,
    ],
    [Truck, t('Allocate resources'), '/app/respond/fleet', may('resources.read')],
    [Play, t('Run a simulation'), '/app/research/simulation', drills],
    [FileText, t('Read the reports queue'), '/app/respond/queue', may('reports.read')],
    [Layers, t('Plan a route'), '/app/maps/map', true],
    [Users, t('Find a relief centre'), '/app/prepare/shelters', !may('reports.read')],
  ];
  const danger = (
    <section className="flex flex-wrap items-center gap-3 border border-critical/40 bg-critical/8 px-4 py-2 text-sm">
      <PhoneCall size={20} aria-hidden className="text-critical" />
      <p className="grow basis-64">
        <b>{t('In danger? Call 112.')}</b>{' '}
        {t('ResQNet does not send help. It stores reports for authorised staff to read.')}
      </p>
      <button onClick={() => go('/app/respond/report')} className={primary}>
        {t('Report an incident')}
      </button>
    </section>
  ); // first for a visitor; staff see the map first
  return (
    <div className="space-y-5">
      {!staff && danger}
      <section aria-labelledby="hm-next">
        <h2 id="hm-next" className="mb-3 text-xl font-semibold tracking-tight">
          {t('What may happen here in the next 7 days')}
        </h2>
        <Outlook full={false} />
      </section>
      <section aria-labelledby="hm-m">
        <h2 id="hm-m" className="sr-only">
          {t('Situation map')}
        </h2>
        <LocalMap
          label={t('Map of open incidents and human-verified reports')}
          key={`${place.lat},${place.lng}`}
          center={[place.lat, place.lng]}
          zoom={11}
          chennai
          photo={on.has('photo')}
          className="h-[24rem] lg:h-[30rem] 2xl:h-[36rem]"
          deps={[on, incidents.length, reports.length, care.length, gauges.length, mapped]}
          draw={g => {
            const dot = (p: { lat: number; lng: number }, color: string, tip: string, r = 5) => {
              const x = document.createElement('span');
              x.textContent = tip;
              L.circleMarker([p.lat, p.lng], {
                radius: r,
                color: EDGE,
                weight: 1.2,
                fillColor: color,
                fillOpacity: 1,
              })
                .bindTooltip(x)
                .addTo(g);
            };
            const city = document.createElement('span');
            city.textContent = placeName(place);
            L.marker([place.lat, place.lng], {
              interactive: false,
              keyboard: false,
              icon: L.divIcon({ className: 'map-city', html: city, iconSize: [0, 0] }),
            }).addTo(g);
            if (on.has('stations'))
              gauges.forEach(s =>
                dot(
                  { lat: s.lat, lng: s.lon },
                  mark(),
                  `${s.name}: ${s.quantity === 'river_water_level_m' ? t('river level') : t('rain')}. ${t('Past records only')}`,
                ),
              );
            if (on.has('hospital'))
              mapped.forEach(p =>
                dot(
                  p,
                  PLACE_KINDS.hospital.colour,
                  `${p.name}. ${t('Mapped by OpenStreetMap volunteers. A place may be closed, moved or missing.')}`,
                  4,
                ),
              );
            if (on.has('shelter'))
              relief
                .filter(f => f.lat != null)
                .forEach(f => dot({ lat: f.lat!, lng: f.lng! }, '#35c46a', f.name, 7));
            if (on.has('reports'))
              reports.forEach(r =>
                dot(
                  r,
                  '#f4b247',
                  t('{0}: report checked by a person, approximate place', [nice(r.hazardType)]),
                  8,
                ),
              );
            if (on.has('incidents'))
              placed.forEach(i => incidentMarker(i, () => go(`/app/respond/incidents?id=${i.id}`)).addTo(g));
          }}
        >
          <div className="absolute left-3 top-3 z-[1000] w-48 border border-op-border bg-surface/92 text-[13px] shadow-lg">
            <button
              className="flex min-h-9 w-full items-center gap-2 px-3 text-left font-semibold"
              aria-expanded={panel}
              onClick={() => setPanel(!panel)}
            >
              <Layers size={15} aria-hidden className="shrink-0 text-brand" />
              {t('Map layers')}
            </button>
            {panel && (
              <ul className="border-t border-op-border px-3 py-1">
                {LAYERS.filter(l => l[3]).map(([k, l, c]) => (
                  <li key={k}>
                    <label className="flex min-h-8 items-center gap-2">
                      <input type="checkbox" checked={on.has(k)} onChange={() => flip(k)} />
                      <span className="grow">{l}</span>
                      {k !== 'photo' && (
                        <span
                          aria-hidden
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: c }}
                        />
                      )}
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div className="absolute right-3 top-3 z-[1000] flex gap-2 max-sm:flex-col max-sm:items-end">
            <button className={`${btn} shadow-lg`} onClick={() => go('/app/maps/twin')}>
              <Box size={14} aria-hidden className="mr-1 inline" />
              3D
            </button>
            <button className={`${btn} shadow-lg`} onClick={() => go('/app/maps/map')}>
              {t('Expand view')} →
            </button>
          </div>
        </LocalMap>
        {!caseList.loading && !reportList.loading && placed.length + reports.length === 0 && (
          <p className="mt-1 text-sm text-text-muted">
            {t('Nothing is placed on the map now. An empty map does not mean there is no hazard.')}
          </p>
        )}
      </section>
      {staff && (
        <div className="border-t border-op-border pt-4">
          <h2 className="text-xl font-semibold tracking-tight">{t('Records of your area')}</h2>
          <p className="text-sm text-text-muted">
            {t(
              'These figures belong to the area of your role. They do not change with the place chosen above.',
            )}{' '}
            {config?.demo && t('All of them are made up for practice.')}
          </p>
        </div>
      )}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5" data-testid="stat-cards">
        {may('incidents.read') ? (
          <Stat
            label={t('Active incidents')}
            value={s ? open : <Loading />}
            sub={s ? t('{0} critical', [critical]) : t('Loading…')}
            tag={entered}
            tone={critical ? 'bad' : 'info'}
            icon={TriangleAlert}
            to="/app/respond/incidents"
          />
        ) : (
          <Stat
            label={t('Verified reports')}
            value={from(reportList, () => reports.length || small(t('None yet')))}
            sub={
              !reportList.value
                ? ''
                : reports.length
                  ? t('Checked by a person')
                  : t('No report has been checked by a person')
            }
            tag={t('Citizen reports')}
            tone="info"
            icon={TriangleAlert}
            to="/app/maps/map"
          />
        )}
        {may('resources.read') ? (
          <Stat
            label={t('Resources set aside')}
            value={s ? s.inventory.allocated.toLocaleString() : <Loading />}
            sub={s ? t('of {0} units in stock', [s.inventory.units.toLocaleString()]) : t('Loading…')}
            tag={entered}
            tone="info"
            icon={Truck}
            to="/app/respond/fleet"
          />
        ) : (
          <Stat
            label={t('Official alerts')}
            value={from(alerts, () => (linked ? n : small(t('Not connected'))))}
            sub={
              n
                ? t('Read the official text')
                : linked
                  ? t('None in the connected feed')
                  : t('Check IMD and TNSDMA')
            }
            tag={t('Official sources only')}
            tone={n ? 'bad' : 'none'}
            icon={ShieldAlert}
            to="/app/maps/map"
          />
        )}
        <Stat
          label={t('Shelters')}
          value={from(
            careList,
            () => (s ? s.shelters.records : relief.length) || small(t('No verified data')),
          )}
          sub={
            !careList.value
              ? ''
              : s?.shelters.records
                ? s.shelters.capacityUnknown === s.shelters.records
                  ? t('Free places not reported')
                  : t('{0} with free places', [s.shelters.withSpace])
                : relief.length
                  ? t('Verified centres')
                  : t('Ask 1077 for an open centre')
          }
          tag={
            staff
              ? config?.demo
                ? t('Practice records')
                : t('Staff entries and unchecked lists')
              : t('Verified only')
          }
          tone="info"
          icon={House}
          to="/app/prepare/shelters"
        />
        <Stat
          label={t('Hospitals')}
          value={from(careList, () => beds.length || small(t('See the map')))}
          sub={
            beds.length
              ? t('{0} report free beds', [beds.filter(b => b.capacityAvailable).length])
              : t('Mapped hospitals near you. Free beds are not known.')
          }
          tag={beds.length ? (staff ? entered : t('Verified only')) : t('OpenStreetMap')}
          tone="info"
          icon={BriefcaseMedical}
          to="/app/prepare/hospitals"
        />
        <RainStat newest={newest} />
      </ul>
      <div className="grid gap-4 md:grid-cols-[repeat(auto-fit,minmax(18rem,1fr))]">
        <section aria-labelledby="hm-z" className="panel p-4">
          <Head icon={ShieldAlert} title={t('Hazard overview')} id="hm-z">
            <button className={btn} onClick={() => go('/app/hazards/register')}>
              {t('All hazards')}
            </button>
          </Head>
          <ul className="divide-y divide-op-border text-sm">
            {LOOK.map(([k, type, Icon]) => {
              const live = incidents.filter(i => type.split(' ').includes(i.hazardType)).length;
              return (
                <li key={k} className="flex min-h-9 items-center gap-3">
                  <Icon size={17} aria-hidden className="shrink-0 text-brand" />
                  <span className="grow">{t(HAZARDS.find(x => x.key === k)!.name)}</span>
                  {live > 0 ? (
                    <span className="border border-critical/60 bg-critical/10 px-2 text-xs font-semibold text-critical">
                      {t('{0} open in your area', [live])}
                    </span>
                  ) : (
                    <span className="text-xs text-text-muted">{t(NOW[HAZARD_NOW[k][0]][0])}</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
        {(may('incidents.read') || reports.length > 0) && (
          <section aria-labelledby="hm-t" className="panel p-4">
            <Head
              icon={Activity}
              title={may('incidents.read') ? t('Incident trend') : t('Report trend')}
              id="hm-t"
            />
            {!(may('incidents.read') ? caseList : reportList).value ? (
              <div role="status" className="skeleton h-44">
                <span className="sr-only">{t('Loading…')}</span>
              </div>
            ) : (
              <Trend
                dates={(may('incidents.read') ? cases : reports).map(x => x.createdAt)}
                label={
                  may('incidents.read')
                    ? t('Incidents opened on each of the last 7 days')
                    : t('Verified reports sent on each of the last 7 days')
                }
              />
            )}
          </section>
        )}
        <section aria-labelledby="hm-q" className="panel p-4">
          <Head icon={Play} title={t('Quick actions')} id="hm-q" />
          <ul className="space-y-2">
            {ACTIONS.filter(x => x[3]).map(([Icon, l, to]) => (
              <li key={l}>
                <button
                  onClick={() => go(to)}
                  className="flex min-h-11 w-full items-center gap-3 border border-brand/40 bg-brand/5 px-3 text-left text-sm font-medium hover:border-brand hover:bg-brand/12"
                >
                  <Icon size={17} aria-hidden className="text-brand" />
                  {l}
                  <ArrowRight size={14} aria-hidden className="ml-auto text-text-muted" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {staff && danger}
      {may('simulation.access') && config?.features.simulation && (
        <section aria-labelledby="hm-c" className="panel flex flex-wrap items-center gap-4 p-4">
          <span aria-hidden className="border border-brand/50 bg-brand/10 p-2.5 text-brand">
            <Sparkles size={20} />
          </span>
          <div className="grow basis-72">
            <h2 id="hm-c" className="text-[15px] font-semibold">
              {t('Cascading impact analysis')}
            </h2>
            <p className="text-sm text-text-muted">
              {t(
                'Follow a disaster from power to hospitals, roads and relief centres, and compare what each response would save.',
              )}
            </p>
          </div>
          <button
            className="flex items-center gap-2 text-sm font-semibold text-brand hover:underline"
            onClick={() => go('/app/research/cascading')}
          >
            {t('Launch Cascading AI workbench')}
            <ArrowRight size={15} aria-hidden />
          </button>
        </section>
      )}
      <div
        className={`grid grid-cols-1 items-start gap-5 ${may('ai.use') && me ? 'xl:grid-cols-[minmax(0,1fr)_24rem]' : ''}`}
      >
        {may('ai.use') && me && (
          <div className="space-y-5">
            <Agents who={who} />
          </div>
        )}
        <div className="space-y-6">
          {staff && !s && (
            <p role="status" className="text-sm">
              {t('Loading {0}…', [t("your area's figures")])}
            </p>
          )}
          {may('incidents.read') && (
            <section aria-labelledby="hm-r" className="panel p-4">
              <Head icon={ShieldAlert} title={t('Recent incidents')} id="hm-r">
                <button
                  className="text-xs font-semibold text-brand hover:underline"
                  onClick={() => go('/app/respond/incidents')}
                >
                  {t('View all')}
                </button>
              </Head>
              {!caseList.value ? (
                caseList.error ? (
                  <p role="alert" className="text-sm">
                    {caseList.error}
                  </p>
                ) : (
                  <Loading />
                )
              ) : incidents.length === 0 ? (
                <p className="text-sm text-text-muted">{t('No open incidents.')}</p>
              ) : (
                <ul className="space-y-2">
                  {[...incidents]
                    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
                    .slice(0, 4)
                    .map(i => (
                      <li key={i.id}>
                        <button
                          onClick={() => go(`/app/respond/incidents?id=${i.id}`)}
                          className="flex w-full items-start gap-2 border border-op-border bg-bg p-3 text-left text-sm hover:border-brand"
                        >
                          <span className="grow">
                            <b className="block">
                              #{i.number} {i.title}
                            </b>
                            <span className="text-xs text-text-muted">
                              {i.areaName} · {nice(i.status)} <Practice />
                            </span>
                          </span>
                          <Priority p={i.priority} />
                        </button>
                      </li>
                    ))}
                </ul>
              )}
            </section>
          )}
          {s && (
            <section aria-labelledby="hm-w">
              <h2 id="hm-w" className="mb-2 text-lg font-semibold">
                {t('Your area now')}
              </h2>
              <div className="panel">
                {may('incidents.read') && (
                  <div className="border-b border-op-border p-3">
                    <p className="text-sm">
                      <b className="text-2xl tabular-nums">{open}</b>{' '}
                      {open === 1 ? t('open incident') : t('open incidents')}
                    </p>
                    {open > 0 && (
                      <>
                        <div aria-hidden className="mt-2 flex h-2.5 gap-0.5 overflow-hidden">
                          {[...PRIORITIES]
                            .reverse()
                            .filter(p => s.openByPriority[p])
                            .map(p => (
                              <span key={p} className={BAR[p]} style={{ flexGrow: s.openByPriority[p] }} />
                            ))}
                        </div>
                        <ul className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm">
                          {[...PRIORITIES]
                            .reverse()
                            .filter(p => s.openByPriority[p])
                            .map(p => (
                              <li key={p} className="tabular-nums">
                                {s.openByPriority[p]} <Priority p={p} />
                              </li>
                            ))}
                        </ul>
                      </>
                    )}
                  </div>
                )}
                <ul className="divide-y divide-op-border">
                  {may('incidents.read') && (
                    <>
                      <Figure value={s.mine} label={t('assigned to you')} to="/app/respond/incidents" />
                      <Figure
                        value={s.unassigned}
                        label={t('open with nobody assigned')}
                        to="/app/respond/incidents"
                        warn={s.unassigned > 0}
                      />
                    </>
                  )}
                  {may('reports.read') && (
                    <Figure
                      value={s.reportsWaiting}
                      label={t('citizen reports nobody has read')}
                      to="/app/respond/queue"
                      warn={s.reportsWaiting > 0}
                    />
                  )}
                  {may('resources.read') && (
                    <Figure
                      value={s.inventory.allocated.toLocaleString()}
                      label={t('of {0} units set aside, from {1} stock records', [
                        s.inventory.units.toLocaleString(),
                        s.inventory.records,
                      ])}
                      to="/app/respond/inventory"
                    />
                  )}
                  {may('facilities.read_detail') && (
                    <Figure
                      value={
                        s.shelters.records > (s.shelters.capacityUnknown ?? 0)
                          ? s.shelters.withSpace
                          : t('Not known')
                      }
                      label={
                        s.shelters.capacityUnknown
                          ? t('of {0} relief centres report free places; {1} have not reported', [
                              s.shelters.records,
                              s.shelters.capacityUnknown,
                            ])
                          : t('of {0} relief centres report free places', [s.shelters.records])
                      }
                      to="/app/respond/centres"
                    />
                  )}
                  {pending !== undefined && (
                    <Figure
                      value={pending}
                      label={t('role requests to verify')}
                      to="/app/admin/people"
                      warn={pending > 0}
                    />
                  )}
                  {rev !== undefined && (
                    <Figure
                      value={rev}
                      label={t('gauge readings the publisher changed or withdrew')}
                      to="/app/hazards/hydrology"
                      warn={rev > 0}
                    />
                  )}
                </ul>
              </div>
            </section>
          )}
          <section aria-labelledby="hm-o">
            <h2 id="hm-o" className="mb-1 text-lg font-semibold">
              {t('Official alerts')}
            </h2>
            {n > 0 ? (
              <ul className="list-disc pl-5 text-sm">
                {alerts.value!.data.map(a => (
                  <li key={a.id}>
                    {a.event}: {a.headline}{' '}
                    <button className="underline" onClick={() => go('/app/maps/map')}>
                      {t('details')}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                <p className="text-sm">
                  {alerts.error
                    ? t('The alert list could not be loaded.')
                    : linked
                      ? t('No official alert is active in the connected feed.')
                      : t('No official alert feed is connected.')}{' '}
                  {t(
                    'This does not mean there is no hazard. Follow TNSDMA, IMD and the national alert site.',
                  )}
                </p>
                <a
                  href="https://sachet.ndma.gov.in/"
                  target="_blank"
                  rel="noreferrer"
                  className={`${btn} mt-2 inline-flex items-center gap-1.5`}
                >
                  {t('National alerts (SACHET, NDMA)')}
                  <ExternalLink size={13} aria-hidden />
                  <span className="sr-only">{t('(opens in a new tab)')}</span>
                </a>
              </>
            )}
          </section>
          {!me && (
            <p className="text-sm text-text-muted">
              {t('Staff see incidents, resources and analysis after')}{' '}
              <button className="underline" onClick={() => go('/app/you/account')}>
                {t('signing in')}
              </button>
              .
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

/** Rain expected at the chosen place by the weather model, always named as a model. Without it, the card says what is missing. */
function RainStat({ newest }: { newest: string | null | undefined }) {
  const p = usePlaceState().spot,
    got = useGet<{
      stale: boolean;
      fetchedAt: string;
      data: {
        current: { time: string; temperatureC: number };
        hourly: { time: string[]; precipitation: (number | null)[] };
      };
    }>(`/open/weather?lat=${p.lat}&lng=${p.lng}`),
    w = got.value?.data;
  if (!w)
    return (
      <Stat
        label={t('Rainfall (24 h)')}
        value={got.loading ? <Loading /> : <span className="text-lg">{t('Not known')}</span>}
        sub={newest ? t('Newest gauge record held: {0}', [newest]) : t('No live gauge is connected')}
        tag={t('No live source')}
        tone="none"
        icon={CloudRain}
        to="/app/hazards/weather"
      />
    );
  const i = w.hourly.time.findIndex(x => x >= indiaHour()),
    mm =
      Math.round(10 * w.hourly.precipitation.slice(i, i + 24).reduce((a: number, b) => a + (b ?? 0), 0)) / 10;
  return (
    <Stat
      label={t('Rain, next 24 hours')}
      value={`${mm} mm`}
      sub={
        got.value!.stale
          ? t('{0}, saved forecast of {1}', [placeName(p) || t('Chosen point'), when(got.value!.fetchedAt)])
          : t('{0}, {1}°C now', [placeName(p) || t('Chosen point'), Math.round(w.current.temperatureC)])
      }
      tag={t('Weather model, not a gauge')}
      tone={mm >= 65 ? 'bad' : 'info'}
      icon={CloudRain}
      to="/app/hazards/weather"
    />
  );
}
