import { useEffect, useMemo, useState } from 'react';
import L from 'leaflet';
import { Download, House, Play, RotateCcw, Save, Tornado, Truck } from 'lucide-react';
import { t, when } from '../../lib/i18n';
import { api, download } from '../../lib/api';
import { EDGE } from '../../lib/localMap';
import { useDark } from '../../lib/prefs';
import { useGet, useListing } from '../../lib/useApi';
import Chart from '../../components/Chart';
import LocalMap from '../../components/LocalMap';
import { Waiting } from '../../components/OpenSource';
import { RESEARCH_ONLY } from '../../shared/simulation';
import { btn, field, Head, Hypothetical, primary, Range, SaveRun, useAction } from '../../components/ui';
import {
  PER_PERSON,
  RESPONSE_ASSUMPTIONS,
  RESPONSE_START,
  runResponse,
  type ResponseInput,
  type ResponseResult,
} from '../../shared/response';
import {
  CYCLONE_ASSUMPTIONS,
  DECAY,
  GALE,
  windAt,
  type CycloneInput,
  type Fix,
  type TownWind,
} from '../../shared/weather';

const PRE: [string, Partial<ResponseInput>][] = [
  ['Starting values', {}],
  ['Severe flood', { people: 60000, needPct: 50, roadsShutPct: 60, boats: 40, delayH: 4 }],
  ['Cyclone, then flood', { people: 40000, haltFromH: 4, haltHours: 14, lostPct: 20, lostAtH: 8 }],
  ['Few boats, late start', { boats: 6, delayH: 8 }],
];
interface Kept {
  name: string;
  s: ResponseInput;
  r: ResponseResult;
}
/** Who can be moved, housed and supplied, hour by hour, under the numbers chosen here. */
export function ResponsePlanner() {
  const [s, set] = useState<ResponseInput>(RESPONSE_START),
    [kept, setKept] = useState<Kept[]>([]),
    [name, setName] = useState(''),
    dark = useDark(),
    act = useAction();
  const r = useMemo(() => runResponse(s), [s]),
    put = (k: keyof ResponseInput) => (v: number) => set({ ...s, [k]: v }),
    saved =
      useListing<{ id: string; kind: string; params: ResponseInput; createdAt: string }>(
        '/simulation/runs',
      ).value?.data.filter(x => x.kind === 'response') ?? [];
  const n = (x: number) => x.toLocaleString('en-IN'),
    hrs = r.steps.map(x => `+${x.h} h`),
    Bl = dark ? '#4f9bd9' : '#1d5f96',
    Or = dark ? '#e0702f' : '#c2571a',
    Pu = dark ? '#a77bd6' : '#8a4fb5';
  const rows: [string, (k: Kept) => string][] = [
    ['Need a relief centre', k => n(k.r.need)],
    ['Need transport', k => n(k.r.assisted)],
    [
      'All have left after',
      k => (k.r.allMovedAtH === null ? t('not within {0} h', [k.s.hours]) : t('{0} h', [k.r.allMovedAtH])),
    ],
    ['Most people without a place', k => n(k.r.peakNoPlace)],
    ['Places after losses', k => n(k.r.capacityAfter)],
    ['Water needed each day', k => `${n(k.r.waterPerDayL)} L`],
    ['Boats short for 24 hours', k => n(k.r.moreBoats)],
    ['Centres short', k => n(k.r.moreShelters)],
  ];
  const list: Kept[] = [{ name: t('Now on screen'), s, r }, ...kept];
  return (
    <div className="space-y-4" data-testid="response">
      <Hypothetical checked={t('It has not been compared with a real response.')}>
        {t(
          'You enter the numbers. This counts what follows from them. It does not predict how many people a disaster affects.',
        )}
      </Hypothetical>
      <div className="grid items-start gap-4 xl:grid-cols-[26rem_minmax(0,1fr)]">
        <section className="panel space-y-4 p-4">
          <Head icon={House} title={t('Your numbers')}>
            <button className={btn} onClick={() => set(RESPONSE_START)}>
              <RotateCcw size={13} aria-hidden className="inline" /> {t('Reset')}
            </button>
          </Head>
          <div className="flex flex-wrap gap-1.5">
            {PRE.map(([l, p]) => (
              <button key={l} className={btn} onClick={() => set({ ...RESPONSE_START, ...p })}>
                {t(l)}
              </button>
            ))}
          </div>
          <Range
            label={t('People in the affected area')}
            unit=""
            min={1000}
            max={200000}
            step={1000}
            value={s.people}
            onChange={put('people')}
          />
          <Range
            label={t('Who need a relief centre')}
            unit="%"
            min={0}
            max={100}
            step={5}
            value={s.needPct}
            onChange={put('needPct')}
          />
          <Range
            label={t('Of these, who cannot move alone')}
            unit="%"
            min={0}
            max={100}
            step={5}
            value={s.assistedPct}
            onChange={put('assistedPct')}
          />
          <details open>
            <summary className="cursor-pointer text-sm font-semibold">{t('Relief centres')}</summary>
            <div className="mt-3 space-y-4">
              <Range
                label={t('Relief centres open')}
                unit=""
                min={0}
                max={200}
                step={1}
                value={s.shelters}
                onChange={put('shelters')}
              />
              <Range
                label={t('Places in each')}
                unit=""
                min={50}
                max={2000}
                step={50}
                value={s.placesEach}
                onChange={put('placesEach')}
              />
              <Range
                label={t('Places lost during the event')}
                unit="%"
                min={0}
                max={100}
                step={5}
                value={s.lostPct}
                onChange={put('lostPct')}
              />
              <Range
                label={t('Lost after')}
                unit={t('hours')}
                min={0}
                max={48}
                step={1}
                value={s.lostAtH}
                onChange={put('lostAtH')}
              />
              <Range
                label={t('Drinking water in store')}
                unit="L"
                min={0}
                max={500000}
                step={5000}
                value={s.waterStockL}
                onChange={put('waterStockL')}
              />
            </div>
          </details>
          <details open>
            <summary className="cursor-pointer text-sm font-semibold">
              {t('Boats, vehicles and roads')}
            </summary>
            <div className="mt-3 space-y-4">
              <Range
                label={t('Boats or vehicles')}
                unit=""
                min={0}
                max={200}
                step={1}
                value={s.boats}
                onChange={put('boats')}
              />
              <Range
                label={t('People on each trip')}
                unit=""
                min={1}
                max={50}
                step={1}
                value={s.perTrip}
                onChange={put('perTrip')}
              />
              <Range
                label={t('Time for one round trip')}
                unit={t('min')}
                min={10}
                max={240}
                step={10}
                value={s.tripMin}
                onChange={put('tripMin')}
              />
              <Range
                label={t('Delay before the first trip')}
                unit={t('hours')}
                min={0}
                max={24}
                step={1}
                value={s.delayH}
                onChange={put('delayH')}
              />
              <Range
                label={t('Roads shut')}
                unit="%"
                min={0}
                max={90}
                step={5}
                value={s.roadsShutPct}
                onChange={put('roadsShutPct')}
              />
            </div>
          </details>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">{t('A second hazard')}</summary>
            <div className="mt-3 space-y-4">
              <Range
                label={t('Strong wind stops all movement from')}
                unit={t('hours')}
                min={0}
                max={48}
                step={1}
                value={s.haltFromH}
                onChange={put('haltFromH')}
              />
              <Range
                label={t('For')}
                unit={t('hours')}
                min={0}
                max={48}
                step={1}
                value={s.haltHours}
                onChange={put('haltHours')}
              />
            </div>
          </details>
          <Range
            label={t('Length of the scenario')}
            unit={t('hours')}
            min={12}
            max={72}
            step={6}
            value={s.hours}
            onChange={put('hours')}
          />
        </section>
        <div className="min-w-0 space-y-4">
          <section className="panel space-y-4 p-4" data-testid="response-result">
            <Head icon={Truck} title={t('What follows')}>
              <button
                className={btn}
                onClick={() =>
                  download('resqnet-response-exercise.json', {
                    notice: `EXERCISE. Not a forecast. ${RESEARCH_ONLY}`,
                    input: s,
                    assumptions: RESPONSE_ASSUMPTIONS,
                    result: r,
                  })
                }
              >
                <Download size={13} aria-hidden className="inline" /> {t('Export')}
              </button>
            </Head>
            <p className="text-base">
              {t(
                '{0} people need a relief centre. {1} of them need transport; the other {2} make their own way.',
                [n(r.need), n(r.assisted), n(r.own)],
              )}{' '}
              {r.assisted > 0 &&
                (r.assistedDoneAtH === null
                  ? t(
                      'Boats and vehicles carry {0} an hour, too few to carry everyone who needs transport within {1} hours.',
                      [n(r.movedPerHour), s.hours],
                    )
                  : t(
                      'Boats and vehicles carry {0} an hour, so those who need transport have been carried after {1} hours.',
                      [n(r.movedPerHour), r.assistedDoneAtH],
                    ))}{' '}
              {r.allMovedAtH === null
                ? t('Some are still on their way after {0} hours.', [s.hours])
                : t('All {0}, with and without transport, have left after {1} hours.', [
                    n(r.need),
                    r.allMovedAtH,
                  ])}{' '}
              {r.peakNoPlace > 0 ? (
                <b className="text-critical">
                  {t('Up to {0} people arrive and find no place.', [n(r.peakNoPlace)])}
                </b>
              ) : (
                t('There are enough places.')
              )}
            </p>
            <Chart
              title={t('People, hour by hour')}
              unit={t('people')}
              height={240}
              labels={hrs}
              tick={(l, i) => (i % 6 === 0 ? l : null)}
              lines={[
                { name: t('In a relief centre'), colour: Bl, values: r.steps.map(x => x.sheltered) },
                { name: t('Still waiting'), colour: Or, values: r.steps.map(x => x.waiting) },
                {
                  name: t('Moved but no place'),
                  colour: Pu,
                  dash: true,
                  values: r.steps.map(x => x.noPlace),
                },
              ]}
            />
            <dl className="grid gap-x-6 text-sm sm:grid-cols-2">
              {(
                [
                  [
                    t('Boats or vehicles short to carry those who need transport in 24 hours'),
                    n(r.moreBoats),
                  ],
                  [t('Relief centres short'), n(r.moreShelters)],
                  [t('Water each day ({0} L a person)', [PER_PERSON.waterL]), `${n(r.waterPerDayL)} L`],
                  [
                    t('Water in store lasts until'),
                    r.waterRunsOutH === null ? t('the end of the scenario') : `+${r.waterRunsOutH} h`,
                  ],
                  [t('Toilets (1 for {0} people)', [PER_PERSON.toiletPeople]), n(r.toilets)],
                  [t('Covered space ({0} m² a person)', [PER_PERSON.areaM2]), `${n(r.areaM2)} m²`],
                  [t('Food each day'), `${n(Math.round(r.kcalPerDay / 1000))} Mcal`],
                  [t('Trips each hour'), n(r.tripsPerHour)],
                ] as const
              ).map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3 border-t border-op-border py-2">
                  <dt>{k}</dt>
                  <dd className="font-mono font-semibold">{v}</dd>
                </div>
              ))}
            </dl>
            <details>
              <summary className="cursor-pointer text-sm font-semibold">{t('Assumptions')}</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                {RESPONSE_ASSUMPTIONS.map(x => (
                  <li key={x}>{t(x)}</li>
                ))}
              </ul>
            </details>
          </section>
          <section className="panel space-y-3 p-4">
            <Head icon={Save} title={t('Compare scenarios')} />
            <form
              className="flex flex-wrap items-end gap-3"
              onSubmit={e => {
                e.preventDefault();
                void act.run(async () => {
                  await api('/simulation/run', {
                    method: 'POST',
                    body: { kind: 'response', params: s, save: true },
                  });
                  setKept(
                    [...kept, { name: name.trim() || t('Scenario {0}', [kept.length + 1]), s, r }].slice(-4),
                  );
                  setName('');
                });
              }}
            >
              <label className="text-sm">
                {t('Name')}
                <input
                  maxLength={40}
                  className={field}
                  value={name}
                  onChange={e => setName(e.target.value)}
                />
              </label>
              <button className={primary} disabled={act.busy}>
                {t('Save and compare')}
              </button>
              {saved.length > 0 && (
                <label className="text-sm">
                  {t('Load a saved one')}
                  <select
                    className={field}
                    value=""
                    onChange={e => {
                      const x = saved.find(q => q.id === e.target.value);
                      if (x) set(x.params);
                    }}
                  >
                    <option value="">{t('Choose')}</option>
                    {saved.map(x => (
                      <option key={x.id} value={x.id}>
                        {when(x.createdAt)} · {n(x.params.people)}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {act.note}
            </form>
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="group"
              aria-label={t('Table, scrolls sideways or down')}
            >
              <table className="w-full text-left text-sm" data-testid="response-compare">
                <thead>
                  <tr>
                    <th className="py-1.5 pr-3">{t('Result')}</th>
                    {list.map((k, i) => (
                      <th key={i} className="pr-3">
                        {k.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(([l, f]) => (
                    <tr key={l} className="border-t border-op-border">
                      <th className="py-1.5 pr-3 font-normal">{t(l)}</th>
                      {list.map((k, i) => (
                        <td key={i} className="pr-3 font-mono">
                          {f(k)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
interface Storm {
  sid: string;
  name: string | null;
  startsOn: string;
  windKt: number | null;
  nearestKm: number;
}
const cap = (n: string | null) =>
    n && !/unnamed/i.test(n) ? n[0] + n.slice(1).toLowerCase() : t('without a name'),
  tone = (w: number) =>
    w < 40 ? '#c9d8e2' : w < GALE ? '#5f9fd8' : w < 89 ? '#2f6fc0' : w < 118 ? '#8a4fb5' : '#a82a5a';
/** A storm that happened, moved and strengthened by the user, with the wind each district town would see. */
export function CyclonePath() {
  const list = useGet<{ data: Storm[] }>('/open/history/cyclones'),
    storms = (list.value?.data ?? []).filter(x => x.windKt !== null && x.windKt >= 34),
    [s, set] = useState<CycloneInput>({ sid: '', eastKm: 0, northKm: 0, strengthPct: 100, radiusKm: 40 }),
    [r, setR] = useState<{ track: Fix[]; towns: TownWind[] } | null>(null),
    [ran, setRan] = useState<CycloneInput | null>(null),
    [was, setWas] = useState<{ s: CycloneInput; towns: TownWind[] } | null>(null),
    [i, setI] = useState(0),
    [play, setPlay] = useState(false),
    act = useAction();
  const run = (x: CycloneInput) =>
    act.run(async () => {
      const out = (
        await api<{ result: { track: Fix[]; towns: TownWind[] } }>('/simulation/run', {
          method: 'POST',
          body: { kind: 'cyclone', params: x },
        })
      ).result;
      if (r && ran) setWas({ s: ran, towns: r.towns });
      setR(out);
      setRan(x);
      const best = out.track.reduce(
        (a, f, k) =>
          Math.hypot(f.lat - 11.5, f.lng - 79.5) <
          Math.hypot(out.track[a].lat - 11.5, out.track[a].lng - 79.5)
            ? k
            : a,
        0,
      );
      setI(best);
    });
  useEffect(() => {
    if (!s.sid && storms.length) {
      const x = { ...s, sid: (storms.find(q => /MICHAUNG/i.test(q.name ?? '')) ?? storms[0]).sid };
      set(x);
      void run(x);
    }
  }, [list.value]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!play || !r) return;
    const k = setInterval(
      () =>
        setI(v => {
          if (v >= r.track.length - 1) {
            setPlay(false);
            return v;
          }
          return v + 1;
        }),
      160,
    );
    return () => clearInterval(k);
  }, [play, r]);
  const f = r?.track[i],
    put = (k: keyof CycloneInput) => (v: number) => set({ ...s, [k]: v }),
    at = (x: TownWind) => (f && ran ? Math.round(windAt(f, x, ran.radiusKm)) : 0),
    strong = r?.towns.filter(x => x.maxKmh >= GALE) ?? [];
  return (
    <div className="space-y-4" data-testid="cyclone">
      <Hypothetical
        checked={t('Compared with recorded storms, its strong-wind circle is about 16% too small.')}
      >
        {t(
          'A real storm track, moved by you. It shows what the wind could be if such a storm took another path. It is not a forecast.',
        )}
      </Hypothetical>
      {!storms.length ? (
        <Waiting s={list} what={t('Storm tracks')} />
      ) : (
        <div className="grid items-start gap-4 xl:grid-cols-[24rem_minmax(0,1fr)]">
          <section className="panel space-y-4 p-4">
            <Head icon={Tornado} title={t('The storm')} />
            <label className="block text-sm">
              {t('Start from this storm')}
              <select className={field} value={s.sid} onChange={e => set({ ...s, sid: e.target.value })}>
                {storms.map(x => (
                  <option key={x.sid} value={x.sid}>
                    {x.startsOn.slice(0, 4)} {cap(x.name)}, {Math.round(x.windKt! * 1.852)} km/h
                  </option>
                ))}
              </select>
            </label>
            <Range
              label={t('Move north or south')}
              unit="km"
              min={-400}
              max={400}
              step={10}
              value={s.northKm}
              onChange={put('northKm')}
            />
            <Range
              label={t('Move east or west')}
              unit="km"
              min={-400}
              max={400}
              step={10}
              value={s.eastKm}
              onChange={put('eastKm')}
            />
            <Range
              label={t('Strength of the recorded wind')}
              unit="%"
              min={50}
              max={200}
              step={5}
              value={s.strengthPct}
              onChange={put('strengthPct')}
            />
            <Range
              label={t('Distance from the centre to the strongest wind')}
              unit="km"
              min={10}
              max={120}
              step={5}
              value={s.radiusKm}
              onChange={put('radiusKm')}
            />
            <div className="flex flex-wrap items-center gap-2">
              <button className={`${primary} grow`} disabled={act.busy} onClick={() => void run(s)}>
                <Play size={13} aria-hidden className="inline" />{' '}
                {act.busy ? t('Running the scenario…') : t('Run what-if simulation')}
              </button>
              {ran && <SaveRun key={JSON.stringify(ran)} kind="cyclone" params={ran} />}
              <button
                className={btn}
                onClick={() => {
                  const x = { ...s, eastKm: 0, northKm: 0, strengthPct: 100, radiusKm: 40 };
                  set(x);
                  void run(x);
                }}
              >
                <RotateCcw size={13} aria-hidden className="inline" /> {t('As recorded')}
              </button>
            </div>
            {act.note}
            {ran && JSON.stringify(s) !== JSON.stringify(ran) && (
              <p role="status" className="text-sm text-warning">
                {t('The controls have changed. Run it again to see the result.')}
              </p>
            )}
          </section>
          {r && f && ran && (
            <section className="panel min-w-0 space-y-4 p-4" data-testid="cyclone-result">
              <Head icon={Tornado} title={t('Wind along the path')}>
                <button
                  className={btn}
                  onClick={() =>
                    download('resqnet-cyclone-exercise.json', {
                      notice: `EXERCISE. Not a forecast. ${RESEARCH_ONLY}`,
                      input: ran,
                      assumptions: CYCLONE_ASSUMPTIONS,
                      towns: r.towns,
                      track: r.track,
                    })
                  }
                >
                  <Download size={13} aria-hidden className="inline" /> {t('Export')}
                </button>
              </Head>
              <LocalMap
                label={t('Map of the moved storm')}
                photo={false}
                bare
                center={[11.6, 80.4]}
                zoom={7}
                className="h-[32rem]"
                deps={[r, i]}
                draw={g => {
                  L.polyline(
                    r.track.map(x => [x.lat, x.lng]),
                    { color: '#a82a5a', weight: 3, dashArray: '6 5' },
                  ).addTo(g);
                  for (const [w, c] of [
                    [GALE, '#2f6fc0'],
                    [118, '#a82a5a'],
                  ] as const)
                    if (f.windKmh > w)
                      L.circle([f.lat, f.lng], {
                        radius: ran.radiusKm * 1000 * (f.windKmh / w) ** (1 / DECAY),
                        color: c,
                        weight: 2,
                        fillColor: c,
                        fillOpacity: 0.1,
                      }).addTo(g);
                  L.circleMarker([f.lat, f.lng], {
                    radius: 8,
                    color: '#fff',
                    weight: 2,
                    fillColor: '#a82a5a',
                    fillOpacity: 1,
                  }).addTo(g);
                  r.towns.forEach(x => {
                    const w = at(x),
                      e = document.createElement('span');
                    e.textContent = `${t(x.name)}: ${w} km/h`;
                    L.circleMarker([x.lat, x.lng], {
                      radius: 6,
                      color: EDGE,
                      weight: 1.5,
                      fillColor: tone(w),
                      fillOpacity: 1,
                    })
                      .bindTooltip(e)
                      .addTo(g);
                  });
                }}
              />
              <div className="flex items-center gap-3">
                <button
                  className={btn}
                  onClick={() => {
                    if (i >= r.track.length - 1) setI(0);
                    setPlay(!play);
                  }}
                >
                  {play ? t('Pause') : t('Play')}
                </button>
                <label className="grow text-sm">
                  <span className="flex justify-between">
                    <span>{t('Hour {0} of {1}', [i + 1, r.track.length])}</span>
                    <span className="font-mono">
                      {t('wind at the centre ring {0} km/h', [Math.round(f.windKmh)])}
                    </span>
                  </span>
                  <input
                    type="range"
                    className="w-full"
                    min={0}
                    max={r.track.length - 1}
                    value={i}
                    onChange={e => setI(+e.target.value)}
                  />
                </label>
              </div>
              <p className="text-sm">
                {t('{0} of 38 district towns would see gale wind of {1} km/h or more.', [
                  strong.length,
                  GALE,
                ])}
                {was && ` ${t('In the run before: {0}.', [was.towns.filter(x => x.maxKmh >= GALE).length])}`}
              </p>
              <div
                className="max-h-80 overflow-auto"
                tabIndex={0}
                role="group"
                aria-label={t('Table, scrolls sideways or down')}
              >
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th className="py-1.5">{t('Town')}</th>
                      <th>{t('Strongest wind')}</th>
                      {was && <th>{t('Run before')}</th>}
                      <th>{t('Hours of gale')}</th>
                      <th>{t('Nearest')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.towns.slice(0, 20).map(x => (
                      <tr key={x.name} className="border-t border-op-border">
                        <td className="py-1">
                          <span
                            aria-hidden
                            className="mr-2 inline-block h-2.5 w-2.5 rounded-full"
                            style={{ background: tone(x.maxKmh) }}
                          />
                          {t(x.name)}
                        </td>
                        <td className="font-mono">{x.maxKmh} km/h</td>
                        {was && (
                          <td className="font-mono text-text-muted">
                            {was.towns.find(q => q.name === x.name)?.maxKmh}
                          </td>
                        )}
                        <td className="font-mono">{x.galeHours}</td>
                        <td className="font-mono">{x.nearestKm} km</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <details>
                <summary className="cursor-pointer text-sm font-semibold">{t('Assumptions')}</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {CYCLONE_ASSUMPTIONS.map(x => (
                    <li key={x}>{t(x)}</li>
                  ))}
                </ul>
              </details>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
interface Given {
  ref: string;
  title: string;
  priority: string;
  want: string;
  label: string;
  unit: string;
  quantity: number;
  km: number | null;
  minutes: number | null;
  checks: string[];
}
const CHECK: Record<string, string> = {
  other_area: 'belongs to another area',
  no_place: 'place not recorded',
  no_road: 'no road found on the map',
  few_crew: 'crew too small for all units',
  no_jackets: 'no life jackets listed',
  deep_water: 'cannot drive through deep water',
  crew_unknown: 'crew not recorded',
  supply_unknown: 'fuel not recorded',
  old_record: 'record older than a day',
};
/** Free stock set against open incidents, most urgent first. Nothing is reserved. */
export function Allocation() {
  const s = useGet<{
      timed: number;
      incidents: number;
      stock: number;
      data: { given: Given[]; unmet: (Pick<Given, 'ref' | 'title' | 'want'> & { why: string })[] };
    }>('/analysis/allocation'),
    v = s.value;
  return (
    <section className="panel space-y-4 p-5" data-testid="allocation">
      <Head icon={Truck} title={t('Which stock could go where')} />
      <p className="max-w-prose text-sm">
        {t(
          'The most urgent incidents are served first. Among equally urgent ones, as many needs as possible are covered with the least total driving time. Stock that is in use, broken, without crew or with less than 15% fuel is left out, and no more units are offered than there is crew for. Critical incidents get two units, because the number of people is not recorded. Staff decide: nothing is reserved, moved or sent.',
        )}
      </p>
      {!v ? (
        <Waiting s={s} what={t('Stock and incidents')} />
      ) : (
        <>
          <p className="text-sm">
            {t('{0} open incidents, {1} kinds of free stock, {2} matches, {3} needs without stock.', [
              v.incidents,
              v.stock,
              v.data.given.length,
              v.data.unmet.length,
            ])}{' '}
            {v.timed
              ? t(
                  'Driving times are for open, dry roads on the street map. Traffic, flooded and closed roads are not in them.',
                )
              : t('The street engine gave no driving times now, so straight lines are compared.')}
          </p>
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="group"
            aria-label={t('Table, scrolls sideways or down')}
          >
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="py-1.5 pr-3">{t('Incident')}</th>
                  <th className="pr-3">{t('Priority')}</th>
                  <th className="pr-3">{t('Stock')}</th>
                  <th className="pr-3">{t('Quantity')}</th>
                  <th className="pr-3">{t('Way there')}</th>
                  <th>{t('Check first')}</th>
                </tr>
              </thead>
              <tbody>
                {v.data.given.map((g, i) => (
                  <tr key={i} className="border-t border-op-border">
                    <td className="py-1.5 pr-3">
                      {g.ref} {g.title}
                    </td>
                    <td className="pr-3">{t(g.priority)}</td>
                    <td className="pr-3">{g.label}</td>
                    <td className="pr-3 font-mono">
                      {g.quantity} {g.unit}
                    </td>
                    <td className="pr-3 font-mono">
                      {g.km === null
                        ? '–'
                        : g.minutes === null
                          ? t('{0} km, straight line', [g.km])
                          : t('{0} min by road, {1} km', [g.minutes, g.km])}
                    </td>
                    <td className="text-xs">{g.checks.map(c => t(CHECK[c])).join(', ') || '–'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {v.data.unmet.length > 0 && (
            <div>
              <h3 className="font-semibold">{t('Needs without free stock')}</h3>
              <ul className="mt-1 list-disc pl-5 text-sm">
                {v.data.unmet.map((u, i) => (
                  <li key={i}>
                    {u.ref} {u.title}: {t(u.want)}
                    {u.why === 'unfit' &&
                      ` (${t('there is some, but in use, broken, or without crew or fuel')})`}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
