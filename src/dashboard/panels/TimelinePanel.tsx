import { useMemo, useState } from 'react';
import L from 'leaflet';
import { CloudRain, History, Tornado } from 'lucide-react';
import { nice, t, when } from '../../lib/i18n';
import { useGet } from '../../lib/useApi';
import { EDGE } from '../../lib/localMap';
import { areaKm, metres } from '../../shared/places';
import { useDark } from '../../lib/prefs';
import LocalMap from '../../components/LocalMap';
import Chart from '../../components/Chart';
import { SourceNote, Waiting, type OpenReply } from '../../components/OpenSource';
import { btn, field, Head } from '../../components/ui';
import { PlaceBar, placeName, usePlace } from '../../components/Place';

interface Event {
  slug: string;
  name: string;
  hazards: string[];
  startsOn: string;
  endsOn: string;
  areas: string[];
  facts: { statement: string; ref?: string }[];
  uncertainty: string | null;
  cycloneSid: string | null;
  refs: { ref: string; organisation: string; title: string; url: string }[] | null;
}
interface Storm {
  sid: string;
  name: string | null;
  startsOn: string;
  endsOn: string;
  windKt: number | null;
  nearestKm: number;
}
interface Quake {
  id: string;
  at: string;
  magnitude: number;
  place: string | null;
  lat: number;
  lng: number;
  depthKm: number;
  url: string;
}
interface Alert {
  id: string;
  kind: string;
  name: string;
  level: string;
  from: string;
  to: string;
  current: boolean;
  severity: string | null;
  url: string | null;
}
interface Row {
  key: string;
  kind: 'event' | 'storm' | 'quake';
  at: string;
  title: string;
  detail: string;
}
const cap = (n: string) => n[0] + n.slice(1).toLowerCase();
/** Storm strength steps, one blue-to-purple family. Knots as recorded; IMD names are not assigned here. */
const force = (k: number | null) =>
  k === null ? '#8a9aa8' : k < 34 ? '#5f9fd8' : k < 64 ? '#2f6fc0' : k < 96 ? '#8a4fb5' : '#a82a5a';

