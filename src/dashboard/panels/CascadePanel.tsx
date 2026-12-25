import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {
  Award,
  Download,
  FileText,
  GitBranch,
  Info,
  Pause,
  Play,
  Printer,
  RotateCcw,
  SlidersHorizontal,
  TriangleAlert,
  Zap,
} from 'lucide-react';
import { t } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { download } from '../../lib/download';
import { EDGE } from '../../lib/localMap';
import LocalMap from '../../components/LocalMap';
import { RESEARCH_ONLY } from '../../shared/twin';
import { btn, field, Head, Hypothetical, Modal, primary, Range, useAction } from '../../components/ui';
import {
  ASSET_LABELS,
  CASCADE_ASSUMPTIONS,
  CONTROLS,
  DEPENDENCIES,
  DISASTER_LABELS,
  DISASTERS,
  FRAMES,
  HILLS,
  LEVELS,
  PLACES,
  STATUS_LABELS,
  STRATEGIES,
  WHY,
  type AssetKind,
  type AssetStatus,
  type CascadeInput,
  type CascadeResult,
  type Disaster,
  type Reason,
  type Strategy,
} from '../../shared/cascade';

const DOT: Record<AssetStatus, string> = {
    OPERATIONAL: 'bg-safe',
    AT_RISK: 'bg-warning',
    DISRUPTED: 'bg-warning',
    CRITICAL: 'bg-critical',
    FAILED: 'bg-critical',
  },
  BOX: Record<AssetStatus, string> = {
    OPERATIONAL: 'border-op-border',
    AT_RISK: 'border-warning border-dashed',
    DISRUPTED: 'border-warning',
    CRITICAL: 'border-critical',
    FAILED: 'border-critical bg-critical/15!',
  };
const INK: Record<AssetStatus, string> = {
  OPERATIONAL: '#5cb57a',
  AT_RISK: '#e0b96a',
  DISRUPTED: '#d9a24a',
  CRITICAL: '#ea7676',
  FAILED: '#d4403f',
};
const COLUMN: Record<AssetKind, number> = {
  power_plant: 0,
  power_substation: 1,
  bridge: 1,
  hazard: 1,
  road: 2,
  station: 3,
  telecom: 2,
  water: 2,
  drain: 2,
  hospital: 3,
  fire_station: 3,
  police: 3,
  relief: 3,
};
const SPOTS = [...PLACES, HILLS],
  startAt = (h: Disaster) => {
    const p = h === 'landslide' ? HILLS : PLACES[0];
    return { lat: p.lat, lng: p.lng };
  };
const start = (hazard: Disaster): CascadeInput => ({
  hazard,
  a: CONTROLS[hazard][0].start,
  b: CONTROLS[hazard][1].start,
  at: startAt(hazard),
  radiusKm: 3,
  offline: [],
  protect: [],
  backupHours: 8,
});
const span = (m: number) => (m < 60 ? t('{0} min', [m]) : t('{0} h', [Math.round(m / 6) / 10]));
const W = 1080,
  BW = 224,
  BH = 48,
  PITCH = 62;

