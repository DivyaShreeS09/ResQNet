import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { CalendarDays, Flame, Satellite, SplitSquareHorizontal } from 'lucide-react';
import { t, when } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { useGet } from '../../lib/useApi';
import { api, download } from '../../lib/api';
import { EDGE } from '../../lib/localMap';
import LocalMap from '../../components/LocalMap';
import { PlaceBar, usePlace } from '../../components/Place';
import { SourceNote, Waiting, type OpenReply } from '../../components/OpenSource';
import { btn, field, Head, primary } from '../../components/ui';
import { TOWNS } from '../../shared/places';
import {
  DAILY,
  VIEWS,
  type DailyKey,
  type Scene,
  type SceneChange,
  type SceneView,
  type ViewKey,
} from '../../shared/satellite';

const back = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
const shift = (day: string, n: number) => new Date(Date.parse(day) + n * 864e5).toISOString().slice(0, 10);
const BIG = TOWNS.filter(x =>
    [
      'Chennai',
      'Madurai',
      'Coimbatore',
      'Tiruchirappalli',
      'Salem',
      'Cuddalore',
      'Nagapattinam',
      'Thoothukudi',
      'Vellore',
      'Nagercoil',
      'Ramanathapuram',
    ].includes(x[0]),
  ),
  name = (n: string) => {
    const e = document.createElement('span');
    e.textContent = t(n);
    return e;
  };
interface Fire {
  lat: number;
  lng: number;
  at: string;
  satellite: string;
  confidence: string;
  frpMw: number;
  night: boolean;
}
const tile = (k: DailyKey, day: string, opacity: number, pane?: string) =>
  L.tileLayer(`${window.location.origin}/api/open/satellite/tile/${k}/${day}/{z}/{x}/{y}`, {
    maxNativeZoom: DAILY[k].zoom,
    maxZoom: 18,
    opacity,
    bounds: [
      [6, 72],
      [16, 90],
    ],
    attribution: 'NASA EOSDIS GIBS',
    ...(pane ? { pane } : {}),
  });