export default function TimelinePanel() {
  const [p] = usePlace(),
    here = placeName(p) || t('Chosen point'),
    e = useGet<{ data: Event[] }>('/open/history/events'),
    s = useGet<{ data: Storm[] }>(`/open/history/cyclones?lat=${p.lat}&lng=${p.lng}`),
    q = useGet<OpenReply<Quake[]>>('/open/quakes'),
    al = useGet<OpenReply<Alert[]>>('/open/alerts');
  const [kind, setKind] = useState<'all' | Row['kind']>('all'),
    [text, setText] = useState(''),
    [from, setFrom] = useState(1960),
    [near, setNear] = useState(200),
    [pick, setPick] = useState(''),
    [more, setMore] = useState(40);
  const far = text.trim() ? Infinity : near; // a search by name or year looks through the whole state
  const rows = useMemo<Row[]>(
    () =>
      [
        ...(e.value?.data ?? []).flatMap(x => {
          const km = areaKm(x.areas, p.lat, p.lng);
          return km !== null && km > far
            ? []
            : {
                key: x.slug,
                kind: 'event' as const,
                at: x.startsOn,
                title: x.name,
                detail: `${x.hazards.map(nice).join(', ')}, ${km === null ? t('Tamil Nadu, districts not named') : t('nearest named area {0} km away', [Math.round(km)])}`,
              };
        }),
        ...(s.value?.data ?? [])
          .filter(x => x.nearestKm <= far)
          .map(x => ({
            key: x.sid,
            kind: 'storm' as const,
            at: x.startsOn,
            title:
              x.name && !/unnamed/i.test(x.name)
                ? t('Cyclone {0}', [cap(x.name)])
                : t('Storm without a name'),
            detail: `${x.windKt !== null ? t('strongest wind {0} km/h', [Math.round(x.windKt * 1.852)]) : t('wind not recorded')}, ${t('{0} km away', [x.nearestKm])}`,
          })),
        ...(q.value?.data ?? [])
          .filter(x => metres(p.lat, p.lng, x.lat, x.lng) <= far * 1000)
          .map(x => ({
            key: x.id,
            kind: 'quake' as const,
            at: x.at,
            title: t('Earthquake {0}', [x.magnitude.toFixed(1)]),
            detail: `${x.place ?? ''}, ${t('{0} km deep', [Math.round(x.depthKm)])}`,
          })),
      ].sort((a, b) => (a.at < b.at ? 1 : -1)),
    [e.value, s.value, q.value, far, p.lat, p.lng],
  );
  const w = text.trim().toLowerCase(),
    shown = rows.filter(
      r =>
        (kind === 'all' || r.kind === kind) &&
        +r.at.slice(0, 4) >= from &&
        (!w || `${r.title} ${r.detail} ${r.at}`.toLowerCase().includes(w)),
    ),
    cur = rows.find(r => r.key === pick) ?? shown[0];
  const now = al.value?.data.filter(a => a.current) ?? [],
    count = (k: Row['kind']) => shown.filter(r => r.kind === k).length;
  return (
    <div className="space-y-5" data-testid="timeline">
      <PlaceBar />
      <section className="panel p-5">
        <Head icon={History} title={t('Past disasters and hazards')} />
        <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <label>
            {t('Search')}
            <input
              type="search"
              className={field}
              value={text}
              onChange={x => {
                setText(x.target.value);
                setPick('');
              }}
              placeholder={t('Michaung, 2015, tsunami')}
            />
          </label>
          <label>
            {t('Kind')}
            <select
              className={field}
              value={kind}
              onChange={x => {
                setKind(x.target.value as typeof kind);
                setPick('');
              }}
            >
              <option value="all">{t('Everything')}</option>
              <option value="event">{t('Written-up events')}</option>
              <option value="storm">{t('Cyclones and storms')}</option>
              <option value="quake">{t('Earthquakes')}</option>
            </select>
          </label>
          <label>
            {t('Since the year {0}', [from])}
            <input
              type="range"
              min="1960"
              max={new Date().getFullYear()}
              value={from}
              onChange={x => setFrom(+x.target.value)}
              className="mt-3 w-full"
            />
          </label>
          <label>
            {t('Within {0} km of {1}', [near, here])}
            <input
              type="range"
              min="50"
              max="1000"
              step="50"
              value={near}
              onChange={x => setNear(+x.target.value)}
              className="mt-3 w-full"
            />
          </label>
        </div>
        <p className="my-3 text-sm" role="status">
          {t('Matching: events {0}, storms {1}, earthquakes {2}.', [
            count('event'),
            count('storm'),
            count('quake'),
          ])}
        </p>
        <div className="mt-4 grid gap-5 lg:grid-cols-[21rem_minmax(0,1fr)]">
          <div>
            <ol
              className="max-h-[38rem] space-y-1 overflow-y-auto pr-1"
              tabIndex={0}
              aria-label={t('Timeline, newest first')}
            >
              {shown.slice(0, more).map(r => (
                <li key={r.key}>
                  <button
                    aria-pressed={cur?.key === r.key}
                    onClick={() => setPick(r.key)}
                    className={`w-full border-l-4 px-3 py-2 text-left text-sm hover:bg-surface-2 ${cur?.key === r.key ? 'bg-brand/10' : ''} ${r.kind === 'event' ? 'border-critical' : r.kind === 'storm' ? 'border-brand' : 'border-gold'}`}
                  >
                    <span className="block font-mono text-xs text-text-muted">{r.at.slice(0, 10)}</span>
                    <b>{r.title}</b>
                    <span className="block text-xs text-text-muted">{r.detail}</span>
                  </button>
                </li>
              ))}
            </ol>
            {shown.length > more && (
              <button className={`${btn} mt-2 w-full`} onClick={() => setMore(more + 100)}>
                {t('Show more')}
              </button>
            )}
            {!shown.length && <Waiting s={e.loading || s.loading ? e : q} what={t('Past events')} />}
            {!shown.length && rows.length > 0 && (
              <p className="text-sm">{t('Nothing matches. Widen the years or the distance.')}</p>
            )}
          </div>
          <div className="min-w-0">
            {cur?.kind === 'event' ? (
              <EventView key={cur.key} e={e.value!.data.find(x => x.slug === cur.key)!} />
            ) : cur?.kind === 'storm' ? (
              <StormView key={cur.key} s={s.value!.data.find(x => x.sid === cur.key)!} />
            ) : cur ? (
              <QuakeView q={q.value!.data.find(x => x.id === cur.key)!} src={q.value!} />
            ) : null}
          </div>
        </div>
        <div className="mt-6">
          <Years rows={shown} from={from} />
        </div>
      </section>
      {al.value && (
        <section className="panel p-4 text-sm">
          <p>
            <b>
              {now.length
                ? t('International alert systems list {0} current events for India:', [now.length])
                : t('International alert systems list no current event for India.')}
            </b>{' '}
            {now.map(a => a.name).join('; ')}
          </p>
          <details className="mt-1">
            <summary className="cursor-pointer">
              {t('Events listed in the past year ({0})', [al.value.data.length])}
            </summary>
            <ul className="mt-1 divide-y divide-op-border">
              {al.value.data.map(a => (
                <li key={a.id} className="py-1">
                  {a.from.slice(0, 10)} ·{' '}
                  {a.url ? (
                    <a className="underline" href={a.url} target="_blank" rel="noreferrer">
                      {a.name}
                    </a>
                  ) : (
                    a.name
                  )}{' '}
                  {a.severity && <span className="text-text-muted">{a.severity}</span>}
                </li>
              ))}
            </ul>
          </details>
          <SourceNote r={al.value} />
        </section>
      )}
    </div>
  );
}
function Years({ rows, from }: { rows: Row[]; from: number }) {
  const dark = useDark(),
    y = Array.from({ length: new Date().getFullYear() - from + 1 }, (_, i) => String(from + i)),
    n = (k: Row['kind']) => y.map(x => rows.filter(r => r.kind === k && r.at.startsWith(x)).length);
  if (y.length < 3) return null;
  return (
    <Chart
      title={t('Records by year')}
      unit={t('records')}
      height={130}
      labels={y}
      tick={l => (+l % 10 === 0 ? l : null)}
      lines={[
        { name: t('Cyclones and storms'), colour: dark ? '#4f9bd9' : '#1d5f96', values: n('storm') },
        { name: t('Earthquakes'), colour: dark ? '#e0702f' : '#c2571a', values: n('quake') },
      ]}
      note={t('More records in later years partly mean better recording, not only more hazards.')}
    />
  );
}
function Around({ from, to }: { from: string; to: string }) {
  const dark = useDark(),
    [p] = usePlace(),
    end = (() => {
      const x = new Date(Date.parse(to) + 5 * 864e5),
        y = new Date(Date.now() - 7 * 864e5);
      return (x < y ? x : y).toISOString().slice(0, 10);
    })(),
    start = new Date(Date.parse(from) - 15 * 864e5).toISOString().slice(0, 10),
    s = useGet<
      OpenReply<{
        daily: {
          time: string[];
          precipitation_sum: (number | null)[];
          wind_gusts_10m_max: (number | null)[];
        };
      }>
    >(
      start >= '1950-01-01' && start < end
        ? `/open/weather/past?lat=${p.lat}&lng=${p.lng}&from=${start}&to=${end}`
        : null,
    ),
    d = s.value?.data.daily,
    k = d ? Math.ceil(d.time.length / 8) : 1;
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <h4 className="flex items-center gap-2 font-semibold">
          <CloudRain size={15} aria-hidden />
          {t('Weather around these dates')}
        </h4>
        <b className="text-sm">{t('At {0}', [placeName(p) || t('Chosen point')])}</b>
      </div>
      {!d ? (
        <Waiting s={s} what={t('Past weather')} />
      ) : (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            <Chart
              height={150}
              title={t('Rain each day')}
              unit="mm"
              labels={d.time}
              tick={(l, i) => (i % k === 0 ? l.slice(5) : null)}
              lines={[
                {
                  name: t('Rain'),
                  colour: dark ? '#4f9bd9' : '#1d5f96',
                  kind: 'bar',
                  values: d.precipitation_sum,
                },
              ]}
            />
            <Chart
              height={150}
              title={t('Strongest gust each day')}
              unit="km/h"
              labels={d.time}
              tick={(l, i) => (i % k === 0 ? l.slice(5) : null)}
              lines={[
                { name: t('Gusts'), colour: dark ? '#2fa37a' : '#1b7f5c', values: d.wind_gusts_10m_max },
              ]}
            />
          </div>
          <SourceNote r={s.value!} />
        </>
      )}
    </section>
  );
}
function EventView({ e }: { e: Event }) {
  return (
    <article className="space-y-4" data-testid="event-view">
      <header>
        <h3 className="font-display text-xl font-semibold">{e.name}</h3>
        <p className="text-sm text-text-muted">
          {e.startsOn} – {e.endsOn} · {e.hazards.map(nice).join(', ')} · {e.areas.join(', ')}
        </p>
      </header>
      <ul className="space-y-2 text-sm">
        {e.facts.map((f, i) => {
          const r = e.refs?.find(x => x.ref === f.ref);
          return (
            <li key={i} className="border-l-2 border-op-border pl-3">
              {f.statement}{' '}
              {r && (
                <a className="text-xs underline" href={r.url} target="_blank" rel="noreferrer">
                  {r.organisation}
                </a>
              )}
            </li>
          );
        })}
      </ul>
      {e.uncertainty && (
        <p className="border border-warning/50 bg-warning/10 p-3 text-sm">
          <b>{t('What is not certain:')}</b> {e.uncertainty}
        </p>
      )}
      {e.cycloneSid && <Track sid={e.cycloneSid} />}
      <Around from={e.startsOn} to={e.endsOn} />
    </article>
  );
}
function Track({ sid }: { sid: string }) {
  const s = useGet<{
      data: {
        at: string;
        lat: number;
        lng: number;
        windNewDelhiKt: number | null;
        windUsaKt: number | null;
      }[];
    }>(`/open/history/cyclones/${sid}`),
    p = s.value?.data;
  if (!p) return <Waiting s={s} what={t('Storm track')} />;
  const w = (x: (typeof p)[0]) => x.windNewDelhiKt ?? x.windUsaKt,
    mid = p[Math.floor(p.length / 2)];
  return (
    <figure>
      <LocalMap
        label={t('Storm track')}
        photo={false}
        bare
        center={[mid.lat, mid.lng]}
        zoom={5}
        className="h-80"
        deps={[p]}
        draw={(g, m) => {
          L.polyline(
            p.map(x => [x.lat, x.lng]),
            { color: EDGE, weight: 4, opacity: 0.5 },
          ).addTo(g);
          p.forEach(x => {
            const k = w(x),
              e = document.createElement('span');
            e.textContent = `${when(x.at)}${k !== null ? `, ${Math.round(k * 1.852)} km/h` : ''}`;
            L.circleMarker([x.lat, x.lng], {
              radius: 5,
              color: '#fff',
              weight: 1,
              fillColor: force(k),
              fillOpacity: 1,
            })
              .bindTooltip(e)
              .addTo(g);
          });
          m.fitBounds(L.latLngBounds(p.map(x => [x.lat, x.lng])).pad(0.15));
        }}
      />
      <figcaption className="mt-1 flex flex-wrap gap-x-4 text-xs text-text-muted">
        {(
          [
            [30, '< 63'],
            [40, '63–118'],
            [70, '119–177'],
            [100, '≥ 178'],
          ] as const
        ).map(([k, l]) => (
          <span key={k} className="flex items-center gap-1">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: force(k) }} />
            {l} km/h
          </span>
        ))}
        <span>{t('Track and wind: NOAA IBTrACS v04r01.')}</span>
      </figcaption>
    </figure>
  );
}
function StormView({ s }: { s: Storm }) {
  const [p] = usePlace();
  return (
    <article className="space-y-4" data-testid="storm-view">
      <header>
        <h3 className="flex items-center gap-2 font-display text-xl font-semibold">
          <Tornado size={19} aria-hidden className="text-brand" />
          {s.name && !/unnamed/i.test(s.name) ? t('Cyclone {0}', [cap(s.name)]) : t('Storm without a name')}
        </h3>
        <p className="text-sm text-text-muted">
          {s.startsOn} – {s.endsOn} ·{' '}
          {t('came within {0} km of {1}', [s.nearestKm, placeName(p) || t('Chosen point')])}
        </p>
      </header>
      <Track sid={s.sid} />
      <Around from={s.startsOn} to={s.endsOn} />
    </article>
  );
}
function QuakeView({ q, src }: { q: Quake; src: OpenReply<unknown> }) {
  return (
    <article className="space-y-3" data-testid="quake-view">
      <header>
        <h3 className="font-display text-xl font-semibold">
          {t('Earthquake {0}', [q.magnitude.toFixed(1)])}
        </h3>
        <p className="text-sm text-text-muted">
          {when(q.at)} · {q.place} · {t('{0} km deep', [Math.round(q.depthKm)])} ·{' '}
          <a className="underline" href={q.url} target="_blank" rel="noreferrer">
            {t('Full record at USGS')}
          </a>
        </p>
      </header>
      <LocalMap
        key={q.id}
        label={t('Place of the earthquake')}
        photo={false}
        bare
        center={[q.lat, q.lng]}
        zoom={6}
        className="h-80"
        deps={[q]}
        draw={g => {
          L.circleMarker([q.lat, q.lng], {
            radius: 4 + q.magnitude * 2,
            color: EDGE,
            weight: 2,
            fillColor: '#c8881f',
            fillOpacity: 0.7,
          }).addTo(g);
        }}
      />
      <SourceNote r={src} />
    </article>
  );
}
