import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowRight,
  Brain,
  Building2,
  ChevronRight,
  CircleCheck,
  FileCheck2,
  GitBranch,
  Languages,
  LocateFixed,
  LockKeyhole,
  MapPin,
  Menu,
  Phone,
  Radio,
  Satellite,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  WifiOff,
  X,
} from 'lucide-react';
import Outlook from '../components/Outlook';
import { NonOfficialNotice } from '../components/Provenance';
import { LangButton, Logo, ThemeSelect } from '../components/Chrome';
import { useAuth } from '../lib/auth';
import { t } from '../lib/i18n';
import { useDark } from '../lib/prefs';
import { useListing } from '../lib/useApi';
import { HAZARDS } from '../shared/hazards';
import HazardScene from './HazardScene';
import LayerStack from './LayerStack';
import AgentNetwork from './AgentNetwork';
const LocalMap = lazy(() => import('../components/LocalMap'));

const CENTRE: [number, number] = [12.993, 80.2285],
  ZOOM = 13;
type Pin = {
  name: string;
  type: 'critical' | 'advisory' | 'info';
  lat: number;
  lng: number;
  details: string;
};
/** An invented example of what the map shows during a drill. It is labelled as an example on the page. */
const PINS: Pin[] = [
  {
    name: 'Velachery: flood watch',
    type: 'critical',
    lat: 12.9785,
    lng: 80.2205,
    details: 'Citizens report water near the bus stand. An officer has opened an incident.',
  },
  {
    name: 'Guindy subway: under water',
    type: 'critical',
    lat: 13.0067,
    lng: 80.2117,
    details: 'The route planner is told to keep out of this circle.',
  },
  {
    name: 'Kotturpuram: river stage',
    type: 'advisory',
    lat: 13.0231,
    lng: 80.2411,
    details: 'A what-if run shows which services depend on this substation.',
  },
  {
    name: 'Taramani canal: pumps',
    type: 'info',
    lat: 12.9863,
    lng: 80.2432,
    details: 'Two pumps are set aside for this incident.',
  },
  {
    name: 'Rescue boats: standing by',
    type: 'critical',
    lat: 12.9905,
    lng: 80.2075,
    details: 'The planning agent suggests two boats. A person decides.',
  },
  {
    name: 'Relief centre: places free',
    type: 'info',
    lat: 12.9905,
    lng: 80.2255,
    details: 'Staff typed in 120 free places an hour ago.',
  },
];
const TONE: Record<Pin['type'], { dot: string; text: string; label: string }> = {
  critical: { dot: 'bg-critical', text: 'text-critical', label: 'Critical' },
  advisory: { dot: 'bg-warning', text: 'text-warning', label: 'Advisory' },
  info: { dot: 'bg-brand', text: 'text-brand', label: 'Info' },
};
const WORKFLOW: [string, string][] = [
  [
    'Sense',
    'Take in citizen reports, staff entries, weather models, satellite pictures and past hazard records.',
  ],
  ['Fuse', 'Put records from different sources on one map, each with its source and date.'],
  ['Assess', 'Rank what needs attention with points anyone can check, and trace what depends on what.'],
  ['Simulate', 'Run what-if scenarios on real terrain, roads and mapped places.'],
  ['Decide', 'Compare options by what they save, with the evidence beside them.'],
  ['Respond', 'A person assigns people and sets stock aside. Nothing is sent to an emergency service.'],
  [
    'Verify',
    'Every change is kept with its time and author, and a separate check tests each suggested plan.',
  ],
];
const CAPS: [typeof MapPin, string, string][] = [
  [
    MapPin,
    'Maps of places and hazards',
    'Streets and places for all of Tamil Nadu. Around Chennai also terrain, water seen by radar in 2015 and mapped services.',
  ],
  [
    GitBranch,
    'Terrain in 3D and what-if exercises',
    'See how a flood, cyclone, earthquake, fire, landslide or tsunami could spread through power, roads and hospitals.',
  ],
  [
    Brain,
    'Suggestions you can check',
    'Three agents gather records, draft a plan and check it by fixed rules. Each suggestion shows the records behind it.',
  ],
  [
    Radio,
    'Road routes, with their limits',
    'Ways by car, two-wheeler or on foot around places you choose to avoid. Water, closures and traffic of the moment are not known.',
  ],
  [
    Users,
    'Citizen incident reporting',
    'Anyone can report with a place and photos, even without a connection, and follow the report.',
  ],
  [
    Building2,
    'Resource-aware response planning',
    'Boats, pumps, supplies, relief centres and beds, as staff last entered them.',
  ],
];
const TRUST = [
  'The evidence it was derived from',
  'A confidence level, not a false-precision percentage',
  'The affected area',
  'Assumptions the model made',
  'Data freshness and source status',
  'A human approval step',
];
/** What a visitor should know after fifteen seconds. */
const BRIEF: [string, string][] = [
  [
    'What it does',
    'Shows weather, hazards, past disasters and help near any place in Tamil Nadu, and how sure each answer is.',
  ],
  [
    'Who it is for',
    'Households that want to prepare, and staff, students and researchers who practise disaster response.',
  ],
  [
    'Tested on past days',
    'Highest temperature up to 7 days ahead. It did better than simple guesses. Live forecasts are now compared with measurements, but the days are still too few to judge.',
  ],
  [
    'Experimental',
    'Heavy rain up to 5 days ahead, thunder near four airports and forest fires. They miss events and give false alarms.',
  ],
  [
    'Not available',
    'Official warnings, live gauges and dam reports are not connected. River and street floods cannot be forecast.',
  ],
];
const PROBLEM: [string, string][] = [
  [
    'Fragmented signals',
    'Weather, river levels, satellite images and citizen reports each live in a separate system, updated on a separate schedule.',
  ],
  [
    'One picture for an area',
    'ResQNet puts them side by side by area, so staff see one picture instead of five separate dashboards.',
  ],
  [
    'Reasons beside every suggestion',
    'Every suggestion comes with its evidence, confidence and assumptions. A person decides.',
  ],
];

