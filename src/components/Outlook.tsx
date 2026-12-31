import React from 'react';
import {
  Activity,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  CloudLightning,
  CloudRain,
  Flame,
  Mountain,
  Phone,
  ShieldQuestion,
  Sprout,
  Sun,
  Thermometer,
  Tornado,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { t, useLang, when } from '../lib/i18n';
import { useGet } from '../lib/useApi';
import { go } from '../lib/router';
import { CARE, metres, type PlaceHit } from '../shared/places';
import {
  indiaHour,
  METHOD,
  outlook,
  seenRain,
  type ForecastRow,
  SKILL,
  STATIONS,
  type Level,
  type PlaceForecast,
} from '../shared/outlook';
import { HEAT_METHOD, THREE_METHOD, type RainDay, type StationChances } from '../shared/chances';
import type { LocalForecast, Observed } from '../shared/local';
import { SourceNote, Waiting, type OpenReply } from './OpenSource';
import { PlaceBar, usePlace } from './Place';
import { btn, primary } from './ui';

/** How far a statement can be trusted. Shown on every card, so a tested forecast is never mistaken for an untested one. */
const BASIS = {
  tested: 'Better than simple guesses on past days, not yet confirmed live',
  early: 'Experimental: tested on few events',
  untested: 'Forecast, not tested here',
  weak: 'No forecast: too weak in our test',
  watch: 'Watching only, no forecast',
} as const;
const LEVEL = ['No signal in the forecast', 'Watch', 'High', 'Very high'];
/** A forecast that misses most events cannot say "no signal" and be understood. */
const UNSURE = 'Cannot be ruled out';
const LOW = 'Low in our test, not zero';
/** What kind of statement a card makes. These are never mixed up with each other. */
const EVIDENCE = {
  official: 'Confirmed official warning',
  seen: 'Observed condition',
  model: 'Model-indicated potential hazard',
  early: 'Experimental assessment',
  unknown: 'Insufficient information',
  none: 'No hazard indicated by available sources',
} as const;
type Counts = { tp: number; fp: number; fn: number; tn?: number };
const gain = (x: { brierSkill: number; brierSkill90: number[] }) => [x.brierSkill, ...x.brierSkill90];
/** Every row of the test, good or bad: what, days ahead, counts, gain over the season average with its likely range. */
const TESTS: [string, number, Counts, number[] | null][] = [
  ...(['1', '2', '3', '5'] as const).map(
    k =>
      ['Rain of 64.5 mm or more, chance 20% or more', +k, SKILL.three[k].likely, gain(SKILL.three[k])] as [
        string,
        number,
        Counts,
        number[],
      ],
  ),
  ...(['1', '2', '3', '5'] as const).map(
    k =>
      ['Rain of 64.5 mm or more, chance 5% or more', +k, SKILL.three[k].possible, null] as [
        string,
        number,
        Counts,
        null,
      ],
  ),
  ...(['1', '2', '3', '5'] as const).map(
    k =>
      ['Rain of 64.5 mm or more, low line', +k, SKILL.three[k].watch, null] as [string, number, Counts, null],
  ),
  ...(['1', '2', '3'] as const).map(
    k =>
      ['Earlier rain method, one model', +k, SKILL.rain[k].model, gain(SKILL.rain[k])] as [
        string,
        number,
        Counts,
        number[],
      ],
  ),
  ...(['1', '3', '7'] as const).map(
    k => ['38°C or more', +k, SKILL.heat[k].hot, null] as [string, number, Counts, null],
  ),
  ...(['1', '3'] as const).map(
    k =>
      ['Thunder at an airport', +k, SKILL.storm[k].model, gain(SKILL.storm[k])] as [
        string,
        number,
        Counts,
        number[],
      ],
  ),
  ['Forest fires, same day', 0, SKILL.fire.model, gain(SKILL.fire)],
  ['River floods, modelled past flow', 0, SKILL.river.events, null],
  ['River floods, flow and rain together (tried, not used)', 0, SKILL.river.withRain, null],
];
const TONE = [
  'border-op-border text-text-muted',
  'border-warning/70 bg-warning/10 text-warning',
  'border-critical/60 bg-critical/10 text-critical',
  'border-critical bg-critical/20 text-critical',
];
interface Card {
  key: string;
  icon: LucideIcon;
  name: string;
  basis: keyof typeof BASIS;
  level: Level | null;
  main: string;
  why: string;
  /** Words for the level, where the usual ones would say too much. */
  says?: string;
  /** Something was measured or seen, not calculated. */
  seen?: boolean;
}
const open = (to: string) => {
  go(to);
  window.scrollTo(0, 0);
};
const km = (p: { lat: number; lng: number }, q: { lat: number; lng: number }) =>
  metres(p.lat, p.lng, q.lat, q.lng) / 1000;

/** What may happen at one place in the coming days, hazard by hazard, with what each statement rests on. */
export default function Outlook({ full = true }: { full?: boolean }) {
  const lang = useLang(),
    [place] = usePlace(),
    [n, again] = React.useState(0);
  const w = useGet<OpenReply<PlaceForecast>>(
      `/open/weather?lat=${place.lat}&lng=${place.lng}${n ? `&v=${n}` : ''}`,
    ),
    rain = useGet<OpenReply<RainDay[]>>(`/open/rain?lat=${place.lat}&lng=${place.lng}${n ? `&v=${n}` : ''}`),
    normal = useGet<OpenReply<{ last30Mm: number | null; percentile: number | null; to: string }>>(
      `/open/weather/normal?lat=${place.lat}&lng=${place.lng}`,
    ),
    quakes =
      useGet<OpenReply<{ at: string; magnitude: number; place: string | null; lat: number; lng: number }[]>>(
        '/open/quakes',
      ),
    fires = useGet<OpenReply<{ lat: number; lng: number; at: string }[]>>('/open/fires'),
    alerts =
      useGet<
        OpenReply<{ kind: string; name: string; level: string; current: boolean; lat: number; lng: number }[]>
      >('/open/alerts'),
    chances = useGet<{
      data: {
        issuedOn: string | null;
        days: StationChances[];
        forests:
          | {
              name: string;
              lat: number;
              lng: number;
              day: string;
              yesterday: number;
              chance: number | null;
            }[]
          | null;
      };
    }>('/open/chances'),
    sea = useGet<
      OpenReply<{ days: string[]; highM: (number | null)[]; level?: { at: string; m: number } | null }>
    >(`/open/sea?lat=${place.lat}&lng=${place.lng}`),
    official = useGet<{ data: unknown[] }>('/alerts/active'),
    observed = useGet<OpenReply<Observed | null>>(`/open/observed?lat=${place.lat}&lng=${place.lng}`),
    // asked only when the usual forecast fails; it is made for the place itself, never for another town
    local = useGet<OpenReply<LocalForecast>>(
      w.error ? `/open/local?lat=${place.lat}&lng=${place.lng}` : null,
    );
  const day = (d: string) =>
      new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
      }),
    f = w.value?.data,
    o = f ? outlook(f) : null,
    none = t('Not known. The source did not answer.');
  const month = Date.now() - 30 * 86_400_000,
    shook = quakes.value?.data.filter(q => Date.parse(q.at) > month && km(place, q) < 500),
    big = quakes.value?.data.find(q => q.magnitude >= 6.5 && Date.parse(q.at) > Date.now() - 86_400_000),
    burning = fires.value?.data.filter(x => km(place, x) < 25).length,
    cyclone = alerts.value?.data.filter(a => a.kind === 'TC' && a.current),
    waves = sea.value?.data.highM.filter((v): v is number => v != null) ?? [],
    wave = waves.length ? Math.max(...waves) : null,
    hill = (f?.elevationM ?? 0) >= 500;
  // The tested chances hold for the station they were fitted at, so they are shown only within 60 km of it.
  const near = STATIONS.map(s => ({ s, d: km(place, s) }))
      .sort((a, b) => a.d - b.d)
      .find(x => x.d <= 60)?.s,
    mine = chances.value?.data.days.filter(d => d.station === near?.id) ?? [],
    highest = (v: (d: StationChances) => number | null) =>
      mine.reduce<StationChances | null>((a, d) => (v(d) !== null && (!a || v(d)! > v(a)!) ? d : a), null),
    days = rain.value?.data ?? [],
    wet = days.reduce<RainDay | null>((a, d) => (!a || d.chance > a.chance ? d : a), null),
    warned = days.some(d => d.signal === 'warn') ? 2 : days.some(d => d.signal === 'watch') ? 1 : 0,
    maybe = !days.length || days.some(d => d.signal !== 'low'),
    hot = highest(d => d.maxC),
    thunder = highest(d => d.stormChance),
    over = (
      d: StationChances | null,
      v: number | null | undefined,
      lines: Record<string, { line: number }>,
    ) => d && v != null && lines[d.lead] && v >= lines[d.lead].line,
    pct = (p: number) => (p < 0.01 ? t('below 1%') : `${Math.round(100 * p)}%`),
    forest = chances.value?.data.forests
      ?.map(x => ({ x, d: km(place, x) }))
      .sort((a, b) => a.d - b.d)
      .find(q => q.d <= 60)?.x,
    raise = (l: Level | null, up: unknown) => (up ? (Math.max(+up, l ?? 0) as Level) : l),
    rain1 = SKILL.three['1'],
    fireTest = SKILL.fire;
  const cards: Card[] = [
    {
      key: 'rain',
      icon: CloudRain,
      name: t('Heavy rain and street flooding'),
      basis: wet ? 'early' : 'weak',
      level: raise(o?.rain?.level ?? null, warned),
      says: wet && !warned && !o?.rain?.level && !maybe ? LOW : undefined,
      main: o?.rain
        ? o.rain.value < 1
          ? t('The forecast shows less than 1 mm of rain on every one of the next 7 days.')
          : t('Wettest day: {0}, about {1} mm.', [day(o.rain.day), Math.round(o.rain.value)])
        : none,
      why: `${
        wet
          ? t('Three weather models together give 64.5 mm or more a highest chance of {0}, on {1}.', [
              pct(wet.chance),
              day(wet.day),
            ])
          : t('The three-model chance could not be calculated now.')
      } ${
        o?.rain ? t('Last 2 days: {0} mm, next 3 days: {1} mm.', [o.rain.before, o.rain.next3 ?? '–']) : ''
      } ${t('We call it high from 20%: one day ahead that caught {0} of {1} cases in our test, with {2} false alarms. From 5% we say watch: {3} caught, {4} false alarms. Which streets will flood cannot be forecast.', [rain1.likely.tp, rain1.events, rain1.likely.fp, rain1.possible.tp, rain1.possible.fp])}`,
    },
    {
      key: 'heat',
      icon: Sun,
      name: t('Heat'),
      basis: hot ? 'tested' : 'untested',
      level: raise(o?.heat?.level ?? null, +Boolean(over(hot, hot?.maxC, SKILL.heat))),
      main: hot
        ? t('Hottest day: {0}, about {1}°C.', [day(hot.day), Math.round(hot.maxC!)])
        : o?.heat
          ? t('Hottest day: {0}, about {1}°C.', [day(o.heat.day), Math.round(o.heat.value)])
          : none,
      why: `${o?.heat?.feels ? t('With the humidity it can feel like {0}°C.', [Math.round(o.heat.feels.value)]) : ''} ${
        hot && near
          ? t(
              'Corrected with past readings at {0}; one day ahead {1}% of the tested days were within {2}°C.',
              [near.name, Math.round(100 * SKILL.heat['1'].covered), SKILL.heat['1'].within90],
            )
          : ''
      } ${t('Only IMD declares a heat wave.')}`,
    },
    {
      key: 'wind',
      icon: Tornado,
      name: t('Cyclone and strong wind'),
      basis: 'untested',
      level: o?.wind ? (cyclone?.length ? (Math.max(1, o.wind.level) as Level) : o.wind.level) : null,
      main: o?.wind
        ? t('Strongest gust: about {0} km/h on {1}.', [Math.round(o.wind.value), day(o.wind.day)])
        : none,
      why: cyclone
        ? cyclone.length
          ? t('GDACS lists an active cyclone affecting India: {0}. Follow the IMD track.', [
              cyclone.map(c => c.name).join(', '),
            ])
          : t('GDACS lists no active cyclone affecting India now. Only IMD forecasts cyclone tracks here.')
        : t('The international cyclone list did not answer. Check IMD.'),
    },
    {
      key: 'river',
      icon: Waves,
      name: t('River flooding'),
      basis: 'weak',
      level: null,
      main: t('No river forecast is given. Ask the Central Water Commission.'),
      why: t(
        'The free river model showed only {0} of {1} real floods in our test, and most of its rises were false alarms. It does not know when dams are opened. It is kept for research only.',
        [SKILL.river.events.tp, SKILL.river.events.floods],
      ),
    },
    {
      key: 'storm',
      icon: CloudLightning,
      name: t('Thunderstorms and lightning'),
      basis: thunder ? 'early' : 'untested',
      level: thunder
        ? over(thunder, thunder.stormChance, SKILL.storm)
          ? 1
          : 0
        : o?.storm
          ? o.storm.day
            ? 1
            : 0
          : null,
      main:
        thunder && near
          ? t('Chance of thunder at {0} airport: {1}.', [
              near.name,
              mine
                .filter(d => d.stormChance !== null)
                .map(d => `${day(d.day)} ${pct(d.stormChance!)}`)
                .join(', '),
            ])
          : !o?.storm
            ? none
            : o.storm.day
              ? t('Thunderstorms are possible from {0}.', [day(o.storm.day)])
              : t('The model shows no thunderstorm in the next 7 days.'),
      why: t('Single lightning strikes cannot be forecast. No lightning detector is connected.'),
    },
    {
      key: 'coast',
      icon: Waves,
      name: t('Rough sea and coastal flooding'),
      basis: 'untested',
      level: wave === null ? null : wave >= 4 ? 2 : wave >= 2.5 ? 1 : 0,
      main:
        wave !== null
          ? t('Highest waves off this coast in the next 7 days: about {0} m.', [wave.toFixed(1)])
          : sea.loading
            ? t('Loading…')
            : t('No sea forecast for this place. It may lie inland.'),
      why: `${
        sea.value?.data.level
          ? t('Highest sea level, tide included: {0} m above the mean, on {1}.', [
              sea.value.data.level.m.toFixed(1),
              day(sea.value.data.level.at),
            ])
          : ''
      } ${t('A cyclone surge can be far higher. INCOIS publishes the official surge and wave warnings.')}`,
    },
    {
      key: 'slide',
      icon: Mountain,
      name: t('Landslides'),
      basis: 'untested',
      level: null, // no tested link between this rain and local slides, so no rating is given
      main: !f
        ? none
        : hill
          ? t('Hill area at {0} m: {1} mm of rain is expected in 3 days.', [
              Math.round(f.elevationM),
              o?.rain?.next3 ?? '–',
            ])
          : t('This place lies at {0} m, outside the hills we look at.', [Math.round(f.elevationM)]),
      why: t(
        'Steep slopes slip more easily after long rain. The rain marks are a simple rule, not tested on local landslides.',
      ),
    },
    {
      key: 'fire',
      icon: Flame,
      name: t('Forest and grass fires'),
      basis: forest?.chance != null ? 'early' : 'untested',
      level: raise(
        !o?.fire ? null : o.fire.rh <= 25 && o.fire.wind >= 20 ? 2 : o.fire.rh <= 30 ? 1 : 0,
        +(forest?.chance != null && forest.chance >= fireTest.line),
      ),
      main:
        forest?.chance != null
          ? t('Chance that satellites see 5 or more hot spots in the forests around {0} today: {1}.', [
              t(forest.name),
              pct(forest.chance),
            ])
          : o?.fire
            ? t('Driest hour: humidity {0}%, wind {1} km/h.', [
                Math.round(o.fire.rh),
                Math.round(o.fire.wind),
              ])
            : none,
      why:
        burning === undefined
          ? t('The satellite heat list did not answer.')
          : t('Satellites saw {0} hot spots within 25 km in 7 days. Many are farm fires or factories.', [
              burning,
            ]),
    },
    {
      key: 'dry',
      icon: Sprout,
      name: t('Drought'),
      basis: 'watch',
      level: null,
      main:
        normal.value?.data.percentile != null
          ? t('Rain in the 30 days to {0}: {1} mm, more than in {2}% of the same periods since 1991.', [
              day(normal.value.data.to),
              Math.round(normal.value.data.last30Mm ?? 0),
              normal.value.data.percentile,
            ])
          : normal.loading
            ? t('Loading…')
            : none,
      why: t('This is about rain only. It says nothing about reservoirs, wells or crops.'),
    },
    {
      key: 'quake',
      icon: Activity,
      name: t('Earthquakes and tsunamis'),
      basis: 'watch',
      level: null,
      seen: Boolean(shook?.length),
      main: shook
        ? `${t('Earthquakes of magnitude 4.5 or more within 500 km in 30 days: {0}.', [shook.length])} ${
            big
              ? t('A magnitude {0} earthquake was recorded in the last 24 hours. Check INCOIS now.', [
                  big.magnitude.toFixed(1),
                ])
              : ''
          }`
        : none,
      why: t(
        'Nobody can predict an earthquake. If the ground shakes long or the sea draws back, go to high ground at once.',
      ),
    },
  ];
  const watch = cards.filter(c => (c.level ?? 0) > 0),
    alarm = official.value?.data.length ?? 0,
    order = [...cards].sort(
      (a, b) => (b.level ?? -1) - (a.level ?? -1) || cards.indexOf(a) - cards.indexOf(b),
    );
  const asked = w.value ?? null,
    from = f ? f.daily.time.findIndex(d => d >= indiaHour().slice(0, 10)) : -1,
    strip: Day[] =
      f && from >= 0
        ? f.daily.time.slice(from, from + 7).map((d, i) => ({
            day: d,
            rainMm: f.daily.precipitation_sum[from + i],
            maxC: f.daily.temperature_2m_max[from + i],
            chance: days.find(x => x.day === d)?.chance ?? null,
          }))
        : (local.value?.data.days ?? []).map(d => ({ ...d, chance: null })),
    rated = order.filter(c => c.level !== null || c.seen || (!f && ['rain', 'heat', 'wind'].includes(c.key))),
    rest = order.filter(c => !rated.includes(c)),
    seen = observed.value?.data,
    now = seen
      ? t('Measured at {0} airport, {1} km away, {2}: {3}°C.', [
          t(seen.station),
          seen.km,
          when(seen.at),
          seen.tempC,
        ])
      : asked &&
        `${t('Now about {0}°C by the weather model.', [Math.round(asked.data.current.temperatureC)])}${
          observed.value ? ` ${t('No thermometer near here is connected.')}` : ''
        }`;
  return (
    <div className={`space-y-4 ${w.loading ? 'min-h-[58rem]' : ''}`} data-testid="outlook">
      <PlaceBar />
      {!asked ? (
        <Waiting s={w} what={t('Forecast for this place')} retry={() => again(n + 1)}>
          <p>{t('The risk cannot be assessed now. This does not mean that there is no danger.')}</p>
        </Waiting>
      ) : (
        <section
          aria-label={t('Assessment for this place')}
          className={`panel space-y-3 border-l-4! p-5 ${alarm ? 'border-l-critical! bg-critical/8!' : watch.length ? 'border-l-warning!' : 'border-l-brand!'}`}
        >
          <dl className="grid gap-x-6 gap-y-4 text-sm md:grid-cols-[13rem_1fr]" data-testid="at-a-glance">
            <Ask icon={Thermometer} q={t('What is happening now?')}>
              <p>{now}</p>
              <p>
                {alarm
                  ? t('Official warnings: {0} active. Read them first.', [alarm])
                  : t('Official warnings are not connected here. Check the IMD page.')}
              </p>
            </Ask>
            <Ask icon={CalendarDays} q={t('What could happen next?')}>
              <p role="status" className="text-xl font-semibold leading-snug" data-testid="outlook-main">
                {alarm
                  ? t('An official warning is active. Read it first.')
                  : watch.length
                    ? t('Next 7 days, the models point to: {0}.', [watch.map(c => c.name).join(', ')])
                    : maybe
                      ? t(
                          'Heavy rain in the next 5 days: low chance by the models, but it cannot be ruled out.',
                        )
                      : t('Heavy rain, heat and strong wind: low chance here this week by the models.')}
              </p>
              <p data-testid="not-assessed">
                {t(
                  'Not assessed here: street and river floods, dam releases, landslides, storm surge, earthquakes, tsunamis. This is not an all-clear.',
                )}
              </p>
            </Ask>
            <Ask icon={ClipboardCheck} q={t('What should I do?')}>
              <p>
                {watch.length || alarm
                  ? t(
                      'Read the official warning, avoid low ground and moving water, and keep phones charged.',
                    )
                  : t('Look at the official forecast once a day and finish your household checklist.')}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  className={primary}
                  onClick={() => open(alarm ? '/app/maps/map' : '/app/prepare/ready')}
                >
                  {alarm ? t('Read the official warning') : t('Get ready: household checklist')}
                </button>
                <a
                  className={`${btn} inline-flex min-h-10 items-center`}
                  href="https://mausam.imd.gov.in/chennai/"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t('Official forecast (IMD)')}
                </a>
              </div>
            </Ask>
            {!full && (
              <Ask icon={Phone} q={t('Where can I find help?')}>
                <Nearest place={place} />
                <div className="flex flex-wrap gap-2 pt-1">
                  <a className={`${btn} inline-flex min-h-11 items-center`} href="tel:112">
                    {t('Call 112')}
                  </a>
                  <button className={`${btn} min-h-11`} onClick={() => open('/app/prepare/hospitals')}>
                    {t('Hospitals near you')}
                  </button>
                  <button className={`${btn} min-h-11`} onClick={() => open('/app/respond/report')}>
                    {t('Report an incident')}
                  </button>
                </div>
              </Ask>
            )}
            <Ask icon={ShieldQuestion} q={t('How sure is this?')}>
              <p>
                {t('A computer forecast, tested on past days only.')}{' '}
                <span data-testid="outlook-age">
                  {t(
                    asked.stale
                      ? 'The source is not answering; this is the saved forecast of {0}.'
                      : 'Forecast loaded {0}.',
                    [when(asked.fetchedAt)],
                  )}{' '}
                  {t('New forecasts come several times a day.')}
                </span>
              </p>
              <details data-testid="outlook-facts">
                <summary className="cursor-pointer font-semibold">{t('What the tests showed')}</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5">
                  <li>
                    {t(
                      'Heavy rain one day ahead: {0} of {1} cases reached 5% or more, with {2} false alarms, and only {3} reached 20%. Nothing here has been confirmed by live forecasts yet.',
                      [rain1.possible.tp, rain1.events, rain1.possible.fp, rain1.likely.tp],
                    )}
                  </li>
                  <li>{t('Which streets will flood cannot be forecast.')}</li>
                  <li>
                    {t('Official warnings, rain gauges, river gauges and dam reports are not connected.')}
                  </li>
                </ul>
                {!full && <SourceNote r={asked} />}
              </details>
            </Ask>
          </dl>
        </section>
      )}
      {(!w.loading || f) && (
        <>
          {!f && local.value && (
            <p className="text-sm" data-testid="local-forecast">
              {t('The NOAA model answers for this place. Its run of {0} gives:', [local.value.data.runOn])}
            </p>
          )}
          {strip.length > 0 && <Week days={strip} />}
          <ul className="panel divide-y divide-op-border px-4" aria-label={t('Hazards in the next 7 days')}>
            {(full ? rated : rated.slice(0, 3)).map(c => (
              <Hazard key={c.key} c={c} />
            ))}
          </ul>
          {full ? (
            <>
              <details className="group panel px-4 text-sm" open={rest.some(c => c.key === 'slide' && hill)}>
                <summary className="flex cursor-pointer items-center gap-2 py-3 font-semibold">
                  <ChevronDown size={15} aria-hidden className="group-open:rotate-180" />
                  {t('No forecast here for: {0}', [rest.map(c => c.name).join(', ')])}
                </summary>
                <ul className="divide-y divide-op-border border-t border-op-border">
                  {rest.map(c => (
                    <Hazard key={c.key} c={c} />
                  ))}
                </ul>
              </details>
              <Evidence asked={asked} rain={rain.value} />
            </>
          ) : (
            <button className={`${btn} min-h-10`} onClick={() => open('/app/hazards/weather')}>
              {t('All ten hazards and the evidence')}
            </button>
          )}
        </>
      )}
    </div>
  );
}
/** One of the five questions, with its answer beside it. */
const Ask = ({ icon: Icon, q, children }: { icon: LucideIcon; q: string; children: React.ReactNode }) => (
  <div className="contents max-md:block max-md:space-y-1.5">
    <dt className="flex items-start gap-2 font-semibold max-md:border-t max-md:border-op-border max-md:pt-3 max-md:first:border-0">
      <Icon size={18} aria-hidden className="mt-0.5 shrink-0 text-brand" />
      {q}
    </dt>
    <dd className="space-y-1.5">{children}</dd>
  </div>
);
/** The nearest hospital that may take an emergency. The map is made by volunteers, so it says so. */
function Nearest({ place }: { place: { lat: number; lng: number } }) {
  const lang = useLang(),
    s = useGet<{ data: PlaceHit[] }>(
      `/places/nearby?lat=${place.lat.toFixed(4)}&lng=${place.lng.toFixed(4)}&kind=hospital&km=25&limit=40`,
    ),
    may = (s.value?.data ?? []).filter(h => ['emergency', 'public'].includes(h.care ?? '')),
    h = may[0] ?? s.value?.data[0];
  if (!s.value)
    return <p>{s.loading ? t('Looking for the nearest hospital…') : t('In danger, call 112.')}</p>;
  if (!h) return <p>{t('No hospital is mapped within 25 km. Call 108 for an ambulance.')}</p>;
  return (
    <p data-testid="nearest-hospital">
      {t('Nearest: {0}, {1} km in a straight line.', [
        (lang === 'ta' && h.nameTa) || h.name,
        (h.metres! / 1000).toFixed(1),
      ])}{' '}
      <span className="text-text-muted">
        {t(CARE[h.care as keyof typeof CARE] ?? 'The map does not say whether it takes emergencies')}.{' '}
        {t('From a volunteer map; call first.')}
      </span>
    </p>
  );
}
interface Day {
  day: string;
  rainMm: number | null;
  maxC: number | null;
  chance: number | null;
}
/** The week at a glance. The bar is the rain of the day beside the wettest one; the number stands under it. */
function Week({ days }: { days: Day[] }) {
  const lang = useLang(),
    top = Math.max(20, ...days.map(d => d.rainMm ?? 0));
  return (
    <ol
      className="panel grid divide-x divide-op-border text-center text-sm"
      style={{ gridTemplateColumns: `repeat(${days.length}, minmax(0, 1fr))` }}
      aria-label={t('The next days')}
      data-testid="week"
    >
      {days.map(d => (
        <li key={d.day} className="flex flex-col items-center gap-0.5 px-1 py-3">
          <span className="text-xs font-semibold">
            {new Date(`${d.day}T12:00:00`).toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-IN', {
              weekday: 'short',
            })}
          </span>
          <b className="text-lg tabular-nums">{d.maxC === null ? '–' : `${Math.round(d.maxC)}°`}</b>
          <span aria-hidden className="flex h-8 w-3 items-end">
            <span
              className="w-full rounded-t-sm bg-info"
              style={{ height: `${Math.max(d.rainMm ? 6 : 0, (100 * (d.rainMm ?? 0)) / top)}%` }}
            />
          </span>
          <span className="text-xs tabular-nums">
            {d.rainMm === null ? '–' : `${d.rainMm < 1 ? 0 : Math.round(d.rainMm)} mm`}
          </span>
          {d.chance !== null && d.chance >= 0.05 && (
            <span className="text-xs text-warning">{t('heavy rain {0}%', [Math.round(100 * d.chance)])}</span>
          )}
        </li>
      ))}
    </ol>
  );
}
/** One hazard in one line. Why, and how far it can be trusted, is one tap away. */
function Hazard({ c }: { c: Card }) {
  return (
    <li data-hazard={c.key} className="text-sm">
      <details className="group py-3">
        <summary className="grid cursor-pointer list-none grid-cols-[1.25rem_1fr_auto] items-start gap-x-3 gap-y-1">
          <c.icon size={18} aria-hidden className="mt-0.5 text-brand" />
          <h3 className="text-[15px] font-semibold leading-snug">{c.name}</h3>
          <span className={`border px-1.5 py-0.5 text-xs font-semibold ${TONE[c.level ?? 0]}`}>
            {c.level === null
              ? t('Not rated')
              : c.says
                ? t(c.says)
                : c.level === 0 && ['early', 'weak'].includes(c.basis)
                  ? t(UNSURE)
                  : t(LEVEL[c.level])}
            <ChevronDown
              size={13}
              aria-hidden
              className="ml-1 inline text-text-muted group-open:rotate-180"
            />
          </span>
          <span className="col-span-2 col-start-2">{c.main}</span>
        </summary>
        <div className="mt-2 space-y-1 pl-8 text-text-muted">
          <p>{c.why}</p>
          <p className="font-semibold">
            {t(EVIDENCE[evidence(c)])} · {t(BASIS[c.basis])}
          </p>
        </div>
      </details>
    </li>
  );
}
const evidence = (c: Card): keyof typeof EVIDENCE =>
  c.seen
    ? 'seen'
    : c.level === null
      ? 'unknown'
      : c.level > 0
        ? c.basis === 'tested'
          ? 'model'
          : 'early'
        : ['early', 'weak'].includes(c.basis) && !c.says
          ? 'early'
          : 'none';