export default function CascadePanel() {
  const { may } = useAuth();
  const [s, setS] = useState<CascadeInput>(() => start('flood'));
  const [r, setR] = useState<CascadeResult | null>(null);
  const [ran, setRan] = useState<CascadeInput>(s);
  const [base, setBase] = useState<CascadeResult | null>(null);
  const [frame, setFrame] = useState(0),
    [playing, setPlaying] = useState(false),
    [tab, setTab] = useState('graph'),
    [picked, setPicked] = useState<string | null>(null),
    [plan, setPlan] = useState(false),
    [note, setNote] = useState('');
  const act = useAction();
  const latest = useRef(0);
  const name = (id: string) => {
    const a = r?.assets.find(x => x.id === id);
    return a ? (a.name ?? t(ASSET_LABELS[a.kind])) : id;
  };
  const why = (x: Reason) =>
    t(
      WHY[x.k],
      x.v.map(v => (typeof v === 'string' ? name(v) : v)),
    );
  const run = (next: CascadeInput, first = false) => {
    setS(next);
    const n = ++latest.current;
    void act.run(async () => {
      const out = (
        await api<{ result: CascadeResult }>('/simulation/run', {
          method: 'POST',
          body: { kind: 'cascade', params: next },
        })
      ).result;
      if (n !== latest.current) return;
      setR(out);
      setRan(next);
      if (first) {
        setBase(out);
        setFrame(0);
        setPicked(null);
      }
    });
  };
  useEffect(() => run(start('flood'), true), []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!playing) return;
    const i = setInterval(
      () =>
        setFrame(f => {
          if (f >= FRAMES.length - 1) {
            setPlaying(false);
            return f;
          }
          return f + 1;
        }),
      3000,
    );
    return () => clearInterval(i);
  }, [playing]);
  const now = r?.assets.map(a => a.frames[frame]) ?? [],
    count = (k: AssetStatus[]) => now.filter(x => k.includes(x)).length;
  const shown =
    r?.impacts.filter(x => x.atMin <= FRAMES[frame] && (x.effect === 'FAILED' || x.level > 1)) ?? [];
  const dirty = JSON.stringify(s) !== JSON.stringify(ran);
  const best = r?.strategies[0];
  const report = () =>
    download(`resqnet-cascade-exercise-${ran.hazard}.json`, {
      notice: `EXERCISE. Hypothetical scenario on mapped places and assumed links. Not a forecast. ${RESEARCH_ONLY}`,
      scenario: ran,
      operatorNotes: note,
      assumptions: CASCADE_ASSUMPTIONS,
      dependencies: DEPENDENCIES,
      result: r,
    });
  const TABS: [string, string, typeof Zap][] = [
    ['graph', t('Dependency graph and cascades ({0})', [r?.impacts.length ?? 0]), GitBranch],
    ['strategies', t('Response strategy optimiser ({0})', [r?.strategies.length ?? 0]), Award],
    ['whatif', t('What-if scenario lab'), SlidersHorizontal],
    ['report', t('Explainable AI report'), FileText],
  ];
  const move = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === 'ArrowRight' ? i + 1 : e.key === 'ArrowLeft' ? i - 1 : null;
    if (n === null) return;
    e.preventDefault();
    const k = TABS[(n + TABS.length) % TABS.length][0];
    setTab(k);
    document.getElementById(`cas-${k}`)?.focus();
  };
  return (
    <div className="space-y-4" data-testid="cascade">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-3">
        <div className="grow basis-80">
          <h2 className="text-lg font-semibold">{t('AI multi-disaster cascading impact analysis')}</h2>
          <p className="text-[13px] text-text-muted">
            {t('How one failure leads to the next, and which response saves the most.')}
          </p>
        </div>
        <label className="sr-only" htmlFor="cas-h">
          {t('Disaster')}
        </label>
        <select
          id="cas-h"
          className="text-sm font-semibold"
          value={s.hazard}
          onChange={e => {
            const h = e.target.value as Disaster,
              own = startAt(s.hazard),
              moved = s.at.lat !== own.lat || s.at.lng !== own.lng;
            run({ ...start(h), at: moved ? s.at : startAt(h), radiusKm: s.radiusKm }, true);
          }}
        >
          {DISASTERS.map(d => (
            <option key={d} value={d}>
              {t(DISASTER_LABELS[d])}
            </option>
          ))}
        </select>
        <button className={btn} onClick={() => setPlan(true)}>
          <Info size={13} aria-hidden className="inline" /> {t('Infographic architecture')}
        </button>
        <button className={btn} onClick={() => setTab('whatif')}>
          <SlidersHorizontal size={13} aria-hidden className="inline" /> {t('What-if lab')}
        </button>
        <button className={btn} disabled={!r} onClick={report}>
          <Download size={13} aria-hidden className="inline" /> {t('Export report')}
        </button>
      </header>
      <Hypothetical
        checked={t(
          'Cascades could not be compared with any real event, because no suitable record is published.',
        )}
      />
      <section aria-label={t('Scenario timeline')} className="panel flex flex-wrap items-center gap-3 p-3">
        <button
          className={btn}
          aria-label={playing ? t('Pause') : t('Play the timeline')}
          onClick={() => {
            if (!playing && frame === FRAMES.length - 1) setFrame(0);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause size={16} aria-hidden /> : <Play size={16} aria-hidden />}
        </button>
        <button
          className={btn}
          aria-label={t('Back to the start')}
          onClick={() => {
            setPlaying(false);
            setFrame(0);
          }}
        >
          <RotateCcw size={16} aria-hidden />
        </button>
        <p className="w-32 text-xs">
          <span className="block text-text-muted">{t('Time in the scenario')}</span>
          <b className="text-sm">{frame ? t('{0} after the start', [span(FRAMES[frame])]) : t('Start')}</b>
        </p>
        <div
          role="group"
          aria-label={t('Time in the scenario')}
          className="timeline flex grow basis-96 overflow-x-auto"
        >
          {FRAMES.map((m, i) => (
            <button
              key={m}
              aria-pressed={i === frame}
              onClick={() => {
                setPlaying(false);
                setFrame(i);
              }}
              className={`timeline-stop ${i <= frame ? 'done' : ''} ${i === frame ? 'now' : ''}`}
            >
              <span aria-hidden className="timeline-dot" />
              {span(m)}
              <span className="block text-[11px] text-text-muted">
                {t('{0} failed', [r?.failed[i] ?? '–'])}
              </span>
            </button>
          ))}
        </div>
        <p className="text-[13px]">
          {t('Disrupted:')} <b className="text-warning">{count(['DISRUPTED', 'CRITICAL'])}</b> ·{' '}
          {t('Failed:')} <b className="text-critical">{count(['FAILED'])}</b> · {t('At risk:')}{' '}
          <b>{count(['AT_RISK'])}</b>
        </p>
      </section>
      {act.busy && (
        <p role="status" className="text-sm">
          {t('Running the scenario…')}
        </p>
      )}
      {act.note}
      <div
        role="tablist"
        aria-label={t('Cascading AI')}
        className="flex gap-1 overflow-x-auto border-b border-op-border"
      >
        {TABS.map(([k, l, I], i) => (
          <button
            key={k}
            id={`cas-${k}`}
            role="tab"
            aria-selected={tab === k}
            aria-controls="cas-panel"
            tabIndex={tab === k ? 0 : -1}
            onKeyDown={e => move(e, i)}
            onClick={() => setTab(k)}
            className={`flex shrink-0 items-center gap-2 rounded-t-md border-b-2 px-3.5 py-2.5 text-sm -outline-offset-2 ${tab === k ? 'border-brand bg-brand/8 font-semibold text-text' : 'border-transparent text-text-muted hover:text-text'}`}
          >
            <I size={15} aria-hidden />
            {l}
          </button>
        ))}
      </div>
      <div role="tabpanel" id="cas-panel" aria-labelledby={`cas-${tab}`}>
        {r && tab === 'graph' && (
          <div className="grid grid-cols-1 items-start gap-4 2xl:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="space-y-4">
              <section className="panel p-4">
                <Head icon={GitBranch} title={t('Infrastructure dependency map')}>
                  {(['OPERATIONAL', 'AT_RISK', 'DISRUPTED', 'FAILED'] as AssetStatus[]).map(k => (
                    <span key={k} className="flex items-center gap-1.5 text-xs">
                      <span
                        aria-hidden
                        className={`h-2.5 w-2.5 rounded-full ${DOT[k]} ${k === 'AT_RISK' ? 'opacity-60' : ''}`}
                      />
                      {t(STATUS_LABELS[k])}
                    </span>
                  ))}
                </Head>
                <Graph r={r} frame={frame} picked={picked} onPick={setPicked} name={name} />
              </section>
              <Inspector
                r={r}
                id={picked}
                frame={frame}
                name={name}
                why={why}
                onToggle={(k, id) => {
                  const has = s[k].includes(id);
                  run({ ...s, [k]: has ? s[k].filter(x => x !== id) : [...s[k], id] });
                }}
                s={s}
              />
              <section className="panel p-4">
                <Head icon={TriangleAlert} title={t('The same places on the map')} />
                <LocalMap
                  label={t('Map of the places in this scenario')}
                  center={[s.at.lat, s.at.lng]}
                  zoom={13}
                  chennai
                  className="h-80"
                  deps={[r, frame]}
                  draw={(g, m) => {
                    m.setView([ran.at.lat, ran.at.lng], ran.radiusKm > 5 ? 11 : 12);
                    L.circle([ran.at.lat, ran.at.lng], {
                      radius: ran.radiusKm * 1000,
                      color: '#4ea1d3',
                      weight: 2,
                      dashArray: '6 6',
                      fill: false,
                    }).addTo(g);
                    r.assets
                      .filter(a => !a.assumed)
                      .forEach(a => {
                        const tip = document.createElement('span');
                        tip.textContent = `${name(a.id)}: ${t(STATUS_LABELS[a.frames[frame]])}`;
                        L.circleMarker([a.lat, a.lng], {
                          radius: 8,
                          color: EDGE,
                          weight: 2,
                          fillColor: INK[a.frames[frame]],
                          fillOpacity: 1,
                        })
                          .bindTooltip(tip)
                          .on('click', () => setPicked(a.id))
                          .addTo(g);
                      });
                  }}
                />
              </section>
            </div>
            <section className="panel p-4">
              <Head icon={TriangleAlert} title={t('Cascading impacts ({0})', [shown.length])} />
              {shown.length === 0 ? (
                <p className="text-sm">
                  {t(
                    s.hazard === 'landslide' && !r?.impacts.length
                      ? 'No ground in this area is steep enough. Choose a hilly place.'
                      : 'Nothing has failed yet at this time.',
                  )}
                </p>
              ) : (
                <ol
                  className="max-h-[56rem] space-y-5 overflow-y-auto pr-1"
                  tabIndex={0}
                  aria-label={t('Cascading impacts ({0})', [shown.length])}
                  data-testid="impacts"
                >
                  {shown.map((x, i) => (
                    <li
                      key={i}
                      className={`border-l-2 pl-3 text-sm ${x.effect === 'FAILED' ? 'border-critical' : 'border-warning'}`}
                    >
                      <p className="mb-1 flex flex-wrap items-center gap-2">
                        <span className="micro border border-warning/60 px-1.5 text-warning">
                          {t(LEVELS[Math.min(2, x.level - 1)])}
                        </span>
                        <span className="ml-auto font-mono text-xs text-text-muted">
                          {x.atMin ? t('after {0}', [span(x.atMin)]) : t('at the start')}
                        </span>
                      </p>
                      <p className="font-bold">
                        {x.from ? (
                          <>
                            {name(x.from)}{' '}
                            <span aria-hidden className="text-critical">
                              →
                            </span>
                            <span className="sr-only">{t('leads to')}</span>{' '}
                          </>
                        ) : (
                          ''
                        )}
                        <button
                          className="text-left text-critical underline-offset-2 hover:underline"
                          onClick={() => setPicked(x.to)}
                        >
                          {name(x.to)}
                        </button>
                      </p>
                      <p className="mt-1.5 text-text-muted">{why(x.reason)}</p>
                      <p className="micro mt-1 font-medium! text-text-muted">
                        P{x.priority} · {t(STATUS_LABELS[x.effect])}
                        {x.kind ? ` · ${t(DEPENDENCIES[x.kind].label)}` : ''}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        )}
        {r && tab === 'strategies' && (
          <Strategies
            r={r}
            s={ran}
            note={note}
            onTry={x => {
              run({ ...s, protect: [...new Set([...s.protect, ...x.protect])], backupHours: x.backupHours });
              setTab('graph');
            }}
          />
        )}
        {r && tab === 'whatif' && (
          <Lab
            s={s}
            set={setS}
            r={r}
            base={base ?? r}
            dirty={dirty}
            busy={act.busy}
            onRun={() => run(s)}
            onReset={() => run({ ...start(s.hazard) }, true)}
            name={name}
            ask={may('intel.read')}
            note={note}
            onNote={setNote}
          />
        )}
        {r && tab === 'report' && (
          <Report r={r} s={ran} name={name} why={why} best={best} onSave={report} note={note} />
        )}
      </div>
      {plan && (
        <Modal title={t('How cascading analysis works')} onClose={() => setPlan(false)}>
          <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {(
              [
                ['1', t('Hazard'), t('You choose a disaster, its strength, a place and a radius.')],
                [
                  '2',
                  t('Exposure'),
                  t('Terrain, water, distance and slope decide which mapped places are hit first.'),
                ],
                [
                  '3',
                  t('Dependencies'),
                  t('Power, roads, telephone, water and drainage links carry the failure on.'),
                ],
                ['4', t('Time'), t('Batteries, generators and tanks delay each step.')],
                [
                  '5',
                  t('Options'),
                  t('Each response is run through the same engine and compared with doing nothing.'),
                ],
                ['6', t('Person'), t('Staff read the reasons and decide. Nothing is sent or switched.')],
              ] as const
            ).map(([n, a, b]) => (
              <li key={n} className="border border-op-border bg-bg p-3">
                <b className="micro text-brand">
                  0{n} {a}
                </b>
                <p className="mt-1 text-sm">{b}</p>
              </li>
            ))}
          </ol>
          <h2 className="micro font-bold">{t('Links used, and what each rests on')}</h2>
          <dl className="space-y-2 text-sm">
            {Object.values(DEPENDENCIES).map(d => (
              <div key={d.label} className="border-l-2 border-brand pl-3">
                <dt className="font-bold">{t(d.label)}</dt>
                <dd className="text-text-muted">{t(d.basis)}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </div>
  );
}

function Graph({
  r,
  frame,
  picked,
  onPick,
  name,
}: {
  r: CascadeResult;
  frame: number;
  picked: string | null;
  onPick: (id: string) => void;
  name: (id: string) => string;
}) {
  const cols = [0, 1, 2, 3].map(c => r.assets.filter(a => COLUMN[a.kind] === c)),
    rows = Math.max(...cols.map(c => c.length), 1),
    H = rows * PITCH + 34,
    x = (c: number) => 4 + c * ((W - BW - 8) / 3);
  const at = new Map(
    cols.flatMap((list, c) =>
      list.map((a, i) => [a.id, { c, x: x(c), y: 34 + (i + 0.5) * ((H - 34) / list.length) }] as const),
    ),
  );
  const st = new Map(r.assets.map(a => [a.id, a.frames[frame]]));
  return (
    <div
      className="overflow-x-auto"
      tabIndex={0}
      role="group"
      aria-label={t('Dependency graph, scrolls sideways')}
    >
      <div
        className="dot-grid relative border border-op-border bg-bg"
        style={{ width: W, height: H }}
        data-testid="dep-graph"
      >
        <svg aria-hidden width={W} height={H} className="absolute inset-0">
          {r.links.map((l, i) => {
            const a = at.get(l.from),
              b = at.get(l.to);
            if (!a || !b) return null;
            const same = a.c === b.c,
              back = b.c < a.c,
              x1 = back ? a.x : a.x + BW,
              x2 = same ? b.x + BW : back ? b.x + BW : b.x,
              mid = same ? x1 + 46 : (x1 + x2) / 2;
            const out = st.get(l.from) === 'FAILED';
            const on = !picked || l.from === picked || l.to === picked;
            return (
              <path
                key={i}
                d={`M${x1} ${a.y} C${mid} ${a.y} ${mid} ${b.y} ${x2} ${b.y}`}
                className={`dep-link ${out ? (st.get(l.to) === 'AT_RISK' || st.get(l.to) === 'OPERATIONAL' ? 'warn' : 'hit') : ''}`}
                style={on ? undefined : { opacity: 0.1 }}
              />
            );
          })}
        </svg>
        {[t('Generation'), t('Grid and bridges'), t('Networks'), t('Services')].map((l, c) => (
          <span key={l} className="micro absolute top-2 text-text-muted" style={{ left: x(c) }}>
            {l}
          </span>
        ))}
        {r.assets.map(a => {
          const p = at.get(a.id)!,
            k = a.frames[frame];
          return (
            <button
              key={a.id}
              aria-pressed={picked === a.id}
              onClick={() => onPick(a.id)}
              className={`absolute flex items-center gap-2 border bg-surface px-2 text-left ${BOX[k]} ${picked === a.id ? 'ring-2 ring-brand' : ''}`}
              style={{ left: p.x, top: p.y - BH / 2, width: BW, height: BH }}
            >
              <span aria-hidden className={`h-3 w-3 shrink-0 rounded-full ${DOT[k]}`} />
              <span className="min-w-0">
                <span className="block truncate text-xs font-bold">{name(a.id)}</span>
                <span className="block truncate font-mono text-[11px] text-text-muted">
                  {t(ASSET_LABELS[a.kind])} · {t(STATUS_LABELS[k])}
                  {a.assumed ? ` · ${t('assumed')}` : ''}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
function Inspector({
  r,
  id,
  frame,
  name,
  why,
  onToggle,
  s,
}: {
  r: CascadeResult;
  id: string | null;
  frame: number;
  name: (id: string) => string;
  why: (x: Reason) => string;
  onToggle: (k: 'offline' | 'protect', id: string) => void;
  s: CascadeInput;
}) {
  const a = r.assets.find(x => x.id === id);
  if (!a)
    return (
      <p className="text-sm text-text-muted">
        {t('Select a place in the graph to see why it fails and what depends on it.')}
      </p>
    );
  const up = r.links.filter(l => l.to === a.id),
    down = r.links.filter(l => l.from === a.id);
  const list = (xs: typeof up, end: 'from' | 'to') =>
    xs.length ? (
      <ul className="list-disc pl-5">
        {xs.map((l, i) => (
          <li key={i}>
            {name(l[end])} ({t(DEPENDENCIES[l.kind].label)}
            {l.bufferMin ? `, ${t('lasts {0} without it', [span(l.bufferMin)])}` : ''})
          </li>
        ))}
      </ul>
    ) : (
      <p className="text-text-muted">{t('None')}</p>
    );
  return (
    <section className="panel p-4 text-sm" data-testid="inspector">
      <Head icon={Info} title={name(a.id)}>
        <button
          className={btn}
          aria-pressed={s.offline.includes(a.id)}
          onClick={() => onToggle('offline', a.id)}
        >
          {s.offline.includes(a.id) ? t('Switch it back on') : t('Switch it off')}
        </button>
        <button
          className={btn}
          aria-pressed={s.protect.includes(a.id)}
          onClick={() => onToggle('protect', a.id)}
        >
          {s.protect.includes(a.id) ? t('Stop protecting it') : t('Protect it')}
        </button>
      </Head>
      <dl className="mb-3 flex flex-wrap gap-x-8 gap-y-2 font-mono text-xs">
        {[
          [t('Kind'), t(ASSET_LABELS[a.kind])],
          [t('State'), t(STATUS_LABELS[a.frames[frame]])],
          [t('Ground'), a.groundM === null ? t('Not mapped') : `${a.groundM} m`],
          [
            t('Fails'),
            a.failsAt === null
              ? t('Not in 24 hours')
              : a.failsAt
                ? t('after {0}', [span(a.failsAt)])
                : t('at the start'),
          ],
          [t('Places affected after it'), a.downstream],
        ].map(([k, v]) => (
          <div key={String(k)}>
            <dt className="text-text-muted">{k}</dt>
            <dd className="font-bold">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="grid gap-4 md:grid-cols-3">
        <div>
          <h3 className="font-bold">{t('Why')}</h3>
          {a.reasons.length ? (
            <ul className="list-disc pl-5">
              {a.reasons.map((x, i) => (
                <li key={i}>{why(x)}</li>
              ))}
            </ul>
          ) : (
            <p className="text-text-muted">{t('Nothing in this scenario reaches it.')}</p>
          )}
        </div>
        <div>
          <h3 className="font-bold">{t('It depends on')}</h3>
          {list(up, 'from')}
        </div>
        <div>
          <h3 className="font-bold">{t('These depend on it')}</h3>
          {list(down, 'to')}
        </div>
      </div>
    </section>
  );
}
const words = (x: Strategy, k: string) => t(k, x.v);
function Strategies({
  r,
  s,
  note,
  onTry,
}: {
  r: CascadeResult;
  s: CascadeInput;
  note: string;
  onTry: (x: Strategy) => void;
}) {
  const [done, setDone] = useState<string[]>([]);
  const act = useAction();
  useEffect(() => setDone([]), [r]);
  const choose = (x: Strategy) =>
    void act.run(async () => {
      await api('/simulation/decisions', {
        method: 'POST',
        body: {
          preset: null,
          target:
            `${DISASTER_LABELS[s.hazard]}: ${STRATEGIES[x.key].title.replace('{0}', String(x.v[0]))}`.slice(
              0,
              200,
            ),
          units: [],
          note,
        },
      });
      setDone(d => [...d, x.key]);
    });
  if (!r.strategies.length)
    return (
      <p className="panel p-4 text-sm">
        {t('No response in the list changes this scenario. Try a stronger disaster or another place.')}
      </p>
    );
  return (
    <div className="space-y-4" data-testid="strategies">
      <p className="text-sm">
        {t(
          'Without any response, {0} hours of service are lost in 24 hours across {1} places. A failed place counts fully and a disrupted one half.',
          [r.baselineLossHours, r.assets.length],
        )}
      </p>
      <ol className="grid gap-4 xl:grid-cols-2">
        {r.strategies.map((x, i) => {
          const S = STRATEGIES[x.key];
          return (
            <li
              key={x.key}
              className={`panel flex flex-col gap-3 p-4 text-sm ${i === 0 ? 'border-brand!' : ''}`}
            >
              <p className="flex flex-wrap items-center gap-2">
                <b className="grow text-base">
                  {i + 1}. {words(x, S.title)}
                </b>
                {i === 0 && (
                  <span className="micro border border-brand px-1.5 text-brand">{t('Saves the most')}</span>
                )}
              </p>
              <div>
                <p className="flex justify-between font-mono text-xs">
                  <span>{t('Service lost with this response')}</span>
                  <b>
                    {x.lossHours} / {r.baselineLossHours} h
                  </b>
                </p>
                <div aria-hidden className="mt-1 h-2.5 bg-critical/40">
                  <div
                    className="h-full bg-brand"
                    style={{
                      width: `${Math.min(100, (100 * x.lossHours) / Math.max(1, r.baselineLossHours))}%`,
                    }}
                  />
                </div>
                <p className="mt-1 font-mono text-xs text-safe">
                  {t('{0} hours saved · {1} hospitals still fail', [x.avoidedHours, x.hospitalsFailed])}
                </p>
              </div>
              <ol className="list-decimal pl-5">
                {S.actions.map(a => (
                  <li key={a}>{t(a)}</li>
                ))}
              </ol>
              <p>
                <b className="text-safe">{t('For:')}</b> {words(x, S.pro)}
                <br />
                <b className="text-warning">{t('Against:')}</b> {words(x, S.con)}
              </p>
              <div className="mt-auto flex flex-wrap items-center gap-2">
                <button
                  className={btn}
                  disabled={
                    x.protect.length > 0 &&
                    x.protect.every(p => s.protect.includes(p)) &&
                    x.backupHours === s.backupHours
                  }
                  onClick={() => onTry(x)}
                >
                  {t('Try it in the scenario')}
                </button>
                <button className={btn} disabled={act.busy || done.includes(x.key)} onClick={() => choose(x)}>
                  {done.includes(x.key) ? t('Recorded as an exercise') : t('Approve in the drill')}
                </button>
              </div>
            </li>
          );
        })}
      </ol>
      {act.note}
    </div>
  );
}
function Lab({
  s,
  set,
  r,
  base,
  dirty,
  busy,
  onRun,
  onReset,
  name,
  ask,
  note,
  onNote,
}: {
  s: CascadeInput;
  set: (s: CascadeInput) => void;
  r: CascadeResult;
  base: CascadeResult;
  dirty: boolean;
  busy: boolean;
  onRun: () => void;
  onReset: () => void;
  name: (id: string) => string;
  ask: boolean;
  note: string;
  onNote: (s: string) => void;
}) {
  const flip = (k: 'offline' | 'protect', id: string) =>
    set({ ...s, [k]: s[k].includes(id) ? s[k].filter(x => x !== id) : [...s[k], id] });
  const place = SPOTS.find(p => p.lat === s.at.lat && p.lng === s.at.lng)?.key;
  const [q, setQ] = useState(''),
    [a, setA] = useState<{
      statements: { text: string; facts?: { id: string; source: string }[] }[];
      notAnswerable: string | null;
      model: string;
    } | null>(null);
  const act = useAction();
  const diff = (x: number, y: number) =>
    x - y > 0 ? `+${Math.round((x - y) * 10) / 10}` : `${Math.round((x - y) * 10) / 10}`;
  return (
    <div className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2" data-testid="whatif">
      <section className="panel space-y-4 p-4">
        <Head icon={SlidersHorizontal} title={t('Scenario input controls')}>
          <button className={btn} onClick={onReset}>
            {t('Reset')}
          </button>
        </Head>
        {CONTROLS[s.hazard].map((c, i) => (
          <Range
            key={c.label}
            label={t(c.label)}
            unit={t(c.unit)}
            min={c.min}
            max={c.max}
            step={c.step}
            value={i ? s.b : s.a}
            onChange={v => set({ ...s, [i ? 'b' : 'a']: v })}
          />
        ))}
        <Range
          label={t('Hospital backup power')}
          unit={t('hours')}
          min={0}
          max={72}
          step={1}
          value={s.backupHours}
          onChange={v => set({ ...s, backupHours: v })}
        />
        <Range
          label={t('Area around the place')}
          unit="km"
          min={1}
          max={8}
          step={1}
          value={s.radiusKm}
          onChange={v => set({ ...s, radiusKm: v })}
        />
        <label className="block text-sm">
          {t('Place')}
          <select
            className={field}
            value={place ?? 'pin'}
            onChange={e => {
              const p = SPOTS.find(x => x.key === e.target.value);
              if (p) set({ ...s, at: { lat: p.lat, lng: p.lng }, offline: [], protect: [] });
            }}
          >
            {!place && (
              <option value="pin">
                {s.at.lat.toFixed(4)}, {s.at.lng.toFixed(4)}
              </option>
            )}
            {SPOTS.map(p => (
              <option key={p.key} value={p.key}>
                {t(p.name)}
              </option>
            ))}
          </select>
        </label>
        <LocalMap
          label={t('Choose the place of the scenario on the map')}
          center={[s.at.lat, s.at.lng]}
          zoom={12}
          chennai
          className="h-56"
          deps={[s.at.lat, s.at.lng, s.radiusKm]}
          draw={(g, m) => {
            L.circle([s.at.lat, s.at.lng], { radius: s.radiusKm * 1000, color: '#4ea1d3', weight: 2 }).addTo(
              g,
            );
            m.off('click').on('click', e => {
              const { lat, lng } = e.latlng;
              if (lat > 12.76 && lat < 13.35 && lng > 79.95 && lng < 80.39)
                set({ ...s, at: { lat, lng }, offline: [], protect: [] });
            });
          }}
        />
        <div className="text-sm">
          <label className="block">
            {t('Notes for this scenario')}
            <textarea
              rows={2}
              maxLength={500}
              className={field}
              value={note}
              aria-describedby="cas-note-help"
              onChange={e => onNote(e.target.value)}
            />
          </label>
          <p id="cas-note-help" className="text-xs text-text-muted">
            {t('Kept with the report and with a recorded decision. Notes do not change the calculation.')}
          </p>
        </div>
        <button className={`${primary} w-full`} disabled={busy} onClick={onRun}>
          <Play size={13} aria-hidden className="inline" /> {t('Run what-if simulation')}
        </button>
        {dirty && (
          <p role="status" className="text-sm text-warning">
            {t('The controls have changed. Run it again to see the result.')}
          </p>
        )}
      </section>
      <div className="space-y-4">
        <section className="panel p-4">
          <Head icon={GitBranch} title={t('Compared with the starting scenario')} />
          <table className="w-full text-sm" data-testid="whatif-delta">
            <thead>
              <tr className="text-left">
                <th>{t('Measure')}</th>
                <th className="text-right">{t('Start')}</th>
                <th className="text-right">{t('Now')}</th>
                <th className="text-right">{t('Change')}</th>
              </tr>
            </thead>
            <tbody className="font-mono">
              {(
                [
                  [t('Service lost (hours)'), base.baselineLossHours, r.baselineLossHours],
                  [t('Failed after 3 hours'), base.failed[3], r.failed[3]],
                  [t('Failed after 24 hours'), base.failed[6], r.failed[6]],
                  [
                    t('Hospitals that fail'),
                    ...[base, r].map(
                      x => x.assets.filter(z => z.kind === 'hospital' && z.failsAt !== null).length,
                    ),
                  ],
                ] as [string, number, number][]
              ).map(([l, x, y]) => (
                <tr key={l} className="border-t border-op-border">
                  <td className="py-1.5 font-sans">{l}</td>
                  <td className="text-right">{x}</td>
                  <td className="text-right">{y}</td>
                  <td
                    className={`text-right font-bold ${y > x ? 'text-critical' : y < x ? 'text-safe' : ''}`}
                  >
                    {diff(y, x)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="panel p-4">
          <Head icon={Zap} title={t('Switch places off or protect them')} />
          <div
            className="max-h-80 overflow-y-auto"
            tabIndex={0}
            role="group"
            aria-label={t('Switch places off or protect them')}
          >
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left">
                  <th>{t('Place')}</th>
                  <th className="text-center">{t('Off')}</th>
                  <th className="text-center">{t('Protected')}</th>
                </tr>
              </thead>
              <tbody>
                {r.assets.map(x => (
                  <tr key={x.id} className="border-t border-op-border">
                    <td className="py-1">
                      {name(x.id)} <span className="text-xs text-text-muted">{t(ASSET_LABELS[x.kind])}</span>
                    </td>
                    {(['offline', 'protect'] as const).map(k => (
                      <td key={k} className="text-center">
                        <input
                          type="checkbox"
                          aria-label={`${k === 'offline' ? t('Off') : t('Protected')}: ${name(x.id)}`}
                          checked={s[k].includes(x.id)}
                          onChange={() => flip(k, x.id)}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        {ask && (
          <section className="panel p-4">
            <Head icon={Info} title={t('Ask what happened before')} />
            <form
              className="flex flex-wrap items-end gap-2"
              onSubmit={e => {
                e.preventDefault();
                setA(null);
                void act.run(async () =>
                  setA(await api('/ai/evidence', { method: 'POST', body: { question: q } })),
                );
              }}
            >
              <label className="grow text-sm">
                {t('Question about past records')}
                <input
                  required
                  minLength={3}
                  maxLength={400}
                  className={field}
                  value={q}
                  onChange={e => setQ(e.target.value)}
                />
              </label>
              <button disabled={act.busy} className={btn}>
                {act.busy ? t('Reading the records…') : t('Ask')}
              </button>
            </form>
            {act.note}
            {a && (
              <div className="mt-3 space-y-2 text-sm">
                {a.statements.map((x, i) => (
                  <p key={i} lang="en" className="border border-op-border bg-bg p-2">
                    {x.text}{' '}
                    <span className="text-xs text-text-muted">
                      [{[...new Set(x.facts?.map(f => f.source))].join('; ')}]
                    </span>
                  </p>
                ))}
                {a.notAnswerable && <p>{t(a.notAnswerable)}</p>}
                <p className="text-xs text-text-muted">
                  {t('AI draft by {0}, not official. A person must check it.', [a.model])}
                </p>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
function Report({
  r,
  s,
  name,
  why,
  best,
  onSave,
  note,
}: {
  r: CascadeResult;
  s: CascadeInput;
  name: (id: string) => string;
  why: (x: Reason) => string;
  best?: Strategy;
  onSave: () => void;
  note: string;
}) {
  const hosp = r.assets.filter(a => a.kind === 'hospital'),
    first = r.impacts.filter(x => x.level === 1),
    worst = [...r.assets]
      .filter(a => a.failsAt !== null)
      .sort((a, b) => b.downstream - a.downstream)
      .slice(0, 5);
  return (
    <article className="panel space-y-5 p-5 text-sm" data-testid="xai-report">
      <header className="flex flex-wrap items-center gap-2 border-b border-op-border pb-3">
        <h2 className="grow text-lg font-bold">
          {t('Explainable report')}: {t(DISASTER_LABELS[s.hazard])}
        </h2>
        <button className={btn} onClick={onSave}>
          <Download size={13} aria-hidden className="inline" /> {t('Save as a file')}
        </button>
        <button className={btn} onClick={() => print()}>
          <Printer size={13} aria-hidden className="inline" /> {t('Print')}
        </button>
      </header>
      <section>
        <h3 className="font-bold">{t('Summary')}</h3>
        <p>
          {t(
            '{0} places are followed for 24 hours. {1} are hit directly and {2} fail in total, including {3} of {4} hospitals.',
            [
              r.assets.length,
              first.length,
              r.failed[6],
              hosp.filter(h => h.failsAt !== null).length,
              hosp.length,
            ],
          )}
          {r.derived &&
            ` ${r.derived.k === 'intensity' ? t('Estimated shaking intensity at the place: {0}.', [r.derived.v]) : r.derived.k === 'reach' ? t('Assumed reach of the fire: {0} m.', [r.derived.v]) : t('Ground steeper than {0} degrees is assumed to move.', [r.derived.v])}`}
        </p>
        {note && (
          <p className="mt-2 whitespace-pre-wrap">
            <b>{t('Notes for this scenario')}:</b> {note}
          </p>
        )}
      </section>
      <section>
        <h3 className="font-bold">{t('The longest chain')}</h3>
        {r.chain.length ? (
          <ol className="mt-1 flex flex-wrap items-center gap-2">
            {r.chain.map((id, i) => (
              <li key={id} className="flex items-center gap-2">
                {i > 0 && (
                  <span aria-hidden className="text-critical">
                    →
                  </span>
                )}
                <span className="border border-op-border bg-bg px-2 py-1">{name(id)}</span>
              </li>
            ))}
          </ol>
        ) : (
          <p>{t('Nothing has failed yet at this time.')}</p>
        )}
      </section>
      <section>
        <h3 className="font-bold">{t('Places that pull the most down with them')}</h3>
        {worst.length ? (
          <ul className="mt-1 space-y-1.5">
            {worst.map(a => (
              <li key={a.id}>
                <b>{name(a.id)}</b>: {t('{0} places affected after it.', [a.downstream])}{' '}
                {a.reasons[0] && why(a.reasons[0])}
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('None')}</p>
        )}
      </section>
      <section>
        <h3 className="font-bold">{t('What would change the result')}</h3>
        <p>
          {best
            ? t('If you do this: {0}. Then {1} of {2} lost hours would be saved.', [
                t(STRATEGIES[best.key].title, best.v),
                best.avoidedHours,
                r.baselineLossHours,
              ])
            : t('No response in the list changes this scenario. Try a stronger disaster or another place.')}
        </p>
      </section>
      <section>
        <h3 className="font-bold">{t('Evidence used')}</h3>
        <ul className="list-disc pl-5">
          <li>{t('Ground height: Copernicus DEM, 30 m.')}</li>
          <li>{t('Places and roads: OpenStreetMap volunteers. A place may be closed, moved or missing.')}</li>
          <li>{t('Links between places: assumptions listed below. The real networks are not published.')}</li>
        </ul>
      </section>
      <section>
        <h3 className="font-bold">{t('Assumptions')}</h3>
        <ul className="list-disc pl-5">
          {CASCADE_ASSUMPTIONS.map(x => (
            <li key={x}>{t(x)}</li>
          ))}
        </ul>
      </section>
      <p className="font-bold">
        {t('This gives no probability and no confidence figure, because nothing exists to test it against.')}
      </p>
    </article>
  );
}
