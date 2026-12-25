import { useMemo, useState } from 'react';
import L from 'leaflet';
import {
  CloudRain,
  Droplets,
  Gauge,
  History,
  Map as MapIcon,
  Megaphone,
  Thermometer,
  Waves,
  Wind,
} from 'lucide-react';
import { t, useLang } from '../../lib/i18n';
import { useGet } from '../../lib/useApi';
import { download } from '../../lib/api';
import { useDark } from '../../lib/prefs';
import LocalMap from '../../components/LocalMap';
import Chart from '../../components/Chart';
import Outlook from '../../components/Outlook';
import { usePlace, type Spot } from '../../components/Place';
import { OfficialLinks, SourceNote, Waiting, type OpenReply } from '../../components/OpenSource';
import { btn, field, Head } from '../../components/ui';
import type { HeatBand } from '../../shared/weather';

interface Now {
  time: string;
  temperatureC: number;
  humidityPct: number;
  feelsLikeC: number;
  heatIndexC: number | null;
  heatBand: HeatBand | null;
  rainMm: number;
  code: number;
  cloudPct: number;
  pressureHpa: number;
  windKmh: number;
  windFromDeg: number;
  gustKmh: number;
}
type Vals = (number | null)[];
interface Forecast {
  elevationM: number;
  current: Now;
  hourly: {
    time: string[];
    temperature_2m: Vals;
    relative_humidity_2m: Vals;
    precipitation: Vals;
    precipitation_probability: Vals;
    wind_speed_10m: Vals;
    wind_gusts_10m: Vals;
    pressure_msl: Vals;
  };
  daily: {
    time: string[];
    temperature_2m_max: Vals;
    temperature_2m_min: Vals;
    precipitation_sum: Vals;
    precipitation_probability_max: Vals;
    wind_gusts_10m_max: Vals;
  };
}
interface Town extends Now {
  name: string;
  lat: number;
  lng: number;
  days: { day: string; rainMm: number | null; maxC: number | null; gustKmh: number | null }[];
}
interface Normal {
  to: string;
  last30Mm: number | null;
  medianMm: number | null;
  percentile: number | null;
  years: number;
  past: { year: number; mm: number }[];
  monthMm: (number | null)[];
  wettest: { day: string; mm: number }[];
}
interface River {
  river: string;
  place: string;
  time: string[];
  flow: Vals;
}
const SKY: [number[], string][] = [
  [[0], 'Clear sky'],
  [[1, 2], 'Some cloud'],
  [[3], 'Cloudy'],
  [[45, 48], 'Fog'],
  [[51, 53, 55, 56, 57], 'Drizzle'],
  [[61, 80], 'Light rain'],
  [[63, 81], 'Rain'],
  [[65, 82], 'Heavy rain'],
  [[95, 96, 99], 'Thunderstorm'],
];
const sky = (c: number) => t(SKY.find(x => x[0].includes(c))?.[1] ?? 'Mixed weather');
const DIR = [
  'north',
  'north-east',
  'east',
  'south-east',
  'south',
  'south-west',
  'west',
  'north-west',
] as const;
const wind = (d: number) => t(DIR[Math.round(d / 45) % 8]);
const HEAT: Record<HeatBand, string> = {
  none: 'No heat stress',
  caution: 'Caution',
  extreme_caution: 'Extreme caution',
  danger: 'Danger',
  extreme_danger: 'Extreme danger',
};
const locale = (l: string) => (l === 'ta' ? 'ta-IN' : 'en-IN'),
  dayName = (d: string, l: string) =>
    new Date(`${d}T12:00:00`).toLocaleDateString(locale(l), { weekday: 'short', day: 'numeric' });
/** Blue steps for rain and warm steps for heat; each value is also written on the map. */
const RAIN = ['#c9d8e2', '#9cc7e6', '#5f9fd8', '#2f6fc0', '#1f3f98', '#5b2a86'],
  WARM = ['#3c78b0', '#5fb0b8', '#d9c25a', '#e39a45', '#d8603f', '#a82a2a'];
const step = (v: number, cuts: number[]) => cuts.filter(c => v >= c).length;
type Show = 'rain0' | 'rain3' | 'temp' | 'heat' | 'wind';

