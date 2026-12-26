import React from 'react';
import {
  Activity,
  ChevronDown,
  CloudLightning,
  CloudRain,
  Flame,
  Mountain,
  Sprout,
  Sun,
  Tornado,
  Waves,
  type LucideIcon,
} from 'lucide-react';
import { t, useLang, when } from '../lib/i18n';
import { useGet } from '../lib/useApi';
import { go } from '../lib/router';
import { RIVERS, metres } from '../shared/places';
import {
  METHOD,
  outlook,
  riverLevel,
  SKILL,
  STATIONS,
  type Level,
  type PlaceForecast,
} from '../shared/outlook';
import type { StationChances } from '../shared/chances';
import { SourceNote, Waiting, type OpenReply } from './OpenSource';
import { PlaceBar, placeName, usePlace } from './Place';
import { btn } from './ui';

/** How far a statement can be trusted. Shown on every card, so a tested forecast is never mistaken for an untested one. */
const BASIS = {
  tested: 'Tested: better than the season average',
  early: 'Experimental: tested on few events',
  untested: 'Forecast, not tested here',
  weak: 'Weak in our test',
  watch: 'Watching only, no forecast',
} as const;
const LEVEL = ['No signal in the forecast', 'Watch', 'High', 'Very high'];
/** A forecast that misses most events cannot say "no signal" and be understood. */
const UNSURE = 'Cannot be ruled out';
type Counts = { tp: number; fp: number; fn: number; tn?: number };
const gain = (x: { brierSkill: number; brierSkill90: number[] }) => [x.brierSkill, ...x.brierSkill90];
/** Every row of the test, good or bad: what, days ahead, counts, gain over the season average with its likely range. */
const TESTS: [string, number, Counts, number[] | null][] = [
  ...(['1', '2', '3', '5', '7'] as const).map(
    k =>
      ['Rain of 64.5 mm or more', +k, SKILL.rain[k].model, gain(SKILL.rain[k])] as [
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
    rivers = useGet<
      OpenReply<
        {
          river: string;
          place: string;
          lat: number;
          lng: number;
          time: string[];
          flow: (number | null)[];
        }[]
      >
    >('/open/rivers'),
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
    official = useGet<{ data: unknown[] }>('/alerts/active');
  const day = (d: string) =>
      new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString(lang === 'ta' ? 'ta-IN' : 'en-IN', {
        weekday: 'long',
        day: 'numeric',
        month: 'short',
      }),
    f = w.value?.data,
    o = f ? outlook(f) : null,
    none = t('Not known. The source did not answer.');
  const river = RIVERS.map(r => ({ r, d: km(place, { lat: r[2], lng: r[3] }) })).sort((a, b) => a.d - b.d)[0],
    flow = rivers.value?.data.find(x => x.river === river.r[0]),
    at = flow ? flow.time.findIndex(x => x >= (o?.today ?? new Date().toISOString().slice(0, 10))) : -1,
    peak = flow && at >= 0 ? Math.max(...flow.flow.slice(at).map(v => v ?? -1)) : -1,
    peakDay = flow && peak >= 0 ? flow.time[flow.flow.indexOf(peak, at)] : null;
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
    wet = highest(d => d.rainChance),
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
    raise = (l: Level | null, up: unknown) => (up ? (Math.max(1, l ?? 0) as Level) : l),
    rain1 = SKILL.rain['1'],
    fireTest = SKILL.fire;
  const cards: Card[] = [
    {
      key: 'rain',
      icon: CloudRain,
      name: t('Heavy rain and street flooding'),
      basis: wet ? 'early' : 'weak',
      level: raise(o?.rain?.level ?? null, over(wet, wet?.rainChance, SKILL.rain)),
      main: o?.rain
        ? o.rain.value < 1
          ? t('The forecast shows less than 1 mm of rain on every one of the next 7 days.')
          : t('Wettest day: {0}, about {1} mm.', [day(o.rain.day), Math.round(o.rain.value)])
        : none,
      why: `${
        wet && near
          ? t('Highest chance of 64.5 mm or more around {0} in the next 3 days: {1}, on {2}.', [
              near.name,
              pct(wet.rainChance!),
              day(wet.day),
            ])
          : ''
      } ${
        o?.rain ? t('Last 2 days: {0} mm, next 3 days: {1} mm.', [o.rain.before, o.rain.next3 ?? '–']) : ''
      } ${t('One day ahead, our test caught {0} of {1} such cases. Which streets will flood cannot be forecast.', [rain1.model.tp, rain1.events])}`,
    },
    {
      key: 'heat',
      icon: Sun,
      name: t('Heat'),
      basis: hot ? 'tested' : 'untested',
      level: raise(o?.heat?.level ?? null, over(hot, hot?.maxC, SKILL.heat)),
      main: hot
        ? t('Hottest day: {0}, about {1}°C.', [day(hot.day), Math.round(hot.maxC!)])
        : o?.heat
          ? t('Hottest day: {0}, about {1}°C.', [day(o.heat.day), Math.round(o.heat.value)])
          : none,
      why: `${o?.heat?.feels ? t('With the humidity it can feel like {0}°C.', [Math.round(o.heat.feels.value)]) : ''} ${
        hot && near
          ? t('Corrected with past readings at {0}; 9 of 10 days are within {1}°C.', [
              near.name,
              SKILL.heat['1'].within90,
            ])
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
      main:
        river.d > 60
          ? t('No river we follow is within 60 km. The risk cannot be assessed here.')
          : flow && peakDay
            ? t('{0} at {1}: modelled flow peaks at {2} m³/s on {3}. {4}', [
                t(flow.river),
                t(flow.place),
                Math.round(peak),
                day(peakDay),
                riverLevel(flow.river, peak)
                  ? t('That is high for this model.')
                  : t('The model shows no high flow, which proves nothing about the river.'),
              ])
            : none,
      why: t(
        'Do not rely on this. In our test the model showed {0} of {1} real floods, and {2} of its {3} rises were false alarms. It does not know when dams are opened. Ask the Central Water Commission.',
        [
          SKILL.river.events.tp,
          SKILL.river.events.floods,
          SKILL.river.events.fp,
          SKILL.river.events.fp + SKILL.river.events.tp,
        ],
      ),
    },
    {
      key: 'storm',
      icon: CloudLightning,
      name: t('Thunderstorms and lightning'),
      basis: thunder ? 'tested' : 'untested',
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
      level: o?.rain?.next3 == null || !hill ? null : o.rain.next3 >= 150 ? 2 : o.rain.next3 >= 75 ? 1 : 0,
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
      basis: forest?.chance != null ? 'tested' : 'untested',
      level: raise(
        !o?.fire ? null : o.fire.rh <= 25 && o.fire.wind >= 20 ? 2 : o.fire.rh <= 30 ? 1 : 0,
        forest?.chance != null && forest.chance >= fireTest.line,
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
    order = [...cards].sort(
      (a, b) => (b.level ?? -1) - (a.level ?? -1) || cards.indexOf(a) - cards.indexOf(b),
    ),
    first = full ? order : order.slice(0, 4);
  return (
    <div className="space-y-4" data-testid="outlook">
      <PlaceBar />
      {!w.value ? (
        <Waiting s={w} what={t('Forecast for this place')} retry={() => again(n + 1)}>
          <p>{t('The risk cannot be assessed now. This does not mean that there is no danger.')}</p>
        </Waiting>
      ) : (
        <div
          role="status"
          className={`border-l-4 p-3 ${watch.length ? 'border-warning bg-warning/10' : 'border-brand bg-brand/5'}`}
        >
          <p className="text-lg font-semibold" data-testid="outlook-main">
            {watch.length
              ? t('Next 7 days, take note of: {0}.', [watch.map(c => c.name).join(', ')])
              : t(
                  'No hazard reaches our watch level in this 7-day forecast. That is not an all-clear: one day ahead, our test missed {0} of {1} cases of heavy rain.',
                  [rain1.model.fn, rain1.events],
                )}
          </p>
          <p className="text-sm">
            {t('This is a computer forecast, not an official warning.')}{' '}
            {official.value?.data.length
              ? t('An official alert is active. Read it on the map page.')
              : t('No official warning feed is connected to ResQNet, so always check IMD and TNSDMA.')}
          </p>
          <p className="mt-1 text-xs text-text-muted" data-testid="outlook-age">
            {t('Place: {0}. Forecast loaded {1}. Reliability is written on every card.', [
              placeName(place) || t('Chosen point'),
              when(w.value.fetchedAt),
            ])}
          </p>
        </div>
      )}
      <ul className={`grid gap-3 sm:grid-cols-2 ${full ? 'xl:grid-cols-3' : 'xl:grid-cols-4'}`}>
        {first.map(c => (
          <li key={c.key} className="panel flex flex-col gap-2 p-4 text-sm" data-hazard={c.key}>
            <div className="flex items-start gap-2">
              <c.icon size={18} aria-hidden className="mt-0.5 shrink-0 text-brand" />
              <h3 className="grow text-[15px] font-semibold leading-snug">{c.name}</h3>
            </div>
            <span className={`self-start border px-1.5 py-0.5 text-xs font-semibold ${TONE[c.level ?? 0]}`}>
              {c.level === null
                ? t('Not rated')
                : c.level === 0 && ['early', 'weak'].includes(c.basis)
                  ? t(UNSURE)
                  : t(LEVEL[c.level])}
            </span>
            <p>{c.main}</p>
            {c.why && <p className="text-xs text-text-muted">{c.why}</p>}
            <p
              className={`mt-auto pt-1 text-xs font-semibold ${c.basis === 'weak' ? 'text-warning' : 'text-text-muted'}`}
            >
              {t(BASIS[c.basis])}
            </p>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        {!full && (
          <button className={btn} onClick={() => open('/app/hazards/weather')}>
            {t('All ten hazards and the evidence')}
          </button>
        )}
        <button className={btn} onClick={() => open('/app/prepare/ready')}>
          {t('Get ready: household checklist')}
        </button>
        <button className={btn} onClick={() => open('/app/respond/report')}>
          {t('Report an incident')}
        </button>
        <button className={btn} onClick={() => open('/app/prepare/shelters')}>
          {t('Find a relief centre')}
        </button>
      </div>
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
          {w.value && <SourceNote r={w.value} />}
          {rivers.value && <SourceNote r={rivers.value} />}
        </div>
      </details>
    </div>
  );
}

/** Forecasts stored before the day, beside what was measured. Misses stay in the list. */
export function Record() {
  const s = useGet<{ data: ForecastRow[] }>('/open/forecast-record');
  if (!s.value) return null;
  const all = s.value.data,
    rain = (r: ForecastRow) => r.seenAreaRainMm ?? r.seenRainMm,
    seen = all.filter(r => rain(r) !== null || r.seenMaxC !== null),
    name = (id: string) => STATIONS.find(x => x.id === id)?.name ?? id,
    v = (x: number | null, p = 0) => (x === null ? '–' : x.toFixed(p));
  return (
    <div data-testid="forecast-record">
      <h4 className="font-semibold">{t('Our own record')}</h4>
      <p>
        {all.length
          ? t(
              '{0} station forecasts are stored since {1}; {2} can be compared so far. Measurements arrive one or more days late.',
              [all.length, when(all.map(r => r.issuedAt).sort()[0]), seen.length],
            )
          : t('No forecast has been stored yet. One is stored each day the server runs.')}
      </p>
      {seen.length > 0 && (
        <ul className="mt-2 max-h-56 overflow-y-auto" tabIndex={0} aria-label={t('Our own record')}>
          {seen.slice(0, 60).map(r => (
            <li
              key={r.issuedOn + r.station + r.validOn + r.method}
              className="border-t border-op-border py-1"
            >
              {t('{0}, {1}: forecast {2} mm, measured {3} mm; forecast {4}°C, measured {5}°C', [
                name(r.station),
                r.validOn,
                v(r.rainMm),
                v(rain(r)),
                v(r.maxC),
                v(r.seenMaxC),
              ])}{' '}
              <span className="text-text-muted">
                {t('made {0}, {1}', [when(r.issuedAt), r.method === METHOD ? 'Open-Meteo' : 'NOAA GFS'])}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
export interface ForecastRow {
  issuedOn: string;
  issuedAt: string;
  station: string;
  validOn: string;
  method: string;
  rainMm: number | null;
  maxC: number | null;
  seenRainMm: number | null;
  seenAreaRainMm: number | null;
  seenMaxC: number | null;
}
