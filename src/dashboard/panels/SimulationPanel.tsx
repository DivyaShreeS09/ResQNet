import React, { useEffect, useState } from 'react';
import L from 'leaflet';
import { Cpu, Database, Download, Play, RotateCcw, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { nice, t, when } from '../../lib/i18n';
import { api, download } from '../../lib/api';
import { mark } from '../../lib/localMap';
import { useListing } from '../../lib/useApi';
import LocalMap from '../../components/LocalMap';
import { DataGate } from '../../components/Provenance';
import {
  RESEARCH_ONLY,
  STUDIO_ASSUMPTIONS,
  STUDIO_START,
  type Match,
  type SensorSeries,
  type StormMatch,
  type StudioInput,
  type StudioResult,
} from '../../shared/simulation';
import { btn, field, Head, Hypothetical, primary, Range, SaveRun, useAction } from '../../components/ui';

export type StudioRun = StudioResult & { sensors: SensorSeries[] };
const Title = ({ children }: { children: React.ReactNode }) => (
  <header>
    <p className="micro text-gold">{t('Simulation and decision knowledge base studio')}</p>
    <h2 className="text-lg font-semibold">{t('Disaster simulation and scenario matching engine')}</h2>
    <p className="text-sm text-text-muted">{children}</p>
  </header>
);
export const mins = (m: number) => (m < 60 ? t('{0} min', [m]) : t('{0} h', [Math.round(m / 6) / 10]));

export default function SimulationPanel() {
  const [s, set] = useState<StudioInput>(STUDIO_START),
    [ran, setRan] = useState<StudioInput>(STUDIO_START),
    [r, setR] = useState<StudioRun | null>(null),
    [step, setStep] = useState(0),
    [before, setBefore] = useState<StudioRun | null>(null);
  const act = useAction();
  const put = (k: keyof StudioInput) => (v: number) => set({ ...s, [k]: v });
  const run = (x: StudioInput) =>
    act.run(async () => {
      const out = (
        await api<{ result: StudioRun }>('/simulation/run', {
          method: 'POST',
          body: { kind: 'studio', params: x },
        })
      ).result;
      setBefore(r);
      setR(out);
      setRan(x);
      setStep(out.steps.length - 1);
    });
  useEffect(() => void run(STUDIO_START), []); // eslint-disable-line react-hooks/exhaustive-deps
  const at = r?.steps[step],
    half = (r?.tileDeg ?? 0) / 2;
  const change = (now: number, was?: number) =>
    was === undefined ? null : now === was ? t('same as the last run') : t('{0} in the last run', [was]);
  return (
    <div className="space-y-4" data-testid="studio">
      <Title>
        {t('Run what-if scenarios on real terrain, match them to past disasters and read what was learned.')}
      </Title>
      <Hypothetical
        checked={t(
          'Compared with radar pictures of the 2015 flood, it marks far more ground than was under water.',
        )}
      />
      <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[26rem_minmax(0,1fr)]">
        <section className="panel space-y-5 p-4">
          <Head icon={SlidersHorizontal} title={t('Scenario input controls')}>
            <button
              className={btn}
              onClick={() => {
                set(STUDIO_START);
                void run(STUDIO_START);
              }}
            >
              <RotateCcw size={13} aria-hidden className="inline" /> {t('Reset')}
            </button>
          </Head>
          <Range
            label={t('Rainfall rate')}
            unit={t('mm/h')}
            min={20}
            max={200}
            step={5}
            value={s.rainMmHr}
            onChange={put('rainMmHr')}
          />
          <Range
            label={t('Chembarambakkam release')}
            unit={t('m³/s')}
            min={100}
            max={3500}
            step={50}
            value={s.releaseM3s}
            onChange={put('releaseM3s')}
          />
          <Range
            label={t('Drains and canals blocked')}
            unit="%"
            min={0}
            max={100}
            step={5}
            value={s.blockagePct}
            onChange={put('blockagePct')}
          />
          <Range
            label={t('Length of the scenario')}
            unit={t('hours')}
            min={1}
            max={12}
            step={1}
            value={s.hours}
            onChange={put('hours')}
          />
          <label className="flex items-center justify-between gap-3 border-t border-op-border pt-3 text-sm">
            {t('High tide holds drains back')}
            <input
              type="checkbox"
              checked={s.highTide}
              onChange={e => set({ ...s, highTide: e.target.checked })}
            />
          </label>
          <label className="block text-sm">
            {t('Adyar bridges')}
            <select
              className={field}
              value={s.bridges}
              onChange={e => set({ ...s, bridges: e.target.value as StudioInput['bridges'] })}
            >
              <option value="open">{t('Open')}</option>
              <option value="restricted">{t('Restricted')}</option>
              <option value="closed">{t('Closed')}</option>
            </select>
          </label>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              {t('Your assumptions about drains and the river')}
            </summary>
            <div className="mt-3 space-y-4">
              <Range
                label={t('What clear drains can carry')}
                unit={t('mm/h')}
                min={0}
                max={100}
                step={5}
                value={s.drainMmHr}
                onChange={put('drainMmHr')}
              />
              <Range
                label={t('What the Adyar can carry')}
                unit={t('m³/s')}
                min={100}
                max={3000}
                step={50}
                value={s.channelM3s}
                onChange={put('channelM3s')}
              />
            </div>
          </details>
          <button className={`${primary} w-full`} disabled={act.busy} onClick={() => void run(s)}>
            <Play size={13} aria-hidden className="inline" />{' '}
            {act.busy ? t('Running the scenario…') : t('Run what-if simulation')}
          </button>
          {act.note}
          {r && JSON.stringify(s) !== JSON.stringify(ran) && (
            <p role="status" className="text-sm text-warning">
              {t('The controls have changed. Run it again to see the result.')}
            </p>
          )}
        </section>
        <div className="space-y-4">
          {!r ? (
            <p role="status" className="text-sm">
              {act.busy ? t('Running the scenario…') : ''}
            </p>
          ) : (
            <section className="panel space-y-4 p-4" data-testid="studio-result">
              <Head icon={Cpu} title={t('Scenario output')}>
                <span className="micro border border-warning/60 px-2 py-1 text-warning">
                  {t('After {0} hours, exercise', [ran.hours])}
                </span>
                <button
                  className={btn}
                  onClick={() =>
                    download('resqnet-simulation-exercise.json', {
                      notice: `EXERCISE. Hypothetical scenario, not a forecast. ${RESEARCH_ONLY}`,
                      scenario: ran,
                      assumptions: STUDIO_ASSUMPTIONS,
                      result: r,
                    })
                  }
                >
                  <Download size={13} aria-hidden className="inline" /> {t('Export')}
                </button>
                {ran && <SaveRun key={JSON.stringify(ran)} kind="studio" params={ran} />}
              </Head>
              <div>
                <div
                  role="group"
                  aria-label={t('Scenario timeline')}
                  className="timeline mb-3 flex overflow-x-auto"
                >
                  {r.steps.map((x, i) => (
                    <button
                      key={x.min}
                      aria-pressed={i === step}
                      onClick={() => setStep(i)}
                      className={`timeline-stop ${i <= step ? 'done' : ''} ${i === step ? 'now' : ''}`}
                    >
                      <span aria-hidden className="timeline-dot" />+{mins(x.min)}
                      <span className="block text-[11px] text-text-muted">{x.km2} km²</span>
                    </button>
                  ))}
                </div>
                <LocalMap
                  label={t('Map of modelled water')}
                  center={[13.02, 80.21]}
                  zoom={11}
                  chennai
                  className="h-[30rem]"
                  deps={[r, step]}
                  draw={g => {
                    const tip = (x: string) => {
                      const e = document.createElement('span');
                      e.textContent = x;
                      return e;
                    };
                    at?.tiles.forEach(x =>
                      L.rectangle(
                        [
                          [x.lat - half, x.lng - half],
                          [x.lat + half, x.lng + half],
                        ],
                        { stroke: false, fillColor: mark(), fillOpacity: 0.1 + 0.65 * x.share },
                      )
                        .bindTooltip(
                          tip(
                            t('Exercise: modelled water on {0}% of this square', [Math.round(100 * x.share)]),
                          ),
                        )
                        .addTo(g),
                    );
                    r.standby.forEach((x, i) =>
                      L.circleMarker([x.lat, x.lng], {
                        radius: 9,
                        color: '#0b0f14',
                        weight: 2,
                        fillColor: '#d9a24a',
                        fillOpacity: 1,
                      })
                        .bindTooltip(tip(t('Standby point {0}', [i + 1])))
                        .addTo(g),
                    );
                    r.bridges.forEach(b =>
                      L.circleMarker([b.lat, b.lng], {
                        radius: 6,
                        color: '#0b0f14',
                        weight: 2,
                        fillColor: '#ea7676',
                        fillOpacity: 1,
                      })
                        .bindTooltip(tip(b.name))
                        .addTo(g),
                    );
                  }}
                />
              </div>
              <dl className="grid divide-op-border max-sm:divide-y sm:grid-cols-3 sm:divide-x">
                {(
                  [
                    [t('Squares with modelled water'), r.squares, '', before?.squares],
                    [t('Modelled water'), r.km2, 'km²', before?.km2],
                    [t('Rain left over'), r.excessMm, 'mm', before?.excessMm],
                  ] as [string, number, string, number | undefined][]
                ).map(([k, v, u, was]) => (
                  <div key={k} className="py-2 sm:px-4 sm:first:pl-0">
                    <dt className="text-xs text-text-muted">{k}</dt>
                    <dd className="font-mono text-2xl font-semibold tabular-nums">
                      {v} <span className="text-sm">{u}</span>
                    </dd>
                    {was !== undefined && <dd className="text-xs text-text-muted">{change(v, was)}</dd>}
                  </div>
                ))}
              </dl>
              <p className="border-l-2 border-gold pl-3 text-sm">
                <b className="micro block">{t('How this was worked out')}</b>
                {t(
                  '{0} mm/h falls for {1} hours. Drains that are {2}% blocked leave {3} mm on the ground, which runs to the lowest places. That covers {4} of {5} km² of land. The number of people is not estimated, because no population data is held.',
                  [ran.rainMmHr, ran.hours, ran.blockagePct, r.excessMm, r.km2, r.landKm2],
                )}
              </p>
              <div className="grid gap-4 lg:grid-cols-2">
                <section>
                  <h3 className="micro mb-2 font-bold">{t('Roads with modelled water')}</h3>
                  {r.roads.length + r.bridges.length === 0 ? (
                    <p className="text-sm">{t('None')}</p>
                  ) : (
                    <ul className="space-y-1.5 text-sm">
                      {r.bridges.length > 0 && (
                        <li className="border border-op-border bg-bg p-2">
                          <details>
                            <summary className="cursor-pointer">
                              <TriangleAlert size={14} aria-hidden className="mr-1 inline text-critical" />
                              {ran.bridges === 'closed'
                                ? t('Adyar bridges closed by you ({0})', [r.bridges.length])
                                : t('Adyar bridges restricted by you ({0})', [r.bridges.length])}
                            </summary>
                            <p className="mt-1 text-text-muted">{r.bridges.map(b => b.name).join('; ')}</p>
                          </details>
                        </li>
                      )}
                      {r.roads.map(x => (
                        <li key={x.name} className="flex gap-2 border border-op-border bg-bg p-2">
                          <TriangleAlert size={14} aria-hidden className="mt-0.5 shrink-0 text-warning" />
                          <span className="grow">{x.name}</span>
                          <span className="font-mono text-xs">{x.km} km</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section>
                  <h3 className="micro mb-2 font-bold">{t('Where to stand by first')}</h3>
                  <ol className="space-y-1.5 text-sm">
                    {r.standby.map((x, i) => (
                      <li key={i} className="border border-op-border bg-bg p-2">
                        <b>{t('Standby point {0}', [i + 1])}</b>{' '}
                        <span className="font-mono text-xs">
                          {x.lat.toFixed(3)}, {x.lng.toFixed(3)} · {x.km2} km²
                        </span>
                        <br />
                        {x.station &&
                          t('Nearest fire station outside the modelled water: {0}, {1} km.', [
                            x.station.name ?? t('unnamed'),
                            x.station.km,
                          ])}{' '}
                        {x.hospital &&
                          t('Nearest mapped hospital outside the modelled water: {0}, {1} km.', [
                            x.hospital.name ?? t('unnamed'),
                            x.hospital.km,
                          ])}
                      </li>
                    ))}
                  </ol>
                  <h3 className="micro mb-1 mt-4 font-bold">{t('Mapped places in modelled water')}</h3>
                  <p className="text-sm">
                    {Object.entries(r.placeTotals).length
                      ? Object.entries(r.placeTotals)
                          .map(([k, n]) => `${nice(k)}: ${n}`)
                          .join(' · ')
                      : t('None')}
                  </p>
                </section>
              </div>
              <details>
                <summary className="cursor-pointer text-sm font-semibold">{t('Assumptions')}</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
                  {STUDIO_ASSUMPTIONS.map(x => (
                    <li key={x}>{t(x)}</li>
                  ))}
                </ul>
              </details>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

const HAZARD = ['urban_flood', 'river_flood', 'heavy_rain', 'cyclone', 'tsunami'] as const;
const PART = {
  hazards: 'Same hazards',
  season: 'Same season',
  area: 'Same area',
  wind: 'Similar wind',
  nearness: 'Near Chennai',
} as const;
const Parts = ({ parts }: { parts: Record<string, number | null> }) => (
  <dl className="space-y-1 text-xs">
    {Object.entries(parts).map(([k, v]) => (
      <div key={k} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-2">
        <dt>{t(PART[k as keyof typeof PART])}</dt>
        <dd aria-hidden className="h-2 bg-surface-2">
          {v !== null && (
            <span className="block h-full bg-brand" style={{ width: `${Math.round(100 * v)}%` }} />
          )}
        </dd>
        <dd className="text-right font-mono">{v === null ? t('n/a') : Math.round(100 * v)}</dd>
      </div>
    ))}
  </dl>
);
interface Run {
  id: string;
  kind: string;
  params: Record<string, unknown>;
  createdAt: string;
}
/** Matching against what really happened, and the scenarios kept so far. */
export function KnowledgeBase() {
  const [q, setQ] = useState({
    hazards: ['urban_flood', 'heavy_rain'] as string[],
    month: 12,
    wind: '',
    area: 'Chennai',
  });
  const [m, setM] = useState<{
    held: { events: number; storms: number };
    events: Match[];
    storms: StormMatch[];
  } | null>(null);
  const act = useAction();
  const runs = useListing<Run>('/simulation/runs');
  const best = m?.events[0];
  const KIND: Record<string, string> = {
    studio: t('Water scenario'),
    cascade: t('Cascading impact'),
    terrain_scenario: t('3D twin drill'),
    exercise_decision: t('Exercise decision'),
    cyclone: t('Cyclone and strong wind'),
    response: t('Response'),
  };
  return (
    <div className="space-y-4" data-testid="knowledge">
      <Title>
        {t(
          'Compare a described situation with disasters on record. The score is simple arithmetic on the recorded hazards, season and area.',
        )}
      </Title>
      <form
        className="panel flex flex-wrap items-end gap-4 p-4"
        onSubmit={e => {
          e.preventDefault();
          void act.run(async () =>
            setM(
              await api('/simulation/match', {
                method: 'POST',
                body: {
                  hazards: q.hazards,
                  month: q.month,
                  windKmh: q.wind ? Number(q.wind) : null,
                  area: q.area,
                },
              }),
            ),
          );
        }}
      >
        <fieldset className="text-sm">
          <legend className="mb-1">{t('Hazards')}</legend>
          <div className="flex flex-wrap gap-x-3 gap-y-1">
            {HAZARD.map(h => (
              <label key={h} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={q.hazards.includes(h)}
                  onChange={() =>
                    setQ({
                      ...q,
                      hazards: q.hazards.includes(h)
                        ? q.hazards.filter(x => x !== h)
                        : [...q.hazards, h].slice(-5),
                    })
                  }
                />
                {nice(h)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="text-sm">
          {t('Month')}
          <select
            className={field}
            value={q.month}
            onChange={e => setQ({ ...q, month: Number(e.target.value) })}
          >
            {Array.from({ length: 12 }, (_, i) => (
              <option key={i} value={i + 1}>
                {new Date(2000, i, 1).toLocaleString(
                  document.documentElement.lang === 'ta' ? 'ta-IN' : 'en-IN',
                  { month: 'long' },
                )}
              </option>
            ))}
          </select>
        </label>
        <label className="text-sm">
          {t('Wind in km/h (optional)')}
          <input
            type="number"
            min={0}
            max={350}
            className={`${field} w-32`}
            value={q.wind}
            onChange={e => setQ({ ...q, wind: e.target.value })}
          />
        </label>
        <label className="text-sm">
          {t('Area')}
          <input
            maxLength={60}
            className={`${field} w-40`}
            value={q.area}
            onChange={e => setQ({ ...q, area: e.target.value })}
          />
        </label>
        <button className={primary} disabled={act.busy || !q.hazards.length}>
          <Play size={13} aria-hidden className="inline" /> {t('Run scenario matching')}
        </button>
        {act.note}
      </form>
      {m && (
        <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2">
          <section className="space-y-3">
            <h2 className="micro font-bold">
              {t('Closest past disasters, of {0} on record', [m.held.events])}
            </h2>
            {m.events.length === 0 && (
              <p className="panel p-4 text-sm">
                {t('No past disaster on record shares a hazard with this description.')}
              </p>
            )}
            <ol className="space-y-3" data-testid="matches">
              {m.events.map((x, i) => (
                <li key={x.slug} className={`panel space-y-3 p-4 ${i === 0 ? 'border-brand!' : ''}`}>
                  <p className="flex flex-wrap items-baseline gap-2">
                    <b lang="en" className="grow">
                      {i + 1}. {x.name}
                    </b>
                    <span className="font-mono text-sm">{t('{0} of 100', [Math.round(100 * x.score)])}</span>
                  </p>
                  <p className="text-xs text-text-muted">
                    {x.startsOn} – {x.endsOn}
                  </p>
                  <Parts parts={x.parts} />
                  <details>
                    <summary className="cursor-pointer text-sm font-semibold">
                      {t('What the records say ({0})', [x.facts.length])}
                    </summary>
                    <ul lang="en" className="mt-2 list-disc space-y-1 pl-5 text-sm">
                      {x.facts.map((f, k) => (
                        <li key={k}>
                          {f.statement} <span className="text-xs text-text-muted">[{f.ref}]</span>
                        </li>
                      ))}
                    </ul>
                    <p lang="en" className="mt-2 text-xs text-text-muted">
                      {x.uncertainty}
                    </p>
                    {x.source && (
                      <p lang="en" className="mt-1 text-xs text-text-muted">
                        {t('Source: {0}', [x.source])}
                      </p>
                    )}
                  </details>
                </li>
              ))}
            </ol>
          </section>
          <section className="space-y-3">
            {best && (
              <div className="panel border-l-4 border-l-brand! p-4 text-sm">
                <h2 className="micro mb-2 font-bold">{t('Lessons to read first')}</h2>
                <p>
                  {t(
                    'The closest case on record is {0}. Read its facts before planning. It shows what was recorded then, not what will happen now.',
                    [best.name],
                  )}
                </p>
                <ul lang="en" className="mt-2 list-disc pl-5">
                  {best.facts.slice(0, 3).map((f, i) => (
                    <li key={i}>{f.statement}</li>
                  ))}
                </ul>
              </div>
            )}
            {m.storms.length > 0 && (
              <>
                <h2 className="micro font-bold">{t('Closest storms, of {0} on record', [m.held.storms])}</h2>
                <ol className="space-y-2">
                  {m.storms.map(x => (
                    <li key={x.sid} className="panel space-y-2 p-3 text-sm">
                      <p className="flex justify-between gap-2">
                        <b>
                          {x.name ?? x.sid} ({x.startsOn.slice(0, 4)})
                        </b>
                        <span className="font-mono">{t('{0} of 100', [Math.round(100 * x.score)])}</span>
                      </p>
                      <p className="text-xs text-text-muted">
                        {x.windKt
                          ? t('strongest recorded wind {0} km/h', [Math.round(x.windKt * 1.852)])
                          : t('wind not recorded')}{' '}
                        · {t('{0} km from Chennai at the nearest', [x.nearestKm])}
                      </p>
                      <Parts parts={x.parts} />
                    </li>
                  ))}
                </ol>
              </>
            )}
          </section>
        </div>
      )}
      <section className="panel p-4">
        <Head icon={Database} title={t('Your scenario repository')}>
          <button className={btn} onClick={() => void runs.reload()}>
            {t('Reload')}
          </button>
        </Head>
        <DataGate label={t('Your scenario repository')} state={runs}>
          {rows => (
            <div
              className="overflow-x-auto"
              tabIndex={0}
              role="group"
              aria-label={t('Table, scrolls sideways or down')}
            >
              <table className="w-full text-left text-sm" data-testid="runs">
                <thead>
                  <tr>
                    <th className="py-2 pr-3">{t('Scenario')}</th>
                    <th className="pr-3">{t('Kind')}</th>
                    <th className="pr-3">{t('When')}</th>
                    <th>{t('Settings')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.slice(0, 20).map(x => (
                    <tr key={x.id} className="border-t border-op-border align-top">
                      <td className="py-2 pr-3 font-mono text-xs">{x.id.slice(0, 8)}</td>
                      <td className="pr-3">{KIND[x.kind] ?? x.kind}</td>
                      <td className="pr-3">{when(x.createdAt)}</td>
                      <td className="font-mono text-xs text-text-muted">
                        {Object.entries(x.params)
                          .filter(([, v]) => ['string', 'number', 'boolean'].includes(typeof v))
                          .map(([k, v]) => `${k} ${v}`)
                          .join(' · ')
                          .slice(0, 160)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DataGate>
      </section>
    </div>
  );
}