/** What a resident can act on first: the condition, the coming rain, the heat, then the record. */
function WeatherNow({ place, brief }: { place: Spot; brief?: boolean }) {
  const [n, again] = useState(0),
    s = useGet<OpenReply<Forecast>>(`/open/weather?lat=${place.lat}&lng=${place.lng}${n ? `&v=${n}` : ''}`),
    air = useGet<OpenReply<{ pm25: number | null; pm10: number | null; time: string }>>(
      brief ? null : `/open/air?lat=${place.lat}&lng=${place.lng}`,
    ),
    lang = useLang();
  const v = s.value;
  if (!v)
    return (
      <Waiting s={s} what={t('Weather')} retry={() => again(n + 1)}>
        <p>{t('Official forecasts are at the links below.')}</p>
      </Waiting>
    );
  const c = v.data.current,
    d = v.data.daily,
    h = v.data.hourly,
    i = h.time.findIndex(x => x >= c.time.slice(0, 13)),
    next = (k: number) =>
      Math.round(h.precipitation.slice(i, i + k).reduce((a: number, b) => a + (b ?? 0), 0) * 10) / 10,
    today = d.time.indexOf(c.time.slice(0, 10));
  const cell = (Icon: typeof Wind, k: string, val: string, sub?: string) => (
    <div className="relative border-t border-op-border py-2.5 pl-7">
      <dt className="text-xs text-text-muted">
        <Icon size={17} aria-hidden className="absolute left-0 top-3 text-brand" />
        {k}
      </dt>
      <dd className="font-semibold">{val}</dd>
      {sub && <dd className="text-xs text-text-muted">{sub}</dd>}
    </div>
  );
  return (
    <div className="space-y-4" data-testid="weather-now">
      <div className="grid gap-5 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <div>
          <p className="font-display text-5xl font-semibold tabular-nums">{Math.round(c.temperatureC)}°C</p>
          <p className="text-lg">{sky(c.code)}</p>
          <p className="text-sm text-text-muted">{t('Feels like {0}°C', [Math.round(c.feelsLikeC)])}</p>
          <p className="mt-1 text-xs text-text-muted">{t('Modelled for {0}', [c.time.replace('T', ' ')])}</p>
        </div>
        <dl className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
          {cell(
            CloudRain,
            t('Rain expected'),
            t('{0} mm in the next 6 hours', [next(6)]),
            t('{0} mm in the next 24 hours', [next(24)]),
          )}
          {cell(
            Wind,
            t('Wind'),
            t('{0} km/h from the {1}', [Math.round(c.windKmh), wind(c.windFromDeg)]),
            t('gusts {0} km/h', [Math.round(c.gustKmh)]),
          )}
          {cell(
            Thermometer,
            t('Heat index'),
            c.heatIndexC === null ? t('Not known') : `${c.heatIndexC}°C`,
            c.heatBand ? t(HEAT[c.heatBand]) : undefined,
          )}
          {cell(Droplets, t('Humidity'), `${c.humidityPct}%`, t('cloud {0}%', [c.cloudPct]))}
          {cell(
            Gauge,
            t('Air pressure'),
            `${Math.round(c.pressureHpa)} hPa`,
            i > 3 && h.pressure_msl[i] !== null && h.pressure_msl[i - 3] !== null
              ? t('{0} hPa in 3 hours', [
                  `${h.pressure_msl[i]! - h.pressure_msl[i - 3]! >= 0 ? '+' : ''}${(h.pressure_msl[i]! - h.pressure_msl[i - 3]!).toFixed(1)}`,
                ])
              : undefined,
          )}
          {air.value &&
            cell(Waves, t('Fine dust (PM2.5)'), `${air.value.data.pm25 ?? '–'} µg/m³`, t('global model'))}
        </dl>
      </div>
      <ol className="grid grid-cols-3 gap-2 sm:grid-cols-7" aria-label={t('Next seven days')}>
        {d.time.slice(Math.max(0, today), today + 7).map((x, k) => {
          const j = Math.max(0, today) + k;
          return (
            <li key={x} className="border border-op-border p-2 text-center text-sm">
              <b className="block text-xs">{k === 0 ? t('Today') : dayName(x, lang)}</b>
              <span className="font-mono">
                {Math.round(d.temperature_2m_max[j] ?? 0)}°{' '}
                <span className="text-text-muted">{Math.round(d.temperature_2m_min[j] ?? 0)}°</span>
              </span>
              <span
                className={`block font-mono text-xs ${(d.precipitation_sum[j] ?? 0) >= 20 ? 'font-bold text-brand' : 'text-text-muted'}`}
              >
                {d.precipitation_sum[j] ?? '–'} mm
              </span>
              {d.precipitation_probability_max[j] !== null && (
                <span className="block text-[11px] text-text-muted">
                  {d.precipitation_probability_max[j]}%
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {!brief && <HourCharts f={v.data} at={i} />}
      <SourceNote r={v} />
    </div>
  );
}
function HourCharts({ f, at }: { f: Forecast; at: number }) {
  const lang = useLang(),
    dark = useDark(),
    h = f.hourly,
    from = Math.max(0, at - 24),
    to = Math.min(h.time.length, at + 73),
    cut = (v: Vals) => v.slice(from, to),
    labels = h.time.slice(from, to),
    tick = (l: string) =>
      l.endsWith('T00:00') ? dayName(l.slice(0, 10), lang) : l.endsWith('T12:00') ? '12:00' : null,
    B = dark ? '#4f9bd9' : '#1d5f96',
    O = dark ? '#e0702f' : '#c2571a',
    G = dark ? '#2fa37a' : '#1b7f5c';
  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <Chart
        title={t('Rain each hour')}
        unit="mm"
        labels={labels}
        now={at - from}
        tick={tick}
        lines={[{ name: t('Rain'), colour: B, kind: 'bar', values: cut(h.precipitation) }]}
      />
      <Chart
        title={t('Temperature')}
        unit="°C"
        labels={labels}
        now={at - from}
        tick={tick}
        zero={false}
        lines={[{ name: t('Temperature'), colour: O, values: cut(h.temperature_2m) }]}
      />
      <Chart
        title={t('Wind')}
        unit="km/h"
        labels={labels}
        now={at - from}
        tick={tick}
        lines={[
          { name: t('Wind'), colour: G, values: cut(h.wind_speed_10m) },
          {
            name: t('Gusts'),
            colour: dark ? '#a77bd6' : '#8a4fb5',
            dash: true,
            values: cut(h.wind_gusts_10m),
          },
        ]}
      />
      <Chart
        title={t('Air pressure at sea level')}
        unit="hPa"
        labels={labels}
        now={at - from}
        tick={tick}
        zero={false}
        lines={[{ name: t('Pressure'), colour: B, values: cut(h.pressure_msl) }]}
      />
    </div>
  );
}
function StateWeather({ onPick }: { onPick?: (s: Spot) => void }) {
  const s = useGet<OpenReply<Town[]>>('/open/weather/state'),
    [show, setShow] = useState<Show>('rain3');
  const val = (x: Town) =>
    show === 'rain0'
      ? (x.days[0]?.rainMm ?? 0)
      : show === 'rain3'
        ? Math.round(x.days.reduce((a, d) => a + (d.rainMm ?? 0), 0) * 10) / 10
        : show === 'temp'
          ? Math.round(x.temperatureC)
          : show === 'heat'
            ? Math.round(x.heatIndexC ?? x.temperatureC)
            : Math.round(Math.max(...x.days.map(d => d.gustKmh ?? 0)));
  const rain = show === 'rain0' || show === 'rain3',
    cuts = rain
      ? [1, 10, 35, 65, 115]
      : show === 'wind'
        ? [20, 35, 50, 62, 88]
        : show === 'heat'
          ? [22, 27, 32, 39, 52]
          : [18, 24, 30, 35, 40],
    ramp = show === 'temp' || show === 'heat' ? WARM : RAIN,
    unit = rain ? 'mm' : show === 'wind' ? 'km/h' : '°C';
  const rows = useMemo(() => [...(s.value?.data ?? [])].sort((a, b) => val(b) - val(a)), [s.value, show]); // eslint-disable-line react-hooks/exhaustive-deps
  const tabs: [Show, string][] = [
    ['rain3', t('Rain, next 3 days')],
    ['rain0', t('Rain today')],
    ['temp', t('Temperature now')],
    ['heat', t('Heat index now')],
    ['wind', t('Strongest gusts, 3 days')],
  ];
  if (!s.value) return <Waiting s={s} what={t('Weather for the districts')} />;
  return (
    <div className="space-y-3" data-testid="state-weather">
      <div role="group" aria-label={t('What to show')} className="flex flex-wrap gap-1.5">
        {tabs.map(([k, l]) => (
          <button
            key={k}
            aria-pressed={show === k}
            className={`${btn} ${show === k ? 'border-brand! bg-brand/15!' : ''}`}
            onClick={() => setShow(k)}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <LocalMap
          label={t('Map of modelled weather at district towns')}
          center={[10.9, 78.5]}
          zoom={7}
          className="h-[34rem]"
          deps={[s.value, show]}
          draw={g =>
            rows.forEach(x => {
              const v = val(x),
                k = step(v, cuts),
                e = document.createElement('span');
              e.textContent = `${t(x.name)}: ${v} ${unit}`;
              L.marker([x.lat, x.lng], {
                alt: e.textContent,
                icon: L.divIcon({ className: 'value-pin', html: String(Math.round(v)), iconSize: [34, 24] }),
              })
                .bindTooltip(e)
                .on('click', () => onPick?.({ lat: x.lat, lng: x.lng, name: x.name }))
                .addTo(g)
                .getElement()
                ?.style.setProperty('--pin', ramp[k]);
            })
          }
        />
        <div>
          <ol
            className="max-h-[30rem] divide-y divide-op-border overflow-y-auto text-sm"
            tabIndex={0}
            aria-label={t('Districts, highest first')}
          >
            {rows.map(x => (
              <li key={x.name} className="flex items-center gap-2 py-1.5">
                <span aria-hidden className="h-3 w-3" style={{ background: ramp[step(val(x), cuts)] }} />
                {onPick ? (
                  <button
                    className="grow text-left hover:underline"
                    onClick={() => onPick({ lat: x.lat, lng: x.lng, name: x.name })}
                  >
                    {t(x.name)}
                  </button>
                ) : (
                  <span className="grow">{t(x.name)}</span>
                )}
                <span className="font-mono">
                  {val(x)} {unit}
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-text-muted">
            {ramp.map((c, i) => (
              <span key={c} className="flex items-center gap-1">
                <span aria-hidden className="h-2.5 w-4" style={{ background: c }} />
                {i === 0 ? `< ${cuts[0]}` : `≥ ${cuts[i - 1]}`}
              </span>
            ))}{' '}
            {unit}
          </p>
        </div>
      </div>
      <SourceNote r={s.value} />
    </div>
  );
}
function PastWeather({ place }: { place: Spot }) {
  const y = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 10),
    [from, setFrom] = useState('2015-11-01'),
    [to, setTo] = useState('2015-12-15'),
    [q, setQ] = useState({ from: '2015-11-01', to: '2015-12-15' }),
    dark = useDark(),
    lang = useLang();
  const s = useGet<
      OpenReply<{
        daily: {
          time: string[];
          precipitation_sum: Vals;
          temperature_2m_max: Vals;
          temperature_2m_min: Vals;
          wind_gusts_10m_max: Vals;
        };
      }>
    >(`/open/weather/past?lat=${place.lat}&lng=${place.lng}&from=${q.from}&to=${q.to}`),
    n = useGet<OpenReply<Normal>>(`/open/weather/normal?lat=${place.lat}&lng=${place.lng}`);
  const d = s.value?.data.daily,
    sum = d ? Math.round(d.precipitation_sum.reduce((a: number, b) => a + (b ?? 0), 0)) : 0,
    B = dark ? '#4f9bd9' : '#1d5f96',
    O = dark ? '#e0702f' : '#c2571a',
    x = n.value?.data;
  const month = (i: number) => new Date(2001, i, 1).toLocaleDateString(locale(lang), { month: 'short' }),
    P: [string, string, string][] = [
      ['2015-11-01', '2015-12-15', t('Chennai floods, 2015')],
      ['2023-11-25', '2023-12-12', t('Cyclone Michaung, 2023')],
      ['2018-11-08', '2018-11-22', t('Cyclone Gaja, 2018')],
      ['2004-12-15', '2004-12-31', t('Tsunami month, 2004')],
    ];
  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <h3 className="font-semibold">{t('Is it wetter or drier than usual?')}</h3>
        {!x ? (
          <Waiting s={n} what={t('Past rain')} />
        ) : (
          <>
            <p data-testid="normal">
              {x.last30Mm === null || x.percentile === null
                ? t('Not enough past days to compare.')
                : t(
                    '{0} mm fell in the 30 days up to {1}. In the same days of {2} earlier years the middle value was {3} mm. {4} of every 100 of those years were drier.',
                    [x.last30Mm, x.to, x.years, x.medianMm, x.percentile],
                  )}
            </p>
            <div className="grid gap-6 xl:grid-cols-2">
              <Chart
                title={t('Same 30 days in each year')}
                unit="mm"
                labels={[...x.past.map(p => String(p.year)), x.to.slice(0, 4)]}
                tick={(l, i) => (i % 5 === 0 ? l : null)}
                lines={[
                  { name: t('Rain'), colour: B, kind: 'bar', values: [...x.past.map(p => p.mm), x.last30Mm] },
                ]}
              />
              <Chart
                title={t('Average rain by month since 1991')}
                unit="mm"
                labels={x.monthMm.map((_, i) => month(i))}
                tick={l => l}
                lines={[{ name: t('Rain'), colour: B, kind: 'bar', values: x.monthMm }]}
              />
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer font-semibold">
                {t('The ten wettest days since 1991')}
              </summary>
              <ol className="mt-2 grid gap-x-6 sm:grid-cols-2">
                {x.wettest.map(w => (
                  <li key={w.day} className="flex justify-between border-b border-op-border py-1">
                    <button
                      className="underline"
                      onClick={() => {
                        const c = Date.parse(w.day),
                          f = new Date(c - 20 * 864e5).toISOString().slice(0, 10),
                          e = new Date(c + 10 * 864e5).toISOString().slice(0, 10);
                        setFrom(f);
                        setTo(e > y ? y : e);
                        setQ({ from: f, to: e > y ? y : e });
                      }}
                    >
                      {w.day}
                    </button>
                    <span className="font-mono">{Math.round(w.mm)} mm</span>
                  </li>
                ))}
              </ol>
            </details>
            <SourceNote r={n.value!} />
          </>
        )}
      </section>
      <section className="space-y-3">
        <h3 className="font-semibold">{t('Weather on past days')}</h3>
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={e => {
            e.preventDefault();
            setQ({ from, to });
          }}
        >
          <label className="text-sm">
            {t('From')}
            <input
              type="date"
              required
              className={field}
              min="1950-01-01"
              max={y}
              value={from}
              onChange={e => setFrom(e.target.value)}
            />
          </label>
          <label className="text-sm">
            {t('To')}
            <input
              type="date"
              required
              className={field}
              min={from}
              max={y}
              value={to}
              onChange={e => setTo(e.target.value)}
            />
          </label>
          <button className={btn}>{t('Show')}</button>
          {P.map(([a, b, l]) => (
            <button
              key={a}
              type="button"
              className={btn}
              onClick={() => {
                setFrom(a);
                setTo(b);
                setQ({ from: a, to: b });
              }}
            >
              {l}
            </button>
          ))}
        </form>
        {!d ? (
          <Waiting s={s} what={t('Past weather')} />
        ) : (
          <div className="space-y-4" data-testid="past-weather">
            <p>
              {t('{0} mm of rain in {1} days. Wettest day: {2}.', [
                sum,
                d.time.length,
                (() => {
                  const i = d.precipitation_sum.reduce(
                    (m: number, v, k) => ((v ?? -1) > (d.precipitation_sum[m] ?? -1) ? k : m),
                    0,
                  );
                  return `${d.time[i]}, ${d.precipitation_sum[i] ?? '–'} mm`;
                })(),
              ])}{' '}
              <button
                className="underline"
                onClick={() => download(`resqnet-past-weather-${q.from}.json`, s.value)}
              >
                {t('Download')}
              </button>
            </p>
            <div className="grid gap-6 xl:grid-cols-2">
              <Chart
                title={t('Rain each day')}
                unit="mm"
                labels={d.time}
                tick={(l, i) => (i % Math.ceil(d.time.length / 7) === 0 ? l.slice(5) : null)}
                lines={[{ name: t('Rain'), colour: B, kind: 'bar', values: d.precipitation_sum }]}
              />
              <Chart
                title={t('Warmest and coolest')}
                unit="°C"
                zero={false}
                labels={d.time}
                tick={(l, i) => (i % Math.ceil(d.time.length / 7) === 0 ? l.slice(5) : null)}
                lines={[
                  { name: t('Highest'), colour: O, values: d.temperature_2m_max },
                  { name: t('Lowest'), colour: B, values: d.temperature_2m_min },
                ]}
              />
            </div>
            <SourceNote r={s.value!} />
          </div>
        )}
      </section>
    </div>
  );
}
function Rivers() {
  const s = useGet<OpenReply<River[]>>('/open/rivers'),
    sea =
      useGet<OpenReply<{ waveM: number | null; periodS: number | null; seaC: number | null; time: string }>>(
        '/open/sea',
      ),
    dark = useDark();
  if (!s.value) return <Waiting s={s} what={t('River flow')} />;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="space-y-4" data-testid="rivers">
      <p className="text-sm">
        {t(
          'Flow that a global model works out from rain and terrain. It does not include water let out of reservoirs, and it is not a gauge or a flood warning.',
        )}
      </p>
      <div className="grid gap-6 lg:grid-cols-2 2xl:grid-cols-3">
        {s.value.data.map(r => (
          <Chart
            key={r.river}
            height={150}
            title={`${t(r.river)}, ${t(r.place)}`}
            unit="m³/s"
            labels={r.time}
            now={r.time.indexOf(today)}
            tick={(l, i) => (i % 10 === 0 ? l.slice(5) : null)}
            lines={[{ name: t('Modelled flow'), colour: dark ? '#4f9bd9' : '#1d5f96', values: r.flow }]}
          />
        ))}
      </div>
      {sea.value && (
        <p className="text-sm">
          {t('Sea off Chennai: modelled waves {0} m, water {1}°C ({2}).', [
            sea.value.data.waveM ?? '–',
            sea.value.data.seaC ?? '–',
            sea.value.data.time.replace('T', ' '),
          ])}
        </p>
      )}
      <SourceNote r={s.value} />
    </div>
  );
}
export default function WeatherPanel() {
  const spot = usePlace(),
    [place, setPlace] = spot;
  const top = (p: Spot) => {
    setPlace(p);
    window.scrollTo({ top: 0 });
  };
  return (
    <div className="space-y-5" data-testid="weather">
      <h2 className="text-xl font-semibold tracking-tight">{t('What may happen here in the next 7 days')}</h2>
      <Outlook at={spot} />
      <section className="panel p-5">
        <Head icon={CloudRain} title={t('Weather now and next')} />
        <WeatherNow place={place} />
      </section>
      <section className="panel p-5">
        <Head icon={Megaphone} title={t('Official warnings')} />
        <p className="mb-3 text-sm">
          {t('ResQNet does not issue warnings. For decisions about your safety use these official pages.')}
        </p>
        <OfficialLinks />
      </section>
      <section className="panel p-5">
        <Head icon={MapIcon} title={t('Weather across Tamil Nadu')} />
        <StateWeather onPick={top} />
      </section>
      <section className="panel p-5">
        <Head icon={History} title={t('Past weather at this place')} />
        <PastWeather place={place} />
      </section>
      <section className="panel p-5">
        <Head icon={Waves} title={t('Rivers and sea')} />
        <Rivers />
      </section>
    </div>
  );
}