function DailySatellite() {
  const pics = (Object.keys(DAILY) as DailyKey[]).filter(k => DAILY[k].group === 'picture'),
    over = (Object.keys(DAILY) as DailyKey[]).filter(k => DAILY[k].group === 'overlay');
  const [pic, setPic] = useState<DailyKey>('truecolour'),
    [day, setDay] = useState(back(DAILY.truecolour.lagDays)),
    [on, setOn] = useState<DailyKey | ''>(''),
    [op, setOp] = useState(75),
    [cmp, setCmp] = useState(false),
    [before, setBefore] = useState('2023-12-08'),
    [cut, setCut] = useState(50),
    [fires, setFires] = useState(false);
  const map = useRef<L.Map | null>(null);
  const { config } = useAuth(),
    off = config?.features.openData === false;
  const f = useGet<OpenReply<Fire[]>>(fires ? '/open/fires' : null);
  const max = back(DAILY[pic].lagDays),
    d = day > max ? max : day < DAILY[pic].from ? DAILY[pic].from : day,
    od = on ? (d > back(DAILY[on].lagDays) ? back(DAILY[on].lagDays) : d) : d;
  const clip = () => {
    const m = map.current,
      p = m?.getPane('later');
    if (!m || !p) return;
    const a = m.containerPointToLayerPoint([0, 0]),
      s = m.getSize(),
      x = a.x + (s.x * cut) / 100;
    p.style.clipPath = cmp
      ? `polygon(${x}px ${a.y}px, ${a.x + s.x}px ${a.y}px, ${a.x + s.x}px ${a.y + s.y}px, ${x}px ${a.y + s.y}px)`
      : '';
  };
  const now = useRef(clip);
  now.current = clip;
  useEffect(clip, [cut, cmp]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="space-y-4" data-testid="daily-satellite">
      <p className="max-w-prose text-sm">
        {t(
          'One wide picture for each day. The satellite passes around 1:30 in the afternoon. White is cloud, which hides the ground.',
        )}
      </p>
      <div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <label>
          {t('Picture')}
          <select
            className={field}
            value={pic}
            onChange={e => {
              const k = e.target.value as DailyKey;
              setPic(k);
            }}
          >
            {pics.map(k => (
              <option key={k} value={k}>
                {t(DAILY[k].name)}
              </option>
            ))}
          </select>
        </label>
        <div>
          <label>
            {t('Date')}
            <input
              type="date"
              className={field}
              min={DAILY[pic].from}
              max={max}
              value={d}
              onChange={e => e.target.value && setDay(e.target.value)}
            />
          </label>
          <span className="mt-1 flex gap-1">
            <button className={btn} onClick={() => setDay(shift(d, -1))}>
              {t('Day before')}
            </button>
            <button className={btn} disabled={d >= max} onClick={() => setDay(shift(d, 1))}>
              {t('Next day')}
            </button>
          </span>
        </div>
      </div>
      {config && off && (
        <Waiting
          s={{
            loading: false,
            error: t('Open weather sources are switched off on this server.'),
            value: null,
          }}
          what={t('Satellite pictures')}
        />
      )}
      <LocalMap
        label={t('Daily satellite map of Tamil Nadu')}
        photo={false}
        center={[11.2, 78.9]}
        zoom={7}
        className="h-[36rem]"
        deps={[pic, d, on, od, cmp, before, f.value, off]}
        draw={(g, m) => {
          map.current = m;
          if (!m.getPane('later')) {
            m.createPane('early').style.zIndex = '346';
            m.createPane('later').style.zIndex = '347';
            m.on('move zoomend resize viewreset', () => now.current());
            m.createPane('extra').style.zIndex = '348';
          }
          if (cmp && !off) tile(pic, before, 1, 'early').addTo(g);
          BIG.forEach(([n, la, ln]) =>
            L.marker([la, ln], {
              interactive: false,
              keyboard: false,
              icon: L.divIcon({ className: 'sat-town', html: '', iconSize: [6, 6] }),
            })
              .bindTooltip(name(n), { permanent: true, direction: 'right', className: 'sat-name' })
              .addTo(g),
          );
          if (!off) tile(pic, d, 1, 'later').addTo(g);
          if (on && !off)
            tile(on, od, op / 100, 'extra')
              .addTo(g)
              .getContainer()
              ?.classList.add('sat-extra');
          now.current();
          if (fires)
            f.value?.data.forEach(x => {
              const e = document.createElement('span');
              e.textContent = `${when(x.at)}, ${x.satellite}, ${x.frpMw} MW`;
              L.circleMarker([x.lat, x.lng], {
                radius: 5,
                color: EDGE,
                weight: 1.2,
                fillColor: '#ff7a1a',
                fillOpacity: 0.95,
              })
                .bindTooltip(e)
                .addTo(g);
            });
        }}
      />
      <div className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <label>
          {t('Data on top')}
          <select className={field} value={on} onChange={e => setOn(e.target.value as DailyKey | '')}>
            <option value="">{t('Nothing')}</option>
            {over.map(k => (
              <option key={k} value={k}>
                {t(DAILY[k].name)}
              </option>
            ))}
          </select>
        </label>
        {on && (
          <label>
            {t('Strength of the top layer: {0}%', [op])}
            <input
              type="range"
              min="10"
              max="100"
              step="5"
              value={op}
              onChange={e => setOp(+e.target.value)}
              className="mt-3 w-full"
            />
          </label>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex min-h-9 items-center gap-2">
          <input type="checkbox" checked={cmp} onChange={e => setCmp(e.target.checked)} />
          {t('Compare with an earlier day')}
        </label>
        {cmp && (
          <>
            <label className="flex items-center gap-2">
              {t('Earlier day')}
              <input
                type="date"
                min={DAILY[pic].from}
                max={max}
                value={before}
                onChange={e => e.target.value && setBefore(e.target.value)}
              />
            </label>
            <label className="flex grow items-center gap-2">
              {t('Divide')}
              <input
                type="range"
                min="0"
                max="100"
                value={cut}
                onChange={e => setCut(+e.target.value)}
                className="grow"
                aria-label={t('Move the line between the two days')}
              />
            </label>
          </>
        )}
        <label className="flex min-h-9 items-center gap-2">
          <input type="checkbox" checked={fires} onChange={e => setFires(e.target.checked)} />
          <Flame size={14} aria-hidden />
          {t('Heat seen from space, last 7 days')}
        </label>
      </div>
      <Strength map={map} value={op / 100} deps={[on, od]} />
      {!off && (
        <div className="grid gap-x-6 gap-y-1 text-xs text-text-muted sm:grid-cols-2">
          <div>
            {t('Shown: {0}, {1}. Satellite {2}, instrument {3}, pixels of {4} m.', [
              t(DAILY[pic].name),
              d,
              DAILY[pic].satellite,
              DAILY[pic].instrument,
              DAILY[pic].metres,
            ])}
          </div>
          {on && (
            <div>
              {t('On top: {0}, {1}. Satellite {2}, pixels of {3} m.', [
                t(DAILY[on].name),
                od,
                DAILY[on].satellite,
                DAILY[on].metres,
              ])}{' '}
              {t('Empty squares mean nothing was seen or measured there.')}
            </div>
          )}
        </div>
      )}
      {fires &&
        (f.value ? (
          <div className="text-sm">
            <p>
              {t('{0} heat detections in and around Tamil Nadu in 7 days. Newest: {1}.', [
                f.value.data.length,
                f.value.data[0] ? when(f.value.data[0].at) : '–',
              ])}
            </p>
            <SourceNote r={f.value} />
          </div>
        ) : (
          <Waiting s={f} what={t('Heat detections')} />
        ))}
      <p className="text-xs text-text-muted">
        {t('Imagery from NASA EOSDIS GIBS / Worldview. It is far too coarse to show a street or a building.')}
      </p>
    </div>
  );
}
/** Changes the strength of the top layer without loading its pictures again. */
function Strength({
  map,
  value,
  deps,
}: {
  map: React.RefObject<L.Map | null>;
  value: number;
  deps: unknown[];
}) {
  useEffect(() => {
    const p = map.current?.getPane('extra');
    p?.querySelectorAll<HTMLElement>('.leaflet-layer').forEach(e => {
      e.style.opacity = String(value);
    });
  }, [value, ...deps]);
  return null;
} // eslint-disable-line react-hooks/exhaustive-deps

/** Two pictures of the same ground with a line to drag between them. */
function Slider({ a, b, la, lb }: { a: string; b: string; la: string; lb: string }) {
  const [x, setX] = useState(50);
  return (
    <div>
      <div className="relative mx-auto max-w-3xl overflow-hidden border border-op-border">
        <img src={a} alt={la} className="block w-full" />
        <img
          src={b}
          alt={lb}
          className="absolute inset-0 h-full w-full"
          style={{ clipPath: `inset(0 0 0 ${x}%)` }}
        />
        <span
          aria-hidden
          className="absolute inset-y-0 w-0.5 bg-white shadow-[0_0_0_1px_#000]"
          style={{ left: `${x}%` }}
        />
        <b className="absolute left-2 top-2 bg-black/75 px-2 py-0.5 text-xs text-white">{la}</b>
        <b className="absolute right-2 top-2 bg-black/75 px-2 py-0.5 text-xs text-white">{lb}</b>
      </div>
      <input
        type="range"
        min="0"
        max="100"
        value={x}
        onChange={e => setX(+e.target.value)}
        aria-label={t('Move the line between the two pictures')}
        className="mx-auto mt-2 block w-full max-w-3xl"
        data-testid="before-after"
      />
    </div>
  );
}
type Img<T> = { data: T; source: OpenReply<unknown>['source'] };
function DetailSatellite() {
  const [place] = usePlace(),
    [from, setFrom] = useState(back(75)),
    [to, setTo] = useState(back(0)),
    [cloud, setCloud] = useState(60),
    [view, setView] = useState<ViewKey>('truecolour'),
    [km, setKm] = useState(20),
    [a, setA] = useState(''),
    [b, setB] = useState('');
  const [one, setOne] = useState<Img<SceneView> | null>(null),
    [two, setTwo] = useState<Img<SceneView> | null>(null),
    [ch, setCh] = useState<Img<SceneChange> | null>(null),
    [busy, setBusy] = useState(false),
    [err, setErr] = useState('');
  const s = useGet<OpenReply<Scene[]>>(
      from <= to && from >= '2015-07-01'
        ? `/open/satellite/scenes?lat=${place.lat}&lng=${place.lng}&from=${from}&to=${to}&cloud=${cloud}`
        : null,
    ),
    list = s.value?.data ?? [];
  const best = [...list].sort((x, y) => x.cloudPct - y.cloudPct || (x.at < y.at ? 1 : -1))[0];
  useEffect(() => {
    setOne(null);
    setTwo(null);
    setCh(null);
    setErr('');
    setA('');
    setB(best?.id ?? '');
  }, [s.value]); // eslint-disable-line react-hooks/exhaustive-deps
  const url = (id: string) =>
      `/open/satellite/view?scene=${id}&view=${view}&lat=${place.lat}&lng=${place.lng}&km=${km}`,
    label = (x: Scene) =>
      `${x.at.slice(0, 10)}, ${x.satellite}, ${t('cloud {0}%', [Math.round(x.cloudPct)])}`;
  async function go(change: boolean) {
    setBusy(true);
    setErr('');
    setOne(null);
    setTwo(null);
    setCh(null);
    try {
      if (change) {
        // One after another, and each kept when it comes: a failed comparison must not take the two pictures with it.
        setOne(await api<Img<SceneView>>(url(b), { auth: false }));
        setTwo(await api<Img<SceneView>>(url(a), { auth: false }));
        setCh(
          await api<Img<SceneChange>>(
            `/open/satellite/change?before=${a}&after=${b}&lat=${place.lat}&lng=${place.lng}&km=${km}`,
            { auth: false },
          ),
        );
      } else setOne(await api<Img<SceneView>>(url(b), { auth: false }));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const pair =
    a && b && a !== b && (list.find(x => x.id === a)?.at ?? '') < (list.find(x => x.id === b)?.at ?? '');
  return (
    <div className="space-y-4" data-testid="detail-satellite">
      <p className="max-w-prose text-sm">
        {t(
          'Sentinel-2 pictures with pixels of 10 to 20 m, from July 2015 to now. Pick a place and dates; the server works out the picture and water or plant maps from the original light bands.',
        )}
      </p>
      <PlaceBar />
      <div className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-5">
        <label>
          {t('From')}
          <input
            type="date"
            className={field}
            min="2015-07-01"
            max={to}
            value={from}
            onChange={e => e.target.value && setFrom(e.target.value)}
          />
        </label>
        <label>
          {t('To')}
          <input
            type="date"
            className={field}
            min={from}
            max={back(0)}
            value={to}
            onChange={e => e.target.value && setTo(e.target.value)}
          />
        </label>
        <label>
          {t('Most cloud allowed')}
          <select className={field} value={cloud} onChange={e => setCloud(+e.target.value)}>
            {[10, 30, 60, 100].map(c => (
              <option key={c} value={c}>
                {c}%
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('What to show')}
          <select className={field} value={view} onChange={e => setView(e.target.value as ViewKey)}>
            {(Object.keys(VIEWS) as ViewKey[]).map(v => (
              <option key={v} value={v}>
                {t(VIEWS[v].name)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t('Width of the area')}
          <select className={field} value={km} onChange={e => setKm(+e.target.value)}>
            {[8, 20, 40].map(k => (
              <option key={k} value={k}>
                {k} km
              </option>
            ))}
          </select>
        </label>
      </div>
      {!s.value ? (
        <Waiting s={s} what={t('Satellite pictures')} />
      ) : !list.length ? (
        <p className="text-sm">
          {t('No picture under this cloud limit in these dates. Allow more cloud or choose more days.')}
        </p>
      ) : (
        <div className="flex flex-wrap items-end gap-3 text-sm">
          <label className="min-w-56 grow">
            {t('Picture')}
            <select className={field} value={b} data-testid="scene" onChange={e => setB(e.target.value)}>
              {list.map(x => (
                <option key={x.id} value={x.id}>
                  {label(x)}
                </option>
              ))}
            </select>
          </label>
          <button className={primary} disabled={busy || !b} onClick={() => void go(false)}>
            {t('Show this picture')}
          </button>
          <label className="min-w-56 grow">
            {t('Compare with an earlier picture')}
            <select
              className={field}
              value={a}
              data-testid="scene-before"
              onChange={e => setA(e.target.value)}
            >
              <option value="">{t('Choose')}</option>
              {list
                .filter(x => x.id !== b && x.at < (list.find(q => q.id === b)?.at ?? ''))
                .map(x => (
                  <option key={x.id} value={x.id}>
                    {label(x)}
                  </option>
                ))}
            </select>
          </label>
          <button className={btn} disabled={busy || !pair} onClick={() => void go(true)}>
            <SplitSquareHorizontal size={14} aria-hidden className="inline" />{' '}
            {t('Compare and find new water')}
          </button>
        </div>
      )}
      {busy && (
        <div role="status">
          <p className="text-sm">
            {t('Reading the light bands and drawing the picture. This takes about ten seconds.')}
          </p>
          <div aria-hidden className="skeleton mt-2 h-64" />
        </div>
      )}
      {err && (
        <p role="alert" className="border border-warning/50 bg-warning/10 p-3 text-sm">
          {err}
        </p>
      )}
      {one && !busy && (
        <div className="space-y-3">
          {two ? (
            <Slider
              a={two.data.image}
              b={one.data.image}
              la={two.data.scene.at.slice(0, 10)}
              lb={one.data.scene.at.slice(0, 10)}
            />
          ) : (
            <LocalMap
              label={t('Satellite picture on the map')}
              photo={false}
              center={[place.lat, place.lng]}
              zoom={km > 20 ? 11 : 12}
              className="h-[36rem]"
              deps={[one]}
              draw={g => {
                L.imageOverlay(one.data.image, one.data.bounds, { alt: one.data.scene.id }).addTo(g);
              }}
            />
          )}
          <p className="text-sm" data-testid="scene-note">
            <b>{t(VIEWS[view].name)}</b>, {when(one.data.scene.at)}. {t(VIEWS[view].says)}{' '}
            {t('{0}% of this area could be seen; the rest is cloud or shadow, drawn grey.', [
              Math.round(one.data.clearPct),
            ])}
            {one.data.stats.waterKm2 !== null &&
              ` ${t('Open water found: {0} km² of {1} km².', [one.data.stats.waterKm2, Math.round(one.data.stats.areaKm2)])}`}
          </p>
          {ch && (
            <div className="grid items-start gap-4 lg:grid-cols-2">
              <img
                src={ch.data.image}
                alt={t('Map of water that appeared and went between the two dates')}
                className="w-full border border-op-border"
              />
              <div className="space-y-2 text-sm" data-testid="change">
                <h3 className="font-semibold">
                  {t('Water, {0} to {1}', [ch.data.before.at.slice(0, 10), ch.data.after.at.slice(0, 10)])}
                </h3>
                {weak(ch.data.comparedPct) && (
                  <p role="note" className="border-l-4 border-warning bg-warning/10 p-3 font-semibold">
                    {t(
                      'Too cloudy to say how the water changed. Only {0}% of the area was clear on both dates. Choose two clearer pictures.',
                      [ch.data.comparedPct],
                    )}
                  </p>
                )}
                <p>
                  {t(
                    'Compared: {0} km², {1}% of this square. The rest was cloud or shadow on one of the dates.',
                    [ch.data.comparedKm2, ch.data.comparedPct],
                  )}
                </p>
                {weak(ch.data.comparedPct) ? (
                  <details>
                    <summary className="cursor-pointer">{t('Figures for that part only')}</summary>
                    <WaterFigures c={ch.data} />
                  </details>
                ) : (
                  <WaterFigures c={ch.data} />
                )}
                <p className="text-text-muted">
                  {t(
                    'New water can be a filled lake, a wet field or a flood. This map does not say which, and water between buildings is missed.',
                  )}
                </p>
              </div>
            </div>
          )}
          <p className="text-xs text-text-muted">
            {one.source.attribution} ({one.source.licence}), {one.data.scene.id}.{' '}
            {t('Pixels of {0} m.', [Math.round(one.data.metres)])}{' '}
            <button
              className="underline"
              onClick={() =>
                download(`resqnet-${one.data.scene.id}-${view}.json`, {
                  ...one.data,
                  image: undefined,
                  change: ch ? { ...ch.data, image: undefined } : null,
                  source: one.source,
                })
              }
            >
              {t('Download the figures')}
            </button>
          </p>
        </div>
      )}
    </div>
  );
}
/** Under half of the square in common is too little to speak for it. A judgement of this project, not a standard. */
const weak = (pct: number) => pct < 50;
/** Colours as the server draws them. */
const WaterFigures = ({ c }: { c: SceneChange }) => (
  <ul className="space-y-1">
    {(
      [
        ['rgb(225 60 130)', 'New water', c.newWaterKm2],
        ['rgb(230 170 50)', 'Water gone', c.lostWaterKm2],
        ['rgb(70 130 190)', 'Water on both dates', c.sameWaterKm2],
        ['rgb(150 150 150)', 'Not seen on one of the dates', null],
      ] as const
    ).map(([colour, name, v]) => (
      <li key={name} className="flex items-center gap-2">
        <span aria-hidden className="h-3 w-3 border border-op-border" style={{ background: colour }} />
        <span className="grow">{t(name)}</span>
        {v !== null && <b className="tabular-nums">{v} km²</b>}
      </li>
    ))}
  </ul>
);
export default function SatellitePanel() {
  return (
    <div className="space-y-5">
      <section className="panel p-5">
        <Head icon={CalendarDays} title={t('Every day from space')} />
        <DailySatellite />
      </section>
      <section className="panel p-5">
        <Head icon={Satellite} title={t('Closer pictures of one place')} />
        <DetailSatellite />
      </section>
    </div>
  );
}