/** The test behind the forecasts, for who wants to check it. */
function Evidence({ asked, rain }: { asked: OpenReply<unknown> | null; rain: OpenReply<unknown> | null }) {
  const rain1 = SKILL.three['1'];
  return (
    <details className="group panel p-4 text-sm">
      <summary className="flex cursor-pointer items-center gap-2 font-semibold">
        <ChevronDown size={15} aria-hidden className="group-open:rotate-180" />
        {t('How good are these forecasts?')}
      </summary>
      <div className="mt-3 space-y-3">
        <p>
          {t(
            'Fitted on February 2024 to September 2025 and tested on October 2025 to December 2026 at {0} places; fires were fitted on 2019 to 2023 and tested on 2024 and 2025. Rain is judged by a daily map made from rain gauges, because single stations left out most dry days.',
            [SKILL.stations.length],
          )}
        </p>
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="group"
          aria-label={t('Table, scrolls sideways or down')}
        >
          <table className="w-full text-left">
            <thead>
              <tr>
                {[
                  'What was forecast',
                  'Caught',
                  'Missed',
                  'False alarms',
                  'Quiet days right',
                  'Better than the season average by',
                ].map(h => (
                  <th key={h} className="py-1 pr-3">
                    {t(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {TESTS.map(([name, days, c, skill]) => (
                <tr key={name + days} className="border-t border-op-border">
                  <td className="py-1 pr-3">
                    {t(name)}
                    {days > 0 && `, ${days === 1 ? t('1 day ahead') : t('{0} days ahead', [days])}`}
                  </td>
                  <td className="pr-3">{c.tp}</td>
                  <td className="pr-3">{c.fn}</td>
                  <td className="pr-3">{c.fp}</td>
                  <td className="pr-3">{'tn' in c ? c.tn : '–'}</td>
                  <td>
                    {skill
                      ? t(
                          '{0}% (likely {1} to {2}%)',
                          [skill[0], skill[1], skill[2]].map(v => Math.round(v * 100)),
                        )
                      : '–'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>
          {t(
            'Highest temperature one day ahead: usually wrong by {0}°C. Repeating the last full day would be wrong by {1}°C, the season average by {2}°C. Heavy rain was tested on only {3} days, so its numbers may change.',
            [SKILL.heat['1'].mae, SKILL.heat['1'].persistence, SKILL.heat['1'].climatology, rain1.events],
          )}
        </p>
        <Record />
        {asked && <SourceNote r={asked} />}
        <p>
          {t(
            'Heavy rain is called low only below a line that {0} of {1} heavy days fell under in the test, one day ahead. From 20% on, about half of the calls were right; from 5% on, about one in five. The 20% line suits a person for whom a miss costs 5 times as much as a false alarm, the 5% line 20 times.',
            [rain1.watch.fn, rain1.events],
          )}
        </p>
        {rain && <SourceNote r={rain} />}
      </div>
    </details>
  );
}

const METHODS: Record<string, string> = {
  [METHOD]: 'Open-Meteo forecast',
  'resqnet-gfs-1': 'Our chances from NOAA GFS',
  [HEAT_METHOD]: 'Our temperature, less recent errors',
  [THREE_METHOD]: 'Our rain chances from three models',
};
const STATUS: Record<ForecastRow['status'], string> = {
  pending: 'Waiting for the day or its measurement',
  evaluated: 'Compared',
  missing: 'No measurement was published',
};
export const methodName = (m: string) => t(METHODS[m] ?? m);
/** Forecasts stored before the day, beside what was measured. Misses stay in the list. */
export function Record({ rows }: { rows?: ForecastRow[] }) {
  const s = useGet<{ data: ForecastRow[] }>(rows ? null : '/open/forecast-record'),
    all = rows ?? s.value?.data;
  if (!all) return null;
  const n = (k: ForecastRow['status']) => all.filter(r => r.status === k).length,
    shown = [...all].sort((a, b) => +(b.status === 'evaluated') - +(a.status === 'evaluated')).slice(0, 60),
    name = (id: string) => STATIONS.find(x => x.id === id)?.name ?? id,
    v = (x: number | null, p = 0) => (x === null ? '–' : (Math.round(x * 10 ** p) / 10 ** p || 0).toFixed(p)); // no "-0";
  return (
    <div data-testid="forecast-record">
      <h4 className="font-semibold">{t('Our own record')}</h4>
      <p>
        {all.length
          ? t(
              '{0} station forecasts are stored since {1}: {2} compared, {3} waiting, {4} without a published measurement. Measurements arrive one or more days late.',
              [
                all.length,
                when(all.map(r => r.issuedAt).sort()[0]),
                n('evaluated'),
                n('pending'),
                n('missing'),
              ],
            )
          : t('No forecast has been stored yet. One is stored each day the server runs.')}
      </p>
      {shown.length > 0 && (
        <div
          className="mt-2 max-h-72 overflow-auto"
          tabIndex={0}
          role="group"
          aria-label={t('Table, scrolls sideways or down')}
        >
          <table className="w-full min-w-[46rem] text-left text-xs">
            <thead>
              <tr>
                {['Made', 'For', 'Place', 'Method', 'Forecast', 'Measured', 'Error', 'Status'].map(h => (
                  <th key={h} className="py-1 pr-3">
                    {t(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {shown.map(r => {
                const wet = seenRain(r);
                return (
                  <tr key={r.id} className="border-t border-op-border align-top">
                    <td className="py-1 pr-3">{when(r.issuedAt)}</td>
                    <td className="pr-3">
                      {r.validOn}
                      <br />
                      {r.leadDays === 1 ? t('1 day ahead') : t('{0} days ahead', [r.leadDays])}
                    </td>
                    <td className="pr-3">{name(r.station)}</td>
                    <td className="pr-3">
                      {methodName(r.method)}
                      <br />
                      <span className="text-text-muted">{r.method}</span>
                    </td>
                    <td className="pr-3">
                      {v(r.rainMm)} mm{r.maxC !== null && `, ${v(r.maxC)}°C`}
                      {r.rainChance !== null &&
                        `, ${t('heavy rain {0}%', [(100 * r.rainChance).toFixed(1)])}`}
                    </td>
                    <td className="pr-3">
                      {r.status === 'evaluated' ? `${v(wet)} mm, ${v(r.seenMaxC)}°C` : '–'}
                    </td>
                    <td className="pr-3">
                      {r.rainMm !== null && wet !== null && `${v(r.rainMm - wet)} mm `}
                      {r.maxC !== null && r.seenMaxC !== null && `${v(r.maxC - r.seenMaxC, 1)}°C`}
                    </td>
                    <td>{t(STATUS[r.status])}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
