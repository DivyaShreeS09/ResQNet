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
import { outlook, riverLevel, SKILL, STATIONS, type Level, type PlaceForecast } from '../shared/outlook';
import { OfficialLinks, SourceNote, Waiting, type OpenReply } from './OpenSource';
import { PlaceBar, usePlace, type Spot } from './Place';
import { btn } from './ui';

/** How far a statement can be trusted. Shown on every card, so a tested forecast is never mistaken for an untested one. */
const BASIS = {
  measured: 'Forecast, error measured',
  untested: 'Forecast, not tested here',
  weak: 'Weak in our test',
  watch: 'Watching only, no forecast',
} as const;
const LEVEL = ['Below the warning mark', 'Watch', 'High', 'Very high'];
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
export default function Outlook({
  full = true,
  at: given,
}: {
  full?: boolean;
  at?: ReturnType<typeof usePlace>;
}) {
  const lang = useLang(),
    own = usePlace(),
    [place, setPlace] = given ?? own,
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
    sea = useGet<OpenReply<{ days: string[]; highM: (number | null)[] }>>(
      `/open/sea?lat=${place.lat}&lng=${place.lng}`,
    ),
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
  const heavy = SKILL.rain['1'];
  const cards: Card[] = [
    {
      key: 'rain',
      icon: CloudRain,
      name: t('Heavy rain and street flooding'),
      basis: 'weak',
      level: o?.rain?.level ?? null,
      main: o?.rain
        ? o.rain.value < 1
          ? t('No rain worth mentioning is forecast for the next 7 days.')
          : t('Wettest day: {0}, about {1} mm.', [day(o.rain.day), Math.round(o.rain.value)])
        : none,
      why: o?.rain
        ? t(
            'Last 2 days: {0} mm, next 3 days: {1} mm. This forecast missed {2} of {3} heavy-rain days one day ahead, so trust the sky and IMD more. Which streets will flood cannot be forecast.',
            [o.rain.before, o.rain.next3 ?? '–', heavy.missed, heavy.heavyDays],
          )
        : '',
    },
    {
      key: 'heat',
      icon: Sun,
      name: t('Heat'),
      basis: 'measured',
      level: o?.heat?.level ?? null,
      main: o?.heat ? t('Hottest day: {0}, about {1}°C.', [day(o.heat.day), Math.round(o.heat.value)]) : none,
      why: o?.heat?.feels
        ? t(
            'With the humidity it can feel like {0}°C. The forecast is usually wrong by {1}°C. Only IMD declares a heat wave.',
            [Math.round(o.heat.feels.value), SKILL.heat['1'].mae.toFixed(1)],
          )
        : '',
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
                  : t('That is ordinary for this model.'),
              ])
            : none,
      why: t(
        'Do not rely on this. In our test the model showed {0} of {1} real floods, and {2} of its {3} rises were false alarms. It does not know when dams are opened. Ask the Central Water Commission.',
        [
          SKILL.river.total.caught,
          SKILL.river.total.floods,
          SKILL.river.total.falseRises,
          SKILL.river.total.rises,
        ],
      ),
    },
    {
      key: 'storm',
      icon: CloudLightning,
      name: t('Thunderstorms and lightning'),
      basis: 'untested',
      level: o?.storm ? (o.storm.day ? 1 : 0) : null,
      main: !o?.storm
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
      why: t('Storm surge is not calculated. INCOIS publishes the official surge and wave warnings.'),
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
      basis: 'untested',
      level: !o?.fire ? null : o.fire.rh <= 25 && o.fire.wind >= 20 ? 2 : o.fire.rh <= 30 ? 1 : 0,
      main: o?.fire
        ? t('Driest hour: humidity {0}%, wind {1} km/h.', [Math.round(o.fire.rh), Math.round(o.fire.wind)])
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
      <PlaceBar place={place} onChange={(p: Spot, keep?: boolean) => setPlace(p, keep)} />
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
              : t('The 7-day forecast shows nothing unusual here. It can still miss heavy rain.')}
          </p>
          <p className="text-sm">
            {t('This is a computer forecast, not an official warning.')}{' '}
            {official.value?.data.length
              ? t('An official alert is active. Read it on the map page.')
              : t('No official warning feed is connected to ResQNet, so always check IMD and TNSDMA.')}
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
              {c.level === null ? t('Not rated') : t(LEVEL[c.level])}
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
          <button className={btn} onClick={() => open('/app/weather')}>
            {t('All ten hazards and the evidence')}
          </button>
        )}
        <button className={btn} onClick={() => open('/app/ready')}>
          {t('Get ready: household checklist')}
        </button>
        <button className={btn} onClick={() => open('/app/report')}>
          {t('Report an incident')}
        </button>
        <button className={btn} onClick={() => open('/app/shelters')}>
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
              'We compared old forecasts with what {0} weather stations in Tamil Nadu and Karaikal measured afterwards, in 2024 to 2026. Rain readings exist for about one day in six.',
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
                  <th className="py-1 pr-3">{t('Days ahead')}</th>
                  <th className="pr-3">{t('Heavy-rain days warned')}</th>
                  <th className="pr-3">{t('Heavy-rain days missed')}</th>
                  <th className="pr-3">{t('False alarms')}</th>
                  <th className="pr-3">{t('Our chance model beats the season average by')}</th>
                  <th className="pr-3">{t('Highest temperature, usual error')}</th>
                  <th>{t('Error if you just repeat the last reading')}</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {(['1', '2', '3', '5', '7'] as const).map(k => (
                  <tr key={k} className="border-t border-op-border">
                    <td className="py-1 pr-3">{k}</td>
                    <td className="pr-3">{SKILL.rain[k].hits}</td>
                    <td className="pr-3">{SKILL.rain[k].missed}</td>
                    <td className="pr-3">{SKILL.rain[k].falseAlarms}</td>
                    <td className="pr-3">{Math.round(100 * SKILL.rain[k].brierSkill)}%</td>
                    <td className="pr-3">{SKILL.heat[k].mae.toFixed(1)}°C</td>
                    <td>{SKILL.heat[k].yesterday.toFixed(1)}°C</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p>
            {t(
              'Heavy means 64.5 mm or more at the gauge. A day counts as warned when the forecast was 35 mm or more. We also tried to calculate a chance of heavy rain, but it was hardly better than the season average, so no chance is shown.',
            )}
          </p>
          <Record />
          {w.value && <SourceNote r={w.value} />}
          {rivers.value && <SourceNote r={rivers.value} />}
        </div>
      </details>
      {full && (
        <details className="group panel p-4 text-sm">
          <summary className="flex cursor-pointer items-center gap-2 font-semibold">
            <ChevronDown size={15} aria-hidden className="group-open:rotate-180" />
            {t('Official warnings')}
          </summary>
          <div className="mt-3">
            <OfficialLinks />
          </div>
        </details>
      )}
    </div>
  );
}

interface Row {
  issuedOn: string;
  station: string;
  validOn: string;
  rainMm: number | null;
  maxC: number | null;
  seenRainMm: number | null;
  seenMaxC: number | null;
}
/** Forecasts stored before the day, beside what was measured. Misses stay in the list. */
function Record() {
  const s = useGet<{ data: Row[] }>('/open/forecast-record');
  if (!s.value) return null;
  const all = s.value.data,
    seen = all.filter(r => r.seenRainMm !== null || r.seenMaxC !== null),
    name = (id: string) => STATIONS.find(x => x.id === id)?.name ?? id;
  return (
    <div data-testid="forecast-record">
      <h4 className="font-semibold">{t('Our own record')}</h4>
      <p>
        {all.length
          ? t(
              '{0} station forecasts are stored since {1}; {2} can be compared so far. Station readings arrive some days late.',
              [all.length, when(all.at(-1)!.issuedOn), seen.length],
            )
          : t('No forecast has been stored yet. One is stored each day the server runs.')}
      </p>
      {seen.length > 0 && (
        <ul className="mt-2 max-h-56 overflow-y-auto" tabIndex={0} aria-label={t('Our own record')}>
          {seen.slice(0, 40).map(r => (
            <li key={r.issuedOn + r.station + r.validOn} className="border-t border-op-border py-1">
              {t('{0}, {1}: forecast {2} mm, measured {3} mm; forecast {4}°C, measured {5}°C', [
                name(r.station),
                r.validOn,
                r.rainMm ?? '–',
                r.seenRainMm ?? '–',
                r.maxC === null ? '–' : r.maxC.toFixed(0),
                r.seenMaxC === null ? '–' : r.seenMaxC.toFixed(0),
              ])}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