/** True places in the hero picture and what is held about each. Percentages were worked out with the camera that drew the picture. */
const MARKS: { name: string; text: string; wide: [number, number]; tall: [number, number] }[] = [
  {
    name: 'Chembarambakkam reservoir',
    text: 'Water area measured from space, 2018 and 2019',
    wide: [42.5, 64],
    tall: [9, 57],
  },
  {
    name: 'Red Hills reservoir',
    text: 'Water area measured from space, 2018 and 2019',
    wide: [53.6, 51.4],
    tall: [26.6, 47.1],
  },
  {
    name: 'Nandambakkam, Adyar river',
    text: 'Past readings from a government river gauge',
    wide: [60.3, 61.8],
    tall: [37.4, 54.9],
  },
  {
    name: 'Chennai coast',
    text: 'Heights the sea reached in the 2004 tsunami',
    wide: [70, 57.7],
    tall: [56.6, 51],
  },
];
type Shot = [file: string, name: string, text: string, to: string];
const VIEWS: { title: string; text: string; shots: Shot[] }[] = [
  {
    title: 'See the situation',
    text: 'Start from the map. Everything on it has a source, a date and a reason to be there.',
    shots: [
      [
        'home',
        'Overview',
        'Incidents, reports, centres and stock for the areas you are responsible for, on one map.',
        '/app',
      ],
      [
        'twin',
        'Terrain in 3D',
        'Turn the real terrain of Chennai, drop a flood zone on it and see what lies inside.',
        '/app/maps/twin',
      ],
      [
        'studies',
        'Satellite pictures',
        'Radar images from late 2015 and reservoir photos from 2018 and 2019, each with its date.',
        '/app/maps/satellite',
      ],
    ],
  },
  {
    title: 'Think ahead',
    text: 'Ask what would follow, and see how the answer was reached.',
    shots: [
      [
        'cascading',
        'Chains of failure',
        'Follow a failure from a substation to hospitals, roads and relief centres, hour by hour.',
        '/app/research/cascading',
      ],
      [
        'simulation',
        'What-if exercises',
        'Change the rain, the release or the tide. Compare runs and find the closest past event.',
        '/app/research/simulation',
      ],
      [
        'authority',
        'Authority HQ',
        'Three agents gather, plan and check. You read the evidence and decide.',
        '/app/respond/authority',
      ],
    ],
  },
  {
    title: 'Move people and supplies',
    text: 'Routes, beds, places and boats, as they were last reported.',
    shots: [
      [
        'map',
        'Map and routes',
        'Compare ways out on real roads, with low ground marked and places you choose to avoid.',
        '/app/maps/map',
      ],
      [
        'hospitals',
        'Hospitals and relief centres',
        'Beds and free places as staff reported them, beside every mapped hospital.',
        '/app/prepare/hospitals',
      ],
      [
        'resources',
        'Resources',
        'Set boats, pumps and supplies aside for an incident, and see who holds what.',
        '/app/respond/fleet',
      ],
    ],
  },
  {
    title: 'Listen and learn',
    text: 'Reports from people, and readings from instruments. Both keep their history.',
    shots: [
      [
        'report',
        'Report an incident',
        'Report with a place and photos, even without a connection. No account is needed.',
        '/app/respond/report',
      ],
      [
        'analytics',
        'Sensors and services',
        'What is connected, what is only on record, and what does not exist yet.',
        '/app/data/sensors',
      ],
    ],
  },
];
const STAGES: {
  name: string;
  icon: typeof Brain;
  text: string;
  steps: number[];
  to: string;
  link: string;
}[] = [
  {
    name: 'Observe',
    icon: Satellite,
    text: 'Bring reports and records together.',
    steps: [0, 1],
    to: '/app/maps/map',
    link: 'Open the map',
  },
  {
    name: 'Analyse',
    icon: Brain,
    text: 'Work out what matters first, and why.',
    steps: [2],
    to: '/app/respond/authority',
    link: 'Open Authority HQ',
  },
  {
    name: 'Simulate',
    icon: SlidersHorizontal,
    text: 'Test what could follow.',
    steps: [3],
    to: '/app/research/simulation',
    link: 'Open the studio',
  },
  {
    name: 'Coordinate',
    icon: Users,
    text: 'Choose, assign and set aside.',
    steps: [4, 5],
    to: '/app/respond/incidents',
    link: 'Open incidents',
  },
  {
    name: 'Review',
    icon: FileCheck2,
    text: 'Check what was done and learn from it.',
    steps: [6],
    to: '/app/data',
    link: 'Open the records',
  },
];
interface Proof {
  downloaded: boolean;
  schema_validated: boolean;
  quality_validated: boolean;
  imported: boolean;
  approved: boolean;
}
/** Counts taken from the server's own evidence register when the page is opened. Nothing here is typed in. */
function ProofBar() {
  const rows = useListing<Proof>('/evidence').value?.data,
    sources = useListing('/sources').value?.data;
  if (!rows?.length)
    return (
      <p className="text-sm text-text-muted">
        {t('The register of datasets is not loaded on this server, so no figures are shown.')}
      </p>
    );
  const n = (f: (r: Proof) => boolean) => rows.filter(f).length,
    steps: [string, number][] = [
      [t('Datasets found and described'), rows.length],
      [t('Downloaded'), n(r => r.downloaded)],
      [t('Structure checked'), n(r => r.schema_validated)],
      [t('Quality checked'), n(r => r.quality_validated)],
      [t('Loaded for analysis'), n(r => r.imported)],
      [t('Approved for operations'), n(r => r.approved)],
    ];
  return (
    <figure>
      <ol className="space-y-3">
        {steps.map(([l, v]) => (
          <li key={l} className="grid grid-cols-[2.6rem_1fr] items-center gap-x-4">
            <b className="text-right font-display text-3xl font-semibold tabular-nums">{v}</b>
            <span>
              <span className="block text-sm">{l}</span>
              <span aria-hidden className="mt-1 block h-2 rounded-full bg-surface-2">
                <span
                  className="grow-x block h-full rounded-full bg-brand"
                  style={{ width: `${(100 * v) / rows.length}%` }}
                />
              </span>
            </span>
          </li>
        ))}
      </ol>
      <figcaption className="mt-5 text-sm text-text-muted">
        {t(
          'Counted from this server’s own register just now. {0} sources are listed, and {1} of {2} hazards have past records.',
          [
            sources?.length ?? 0,
            HAZARDS.filter(h => h.status === 'historical_analysis').length,
            HAZARDS.length,
          ],
        )}
      </figcaption>
    </figure>
  );
}
function Showcase({
  onOpen,
  light,
  setLight,
}: {
  onOpen: (to: string) => void;
  light: boolean;
  setLight: (x: boolean) => void;
}) {
  const [pick, setPick] = useState(() => VIEWS.map(() => 0));
  const mode = light ? 'light' : 'dark';
  return (
    <div className="space-y-20 lg:space-y-28">
      {VIEWS.map((v, i) => {
        const [file, name, , to] = v.shots[pick[i]];
        return (
          <div key={v.title} className="grid items-center gap-8 lg:grid-cols-12 lg:gap-12">
            <figure
              className={`shot lg:col-span-8 ${i % 2 ? 'lg:order-last lg:-mr-10 xl:-mr-24' : 'lg:-ml-10 xl:-ml-24'}`}
            >
              <img
                key={file + mode}
                src={`/shots/${file}-${mode}.webp`}
                width={1280}
                height={800}
                loading="lazy"
                alt={t('{0}, a picture of the working application with practice data', [t(name)])}
                className="page-in block h-auto w-full"
              />
            </figure>
            <div className="lg:col-span-4">
              <h3 className="text-3xl font-semibold tracking-tight">{t(v.title)}</h3>
              <p className="mt-2 text-text-muted">{t(v.text)}</p>
              <ul className="mt-6">
                {v.shots.map(([f, n, d], j) => (
                  <li key={f} className="border-t border-op-border">
                    <button
                      aria-pressed={pick[i] === j}
                      onClick={() => setPick(pick.map((x, k) => (k === i ? j : x)))}
                      className="shot-row"
                    >
                      <b>{t(n)}</b>
                      <span>{t(d)}</span>
                    </button>
                  </li>
                ))}
              </ul>
              <button onClick={() => onOpen(to)} className="link-go mt-5">
                {t('Open {0}', [t(name)])}
                <ArrowRight size={16} aria-hidden />
              </button>
              {i === 0 && (
                <div
                  role="group"
                  aria-label={t('Colours of the pictures')}
                  className="mt-6 flex w-max border border-op-border p-1 text-xs font-medium"
                >
                  {[false, true].map(x => (
                    <button
                      key={String(x)}
                      aria-pressed={light === x}
                      onClick={() => setLight(x)}
                      className={`min-h-8 rounded px-3 ${light === x ? 'bg-brand text-ink' : ''}`}
                    >
                      {x ? t('Light pictures') : t('Dark pictures')}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        );
      })}
    </div>
  );
}
/** The emblem and its orbit, once per visit. It never takes a click, and any key, click or scroll ends it. */
function Intro() {
  const [on, setOn] = useState(() => {
    try {
      return (
        !sessionStorage.getItem('resqnet-intro') && !matchMedia('(prefers-reduced-motion: reduce)').matches
      );
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!on) return;
    try {
      sessionStorage.setItem('resqnet-intro', '1');
    } catch {
      /* plays again next time */
    }
    const end = () => setOn(false),
      wait = setTimeout(end, 2300),
      when = ['keydown', 'pointerdown', 'wheel', 'touchmove'] as const;
    when.forEach(e => addEventListener(e, end, { once: true, passive: true }));
    return () => {
      clearTimeout(wait);
      when.forEach(e => removeEventListener(e, end));
    };
  }, [on]);
  return on ? (
    <div className="intro" aria-hidden>
      <div className="intro-mark">
        <Logo kind="logo" className="w-full" />
        <svg viewBox="0 0 400 280" fill="none">
          <path
            pathLength={1}
            d="M30 176C40 60 320 -10 372 70C404 130 230 236 70 224"
            stroke="#f4b247"
            strokeWidth="3"
            strokeLinecap="round"
          />
        </svg>
      </div>
    </div>
  ) : null;
}

export default function LandingPage({ onOpen }: { onOpen: (to: string) => void }) {
  const { me } = useAuth();
  const dark = useDark();
  const [pin, setPin] = useState(PINS[0]),
    [solid, setSolid] = useState(false),
    [menu, setMenu] = useState(false),
    [shots, setShots] = useState<boolean | null>(null);
  const scene = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.title = `${t('Multi-hazard disaster intelligence')} · ResQNet`;
  });
  useEffect(() => {
    let f = 0;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const run = () => {
      f = 0;
      setSolid(scrollY > 40);
      if (!still && scrollY < innerHeight * 1.2) scene.current?.style.setProperty('--y', `${scrollY}`);
    };
    const ask = () => {
      f ||= requestAnimationFrame(run);
    };
    run();
    addEventListener('scroll', ask, { passive: true });
    return () => {
      cancelAnimationFrame(f);
      removeEventListener('scroll', ask);
    };
  }, []);
  useEffect(() => {
    const io = new IntersectionObserver(
      es =>
        es.forEach(e => {
          if (e.isIntersecting) {
            e.target.classList.add('seen');
            io.unobserve(e.target);
          }
        }),
      { rootMargin: '0px 0px -12% 0px' },
    );
    document.querySelectorAll('.rise').forEach(e => io.observe(e));
    return () => io.disconnect();
  }, []);
  const enter = () => onOpen('/app'),
    command = () => onOpen(me ? '/app' : '/app/you/account'),
    citizen = () => onOpen('/app/respond/report'),
    scale = (256 * 2 ** ZOOM) / 360,
    spot = (p: Pin) => ({
      left: `calc(50% + ${Math.round((p.lng - CENTRE[1]) * scale)}px)`,
      top: `calc(50% - ${Math.round(((p.lat - CENTRE[0]) * scale) / Math.cos((CENTRE[0] * Math.PI) / 180))}px)`,
    });
  const wrap = 'mx-auto max-w-7xl px-4 sm:px-6',
    kicker = 'text-sm font-semibold text-brand',
    h2 = 'mt-2 text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl';
  const NAV: [string, string][] = [
    ['platform', t('Platform')],
    ['capabilities', t('Capabilities')],
    ['intelligence', t('Intelligence')],
    ['workflow', t('How It Works')],
    ['about', t('About')],
  ];
  const Picture = ({ name, layer }: { name: 'hero' | 'close'; layer: '' | '-cloud' }) => (
    <>
      {(['dark', 'light'] as const).map(m => {
        const tall =
          name === 'hero' ? (
            <source media="(max-aspect-ratio: 4/5)" srcSet={`/scene/tall-${m}${layer}.webp`} />
          ) : null;
        return (
          (m === 'dark') === dark && (
            <picture key={m}>
              {tall}
              <img
                src={`/scene/${name}-${m}${layer}.webp`}
                alt=""
                fetchPriority={name === 'hero' && !layer ? 'high' : 'auto'}
                loading={name === 'hero' ? 'eager' : 'lazy'}
              />
            </picture>
          )
        );
      })}
    </>
  );
  return (
    <div className="landing bg-bg">
      <Intro />
      <header className={`landing-bar ${solid || menu ? 'solid' : ''}`}>
        <div className={`${wrap} flex items-center gap-x-3 py-3 sm:gap-x-5`}>
          <a href="#top" className="shrink-0 rounded-md">
            <Logo kind="nav" className="h-9 sm:h-10 lg:h-12" alt="ResQNet" />
          </a>
          <nav aria-label={t('On this page')} className="mx-auto hidden gap-7 xl:flex">
            {NAV.map(([k, l]) => (
              <a key={k} href={`#${k}`} className="nav-link">
                {l}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2 xl:ml-0">
            <a
              href="tel:112"
              className="inline-flex h-10 items-center rounded bg-critical px-3 text-[13px] font-bold whitespace-nowrap text-ink"
            >
              SOS 112
            </a>
            <LangButton />
            <span className="hidden sm:block">
              <ThemeSelect />
            </span>
            <button onClick={enter} className="cta px-4! py-2! text-[13px]! max-sm:hidden!">
              {t('Enter Platform')}
            </button>
            <button
              className="grid h-10 w-10 place-items-center border border-op-border bg-surface xl:hidden"
              aria-expanded={menu}
              aria-controls="menu"
              aria-label={t('Menu')}
              onClick={() => setMenu(!menu)}
            >
              {menu ? <X size={18} aria-hidden /> : <Menu size={18} aria-hidden />}
            </button>
          </div>
        </div>
        {menu && (
          <div id="menu" className={`${wrap} border-t border-op-border pb-4 xl:hidden`}>
            <nav aria-label={t('On this page')} className="grid">
              {NAV.map(([k, l]) => (
                <a
                  key={k}
                  href={`#${k}`}
                  onClick={() => setMenu(false)}
                  className="border-b border-op-border py-3 font-medium"
                >
                  {l}
                </a>
              ))}
            </nav>
            <div className="mt-3 flex items-center gap-3 sm:hidden">
              <ThemeSelect />
              <button onClick={enter} className="cta grow px-4! py-2! text-[13px]!">
                {t('Enter Platform')}
              </button>
            </div>
          </div>
        )}
      </header>
      <main id="top">
        <section className="hero" ref={scene}>
          <div className="hero-scene" aria-hidden>
            <div className="hero-ground">
              <Picture name="hero" layer="" />
            </div>
            <div className="hero-cloud">
              <Picture name="hero" layer="-cloud" />
            </div>
          </div>
          <div className="hero-veil" aria-hidden />
          <div className={`${wrap} hero-text`}>
            <div className="max-w-[44rem]">
              <p className="hero-kicker">{t('Multi-hazard disaster intelligence')}</p>
              <h1>
                {t('When Every Second Matters,')}{' '}
                <span className="block">
                  <em>{t('Intelligence')}</em> {t('Makes the')} <i>{t('Difference.')}</i>
                </span>
              </h1>
              <p className="hero-lead">
                {t(
                  'See the weather, hazards, past disasters and help near any place in Tamil Nadu, and how sure each answer is.',
                )}
              </p>
              <div className="mt-7 flex flex-wrap gap-3">
                <a href="#outlook" className="cta">
                  {t('Check my place')}
                  <ArrowDown size={18} aria-hidden />
                </a>
                <button onClick={enter} className="cta ghost">
                  {t('Explore ResQNet')}
                </button>
              </div>
              <p className="hero-note">
                <ShieldCheck size={16} aria-hidden />
                {t('Research and training project. Not an official warning or emergency service.')}
              </p>
            </div>
          </div>
          <div className="hero-foot">
            <aside aria-label={t('Emergency notice')}>
              <Phone size={15} aria-hidden className="shrink-0" />
              <p>
                <strong>{t('In an emergency call 112.')}</strong>{' '}
                {t(
                  'ResQNet is an independent development project. It is not an official alerting or dispatch service and is not affiliated with any government body.',
                )}
              </p>
            </aside>
            <button onClick={citizen} className="link-go text-[13px]">
              {t('Report an incident')}
              <ArrowRight size={14} aria-hidden />
            </button>
            <a href="#outlook" className="hero-down">
              {t('Scroll')}
              <ArrowDown size={16} aria-hidden />
            </a>
          </div>
          <div className="hero-marks">
            {MARKS.map(m => (
              <div
                key={m.name}
                className="hero-mark"
                style={
                  {
                    '--x': m.wide[0],
                    '--yy': m.wide[1],
                    '--tx': m.tall[0],
                    '--ty': m.tall[1],
                  } as React.CSSProperties
                }
              >
                <button aria-label={`${t(m.name)}. ${t(m.text)}`}>
                  <span aria-hidden />
                </button>
                <p aria-hidden>
                  <b>{t(m.name)}</b>
                  {t(m.text)}
                </p>
              </div>
            ))}
          </div>
        </section>
        <p className="border-b border-op-border bg-surface px-4 py-2 text-center text-xs text-text-muted">
          {t(
            'Drawn from a Sentinel-2 photo of 20 November 2026 (contains modified Copernicus Sentinel data 2026) and roads © OpenStreetMap contributors. Clouds and light are added. It shows no current weather.',
          )}
        </p>

        <section aria-labelledby="brief-h" className="border-b border-op-border" data-testid="brief">
          <div className={`${wrap} py-8`}>
            <h2 id="brief-h" className="text-xl font-semibold tracking-tight sm:text-2xl">
              {t('ResQNet in short')}
            </h2>
            <dl className="mt-4 grid gap-x-8 gap-y-5 text-sm sm:grid-cols-2 lg:grid-cols-5">
              {BRIEF.map(([a, b]) => (
                <div key={a} className="border-t-2 border-brand/50 pt-3">
                  <dt className="font-semibold">{t(a)}</dt>
                  <dd className="mt-1 text-text-muted">{t(b)}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>
        <section id="outlook" className="scroll-mt-16 border-b border-op-border bg-surface">
          <div className={`${wrap} py-8 lg:py-10`}>
            <h2 className="mb-5 text-3xl font-semibold tracking-tight sm:text-4xl">
              {t('What may happen here in the next 7 days')}
            </h2>
            <Outlook full={false} />
          </div>
        </section>
        <section id="problem" className="contours scroll-mt-20">
          <div className={`${wrap} grid gap-12 py-20 lg:grid-cols-[1fr_1.25fr] lg:py-28`}>
            <div className="rise">
              <p className={kicker}>{t('The problem')}</p>
              <h2 className={h2}>{t('In a disaster, the facts are scattered.')}</h2>
              <p className="mt-5 max-w-lg leading-relaxed text-text-muted">
                {t(
                  'Weather, satellite pictures, past events and citizen reports come from different systems at different times. ResQNet puts those it may use in one place, says how old and how sure each one is, and lets people practise a response in which a person approves every step.',
                )}
              </p>
            </div>
            <ol className="rise self-end">
              {PROBLEM.map(([a, b]) => (
                <li key={a} className="grid gap-x-8 border-t border-op-border py-6 sm:grid-cols-[13rem_1fr]">
                  <h3 className="text-lg font-semibold leading-snug">{t(a)}</h3>
                  <p className="text-text-muted">{t(b)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="capabilities" className="scroll-mt-16 border-y border-op-border bg-surface pb-12">
          <div className={`${wrap} rise pb-10 pt-20`}>
            <p className={kicker}>{t('Beyond a single disaster')}</p>
            <div className="grid items-end gap-6 lg:grid-cols-[1.4fr_1fr]">
              <h2 className={h2}>{t('Different Threats. One Connected Perspective.')}</h2>
              <p className="text-text-muted">
                {t(
                  'From the hills to the sea, one event sets off another. Choose a hazard to see what ResQNet can do today, what it cannot, and who is responsible.',
                )}
              </p>
            </div>
          </div>
          <HazardScene />
        </section>

        <section className="contours">
          <LayerStack />
        </section>

        <section id="intelligence" className="scroll-mt-16 border-y border-op-border bg-surface">
          <div className={`${wrap} py-20 lg:py-28`}>
            <div className="rise mb-10 grid items-end gap-6 lg:grid-cols-[1.4fr_1fr]">
              <div>
                <p className={kicker}>{t('The intelligence behind ResQNet')}</p>
                <h2 className={h2}>{t('Connected Intelligence. Explainable Decisions.')}</h2>
              </div>
              <p className="text-text-muted">
                {t(
                  'Trained models give the chances of rain, heat, thunder and fire. The agents follow fixed rules, and simulations are exercises, not forecasts. None of them raises an alarm, calls a route safe or sends anyone.',
                )}
              </p>
            </div>
            <AgentNetwork />
          </div>
        </section>

        <section id="platform" className="scroll-mt-16 overflow-hidden">
          <div className={`${wrap} py-20 lg:py-28`}>
            <div className="rise mb-14 max-w-3xl">
              <p className={kicker}>{t('Explore the platform')}</p>
              <h2 className={h2}>{t('One Platform. Multiple Perspectives.')}</h2>
              <p className="mt-4 text-text-muted">
                {t(
                  'Pictures of the working application, taken from its training copy. The people and incidents in them are made up.',
                )}
              </p>
            </div>
            <Showcase onOpen={onOpen} light={shots ?? !dark} setLight={setShots} />
            <div className="rise mt-24">
              <h3 className="text-2xl font-semibold tracking-tight">
                {t('Built on the system’s own architecture, not a feature checklist.')}
              </h3>
              <ul className="mt-6 grid gap-x-10 sm:grid-cols-2 lg:grid-cols-3">
                {CAPS.map(([Icon, a, b]) => (
                  <li key={a} className="flex gap-4 border-t border-op-border py-5">
                    <Icon size={20} aria-hidden className="mt-0.5 shrink-0 text-gold" />
                    <div>
                      <h4 className="font-semibold">{t(a)}</h4>
                      <p className="mt-1 text-sm text-text-muted">{t(b)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="workflow" className="scroll-mt-16 border-y border-op-border bg-surface">
          <div className={`${wrap} py-20 lg:py-28`}>
            <div className="rise max-w-3xl">
              <p className={kicker}>{t('A closed-loop response workflow')}</p>
              <h2 className={h2}>{t('From observation to response')}</h2>
            </div>
            <ol className="journey rise mt-14">
              {STAGES.map(s => (
                <li key={s.name}>
                  <span aria-hidden className="journey-dot">
                    <s.icon size={22} />
                  </span>
                  <h3 className="text-2xl font-semibold tracking-tight">{t(s.name)}</h3>
                  <p className="mt-1 text-text-muted">{t(s.text)}</p>
                  <dl className="mt-4 space-y-3 text-sm">
                    {s.steps.map(i => (
                      <div key={i}>
                        <dt className="font-semibold">{t(WORKFLOW[i][0])}</dt>
                        <dd className="text-text-muted">{t(WORKFLOW[i][1])}</dd>
                      </div>
                    ))}
                  </dl>
                  <button onClick={() => onOpen(s.to)} className="link-go mt-4 text-sm">
                    {t(s.link)}
                    <ArrowRight size={14} aria-hidden />
                  </button>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="trust" className="contours scroll-mt-16">
          <div className={`${wrap} py-20 lg:py-28`}>
            <div className="grid gap-14 lg:grid-cols-2">
              <div className="rise">
                <p className={kicker}>{t('Trust and evidence')}</p>
                <h2 className={h2}>{t('Evidence Before Assumptions.')}</h2>
                <p className="mt-4 max-w-lg text-text-muted">
                  {t(
                    'Emergency response software should never imply more confidence than the underlying data supports. ResQNet AI is built to show its work.',
                  )}{' '}
                  {t('AI recommendations are not treated as certainty.')}
                </p>
                <ul className="mt-8 space-y-4 text-sm">
                  {(
                    [
                      [
                        LockKeyhole,
                        t(
                          'Access by verified role and area. The server and the database both check every request.',
                        ),
                      ],
                      [
                        WifiOff,
                        t(
                          'The map, the 3D view and reporting work without a connection once they are saved.',
                        ),
                      ],
                      [
                        Languages,
                        t('English and Tamil throughout, with a keyboard and a screen reader in mind.'),
                      ],
                      [
                        Radio,
                        t(
                          'An experiment tested machine learning for filling gaps in river readings. It is a study, not a forecast.',
                        ),
                      ],
                    ] as [typeof Radio, string][]
                  ).map(([Icon, x]) => (
                    <li key={x} className="flex gap-3">
                      <Icon size={18} aria-hidden className="mt-0.5 shrink-0 text-gold" />
                      {x}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rise">
                <ProofBar />
              </div>
            </div>
            <div className="rise mt-16 grid gap-12 border-t border-op-border pt-10 lg:grid-cols-2">
              <div>
                <h3 className="flex items-center gap-2 text-xl font-semibold">
                  <ShieldCheck size={20} aria-hidden className="text-safe" />
                  {t('Every recommendation shows')}
                </h3>
                <ul className="mt-4 grid gap-x-8 gap-y-2.5 text-sm sm:grid-cols-2">
                  {TRUST.map(x => (
                    <li key={x} className="flex gap-2">
                      <CircleCheck size={16} aria-hidden className="mt-0.5 shrink-0 text-safe" />
                      {t(x)}
                    </li>
                  ))}
                </ul>
              </div>
              <div>
                <h3 className="text-xl font-semibold">{t('What does not exist yet')}</h3>
                <ul className="mt-4 list-disc space-y-2 pl-5 text-sm text-text-muted">
                  {[
                    t(
                      'No official alerts, SMS or cell broadcast. Those channels stay off until an authorised provider approves them.',
                    ),
                    t(
                      'No measured rain or river levels in real time, and no usable flood forecast. Weather and outlook come from computer models.',
                    ),
                    t('No verified evacuation routes. No route is ever labelled safe.'),
                    t(
                      'No guarantee that anyone reads a report in time. A received report does not mean help is on the way.',
                    ),
                  ].map(x => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        </section>

        <section id="about" className="scroll-mt-16 border-t border-op-border bg-surface">
          <div className={`${wrap} py-20 lg:py-28`}>
            <div className="rise mb-10 grid items-end gap-6 lg:grid-cols-[1.4fr_1fr]">
              <div>
                <p className={kicker}>{t('Rooted in Tamil Nadu')}</p>
                <h2 className={h2}>{t('Rooted in Chennai. Designed for Resilience.')}</h2>
              </div>
              <p className="text-text-muted">
                {t(
                  'Chennai is the first pilot for research and training. Tamil Nadu, with its 38 districts, is the intended scope. Streets, places and weather cover the whole state; terrain in detail and most study records cover the Chennai area only.',
                )}
              </p>
            </div>
            <div className="grid gap-5 lg:grid-cols-[1.9fr_1fr]">
              <div className="overflow-hidden rounded-xl border border-op-border bg-bg">
                <div className="flex items-center justify-between gap-2 border-b border-op-border px-4 py-2.5 text-xs">
                  <span className="text-text-muted">{t('South Chennai: what the map shows in a drill')}</span>
                  <span className="flex items-center gap-1.5 font-semibold text-warning">
                    <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-warning" />
                    {t('Example, not real')}
                  </span>
                </div>
                <div className="relative isolate">
                  <Suspense fallback={<div className="skeleton h-[32rem]" />}>
                    <LocalMap
                      label={t('Map of south Chennai')}
                      center={CENTRE}
                      zoom={ZOOM}
                      chennai
                      still
                      bare
                      className="h-[32rem] border-0!"
                      deps={[]}
                    />
                  </Suspense>
                  {PINS.map(p => (
                    <button
                      key={p.name}
                      aria-label={t(p.name)}
                      aria-pressed={p === pin}
                      onMouseEnter={() => setPin(p)}
                      onFocus={() => setPin(p)}
                      onClick={() => setPin(p)}
                      className="absolute z-10 flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 items-center justify-center"
                      style={spot(p)}
                    >
                      <span
                        className={`block h-3.5 w-3.5 rounded-full ring-2 ${TONE[p.type].dot} ${p === pin ? 'scale-125 ring-white' : 'ring-white/60'}`}
                      />
                    </button>
                  ))}
                  <div className="absolute right-3 top-3 z-10 hidden space-y-1 border border-op-border bg-surface/95 px-3 py-2 sm:block">
                    {(Object.keys(TONE) as Pin['type'][]).map(k => (
                      <p key={k} className="flex items-center gap-2 text-xs text-text-muted">
                        <span aria-hidden className={`h-2 w-2 rounded-full ${TONE[k].dot}`} />
                        {t(TONE[k].label)}
                      </p>
                    ))}
                  </div>
                  <div
                    aria-live="polite"
                    className="absolute bottom-16 left-3 right-3 sm:bottom-10 z-10 border border-op-border bg-surface/95 p-4 sm:right-auto sm:max-w-xs"
                  >
                    <p className={`text-xs font-semibold ${TONE[pin.type].text}`}>
                      {t(TONE[pin.type].label)}
                    </p>
                    <p className="mt-1 font-semibold">{t(pin.name)}</p>
                    <p className="mt-1 text-sm text-text-muted">{t(pin.details)}</p>
                  </div>
                </div>
              </div>
              <div className="flex flex-col overflow-hidden rounded-xl border border-op-border bg-bg">
                <p className="border-b border-op-border px-4 py-2.5 text-xs text-text-muted">
                  {t('Tamil Nadu: the intended scope')}
                </p>
                <div className="relative isolate grow">
                  <Suspense fallback={<div className="skeleton h-[22rem]" />}>
                    <LocalMap
                      label={t('Map of Tamil Nadu with Chennai marked')}
                      center={[10.9, 78.6]}
                      zoom={7}
                      still
                      bare
                      className="h-[22rem] border-0! lg:h-[27.5rem]"
                      deps={[]}
                      draw={(g, m) => {
                        void import('leaflet').then(({ default: L }) => {
                          if (m.getContainer().isConnected)
                            L.circleMarker([13.0827, 80.2707], {
                              radius: 9,
                              color: '#f4b247',
                              weight: 3,
                              fillColor: '#f4b247',
                              fillOpacity: 0.35,
                              interactive: false,
                            })
                              .bindTooltip(t('Chennai pilot'), {
                                permanent: true,
                                direction: 'left',
                                offset: [-10, 0],
                              })
                              .addTo(g);
                        });
                      }}
                    />
                  </Suspense>
                </div>
                <p className="border-t border-op-border px-4 py-3 text-xs text-text-muted">
                  {t('State lines are generalised and unofficial.')}
                </p>
              </div>
            </div>
            <p className="mt-3 flex items-center gap-1.5 text-xs text-text-muted">
              <LocateFixed size={13} aria-hidden />
              {t('Real map, invented example. Nothing shown here is happening now.')}
            </p>
          </div>
        </section>

        <section className="closing">
          <div className="closing-scene" aria-hidden>
            <Picture name="close" layer="" />
            <Picture name="close" layer="-cloud" />
          </div>
          <div className={`${wrap} closing-text`}>
            <Logo kind="logo" className="mx-auto w-52 sm:w-64" />
            <h2>
              {t('Technology With a Purpose.')}{' '}
              <span className="block">{t('Resilience With a Human Focus.')}</span>
            </h2>
            <p>
              {t(
                'Explore how connected intelligence, scientific evidence and coordinated workflows can support a more informed approach to disaster preparedness.',
              )}
            </p>
            <div className="mt-7 flex flex-wrap justify-center gap-3">
              <button onClick={enter} className="cta">
                {t('Enter ResQNet')}
                <ArrowRight size={18} aria-hidden />
              </button>
              <a href="#platform" className="cta ghost">
                {t('Explore Platform Capabilities')}
              </a>
            </div>
          </div>
        </section>
        <section className="border-y border-op-border bg-surface">
          <div className={`${wrap} grid gap-8 py-14 lg:grid-cols-[1fr_1.5fr]`}>
            <div>
              <p className={kicker}>{t('Get started')}</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight">
                {t('Choose a view to explore the current build.')}
              </h2>
              <p className="mt-3 text-sm text-text-muted">
                {t(
                  'Everyone can look up a place, prepare and report. Staff also coordinate incidents, stock and recovery. Practice roles use made-up records.',
                )}
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <button onClick={command} className="entry">
                <b>{t('Staff workspace')}</b>
                <span>{t('Incidents, resources, exercises and recovery')}</span>
                <ChevronRight size={20} aria-hidden />
              </button>
              <button onClick={citizen} className="entry">
                <b>{t('For everyone')}</b>
                <span>{t('Outlook for your place, checklist, relief centres and reports')}</span>
                <ChevronRight size={20} aria-hidden />
              </button>
              <ul className="grid gap-x-6 gap-y-2 text-xs text-text-muted sm:col-span-2 sm:grid-cols-2">
                {[
                  t('No account required for public access'),
                  t('Suggestions with their reasons, not hidden scores'),
                  t('A person approves every action'),
                  t('Says plainly when a source is missing'),
                ].map(x => (
                  <li key={x} className="flex items-center gap-2">
                    <CircleCheck size={14} aria-hidden className="shrink-0 text-safe" />
                    {x}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>
      </main>
      <footer className="py-12">
        <div className={`${wrap} grid gap-10 text-sm md:grid-cols-[1.4fr_1fr_1fr]`}>
          <div>
            <Logo kind="nav" className="h-12" alt="ResQNet" />
            <p className="mt-3 font-medium">
              {t('Multi-Hazard Disaster Intelligence and Response Platform')}
            </p>
            <div className="mt-3 max-w-md">
              <NonOfficialNotice />
            </div>
          </div>
          <nav aria-label={t('Platform')}>
            <h2 className="font-semibold">{t('Platform')}</h2>
            <ul className="mt-3 space-y-2">
              {(
                [
                  [t('Overview'), '/app'],
                  [t('Weather and outlook'), '/app/hazards/weather'],
                  [t('Map and routes'), '/app/maps/map'],
                  [t('Be ready'), '/app/prepare/ready'],
                  [t('Report an incident'), '/app/respond/report'],
                  [t('Data and system health'), '/app/data/health'],
                ] as [string, string][]
              ).map(([l, to]) => (
                <li key={to}>
                  <button
                    className="text-text-muted hover:text-text hover:underline"
                    onClick={() => onOpen(to)}
                  >
                    {l}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
          <div>
            <h2 className="font-semibold">{t('Data and terms')}</h2>
            <ul className="mt-3 space-y-2 text-text-muted">
              <li>
                <button
                  className="hover:text-text hover:underline"
                  onClick={() => onOpen('/app/data/coverage')}
                >
                  {t('Data sources and coverage')}
                </button>
              </li>
              <li>
                {t(
                  'Contains modified Copernicus Sentinel data. Map data © OpenStreetMap contributors (ODbL). Natural Earth, public domain.',
                )}
              </li>
              <li>
                {t(
                  'Citizen reports are read only by authorised staff and are never published without a check by a person.',
                )}
              </li>
              <li>{t('The source code is in a private repository. All rights reserved.')}</li>
            </ul>
          </div>
        </div>
        <div
          className={`${wrap} mt-10 flex flex-col justify-between gap-2 border-t border-op-border pt-5 text-xs text-text-muted sm:flex-row`}
        >
          <span>© {new Date().getFullYear()} ResQNet · Divya Shree.S</span>
          <span>{t('Research and training project for Tamil Nadu')}</span>
        </div>
      </footer>
    </div>
  );
}
