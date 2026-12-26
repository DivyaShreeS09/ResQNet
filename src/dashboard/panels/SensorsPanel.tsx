import { useState } from 'react';
import { Activity, Cpu, Radio, Waves } from 'lucide-react';
import { t } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useLiveState } from '../../lib/live';
import { go } from '../../lib/router';
import { useListing } from '../../lib/useApi';
import { ReportFigures } from '../../components/SourceHealth';
import { btn, Head, Hypothetical, primary, Range, useAction } from '../../components/ui';
import { STUDIO_START, type SensorSeries } from '../../shared/simulation';
import { mins, type StudioRun } from './SimulationPanel';

interface Station {
  id: string;
  name: string;
  quantity: string;
  river: string | null;
  lastLocal: string;
}
const HARDWARE = [
  ['Controller', 'ESP32-WROOM-32 board with a LoRaWAN radio'],
  ['Water depth', 'JSN-SR04T waterproof ultrasonic distance sensor, 25 to 450 cm'],
  ['Rain', 'Tipping-bucket rain gauge that counts pulses'],
  ['Flow', 'YF-S201 flow sensor for a pump outlet, not for a river'],
  ['Power', 'Small solar panel with an 18650 lithium battery'],
  ['Data path', 'Sensor, LoRaWAN gateway, signed message, quality checks, review, then the map'],
] as const;
/** The original analytics and sensor hub. What is connected is said plainly; exercise readings are made by the water model and marked. */
export default function SensorsPanel() {
  const { may, config, me } = useAuth(),
    live = useLiveState();
  const hydro = may('hydrology.validation.read'),
    drills = may('simulation.access') && Boolean(config?.features.simulation);
  const st = useListing<Station>(hydro ? '/validation/hydrology/stations' : null),
    alerts = useListing('/alerts/active');
  const [r, setR] = useState<StudioRun | null>(null),
    [at, setAt] = useState(12),
    [warn, setWarn] = useState(0.2),
    [crit, setCrit] = useState(0.5);
  const act = useAction();
  const stations = [...(st.value?.data ?? [])]
      .filter(s => s.lastLocal)
      .sort((a, b) => b.lastLocal.localeCompare(a.lastLocal)),
    f = config?.features;
  type S = 'on' | 'records' | 'off';
  const TONE = { on: 'bg-safe', records: 'bg-warning', off: 'bg-text-muted' },
    WORD = { on: t('Working'), records: t('Past records only'), off: t('Not connected') };
  const held: S = config?.demo ? 'off' : 'records',
    left = t('Not part of this demonstration.'); // the demonstration holds no gauge readings and no hazard records
  const feeds: [string, S, string][] = [
    [
      t('ResQNet event stream'),
      me && live === 'open' ? 'on' : 'off',
      me ? t('Sends incident changes to staff screens.') : t('Opens after staff sign in.'),
    ],
    [
      t('River and rain gauges'),
      held,
      config?.demo
        ? left
        : stations[0]
          ? t('{0} gauges held. Newest reading: {1}.', [stations.length, stations[0].lastLocal.slice(0, 16)])
          : t('Government readings from past years. No current feed.'),
    ],
    [
      t('Official alerts'),
      alerts.value?.data.length ? 'on' : 'off',
      t('Needs written permission from the alert authority.'),
    ],
    [
      t('Airport weather reports'),
      f?.openData ? 'on' : 'off',
      t('Temperature and thunder at four airports, read twice a day.'),
    ],
    [
      t('Satellite heat detections'),
      f?.openData ? 'on' : 'off',
      t('Current list of NASA, some hours old. A hot spot can be a farm fire or a factory.'),
    ],
    [t('Satellite radar'), held, config?.demo ? left : t('Chennai, November and December 2015.')],
    [t('Depth sensors in the field'), 'off', t('A design exists. No device has been built or installed.')],
    [t('AI model'), f && f.ai !== 'none' ? 'on' : 'off', t('Runs on this server. Nothing leaves it.')],
    [
      t('Route engine'),
      f?.routing ? 'on' : 'off',
      f?.reach
        ? t('All mapped streets of Tamil Nadu. It does not know closures or floods.')
        : t('Works on stored main roads.'),
    ],
  ];
  return (
    <div className="space-y-4" data-testid="sensors">
      <p className="max-w-prose text-sm">
        {t(
          'No sensor of ResQNet stands anywhere. What is measured comes from other people’s instruments and satellites. A design and an exercise are shown below, marked as such.',
        )}{' '}
        <button className={btn} onClick={() => go('/app/data/health')}>
          {t('All data sources')}
        </button>
      </p>
      {may('reports.read') && <ReportFigures />}
      <section className="panel p-5">
        <Head icon={Activity} title={t('Measurements and services')} />
        <ul className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-4">
          {feeds.map(([n, s, d]) => (
            <li key={n} className="border-t border-op-border py-3 text-sm">
              <p className="flex flex-wrap items-start justify-between gap-2">
                <b>{n}</b>
                <span className="flex shrink-0 items-center gap-1.5 text-xs">
                  <span aria-hidden className={`h-2 w-2 rounded-full ${TONE[s]}`} />
                  {WORD[s]}
                </span>
              </p>
              <p className="mt-1 text-xs text-text-muted">{d}</p>
            </li>
          ))}
        </ul>
      </section>
      {drills && (
        <section className="panel space-y-4 p-5">
          <Head icon={Radio} title={t('Sensor exercise')}>
            <button
              className={primary}
              disabled={act.busy}
              onClick={() =>
                void act.run(async () => {
                  setR(
                    (
                      await api<{ result: StudioRun }>('/simulation/run', {
                        method: 'POST',
                        body: { kind: 'studio', params: STUDIO_START },
                      })
                    ).result,
                  );
                  setAt(12);
                })
              }
            >
              {act.busy ? t('Running the scenario…') : t('Start the sensor exercise')}
            </button>
          </Head>
          <Hypothetical>
            {t(
              'Four sensors that do not exist. Their readings come from the water model of the simulation page.',
            )}
          </Hypothetical>
          {act.note}
          {r && (
            <>
              <div className="grid gap-4 sm:grid-cols-3">
                <Range
                  label={t('Time in the scenario')}
                  unit={t('min')}
                  min={0}
                  max={r.sensors[0].readings.at(-1)!.min}
                  step={r.sensors[0].readings[1].min}
                  value={r.sensors[0].readings[at].min}
                  onChange={v => setAt(Math.round(v / r.sensors[0].readings[1].min))}
                />
                <Range
                  label={t('Warning level')}
                  unit="m"
                  min={0.05}
                  max={1}
                  step={0.05}
                  value={warn}
                  onChange={v => {
                    setWarn(v);
                    if (v > crit) setCrit(v);
                  }}
                />
                <Range
                  label={t('Critical level')}
                  unit="m"
                  min={0.05}
                  max={2}
                  step={0.05}
                  value={crit}
                  onChange={v => {
                    setCrit(v);
                    if (v < warn) setWarn(v);
                  }}
                />
              </div>
              <ul className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4" data-testid="sensor-cards">
                {r.sensors.map(s => (
                  <Gauge
                    key={s.id}
                    s={s}
                    at={at}
                    warn={warn}
                    crit={crit}
                    top={Math.max(crit * 1.2, ...r.sensors.flatMap(x => x.readings.map(y => y.depthM)))}
                  />
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      {hydro && stations.length > 0 && (
        <section className="panel p-5">
          <Head icon={Waves} title={t('Real gauges with the newest readings held')}>
            <button className={btn} onClick={() => go('/app/hazards/hydrology')}>
              {t('Open hydrology')}
            </button>
          </Head>
          <div
            className="overflow-x-auto"
            tabIndex={0}
            role="group"
            aria-label={t('Table, scrolls sideways or down')}
          >
            <table className="w-full text-left text-sm">
              <thead>
                <tr>
                  <th className="py-1.5">{t('Gauge')}</th>
                  <th>{t('Measures')}</th>
                  <th>{t('River')}</th>
                  <th>{t('Newest reading held')}</th>
                </tr>
              </thead>
              <tbody>
                {stations.slice(0, 10).map(s => (
                  <tr key={`${s.id}${s.quantity}`} className="border-t border-op-border">
                    <td className="py-1.5">{s.name}</td>
                    <td>{s.quantity === 'river_water_level_m' ? t('river level') : t('rain')}</td>
                    <td>{s.river ?? '–'}</td>
                    <td className="font-mono text-xs">{s.lastLocal.slice(0, 16)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-xs text-text-muted">{t('Not live and not approved for operations.')}</p>
        </section>
      )}
      <section className="panel p-5">
        <Head icon={Cpu} title={t('Sensor node design')} />
        <p className="mb-3 text-sm">
          {t(
            'This is the hardware design of the original project. No device is connected, and none may be until its owner registers it and its readings pass quality checks.',
          )}
        </p>
        <dl className="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
          {HARDWARE.map(([k, v]) => (
            <div key={k} className="border-l-2 border-brand/50 pl-3">
              <dt className="micro text-brand">{t(k)}</dt>
              <dd className="mt-1">{t(v)}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}
function Gauge({
  s,
  at,
  warn,
  crit,
  top,
}: {
  s: SensorSeries;
  at: number;
  warn: number;
  crit: number;
  top: number;
  key?: string;
}) {
  const now = s.readings[at],
    end = s.readings.at(-1)!.min,
    W = 260,
    H = 96,
    x = (m: number) => (m / end) * W,
    y = (d: number) => H - 4 - (d / top) * (H - 12),
    state = now.depthM >= crit ? 2 : now.depthM >= warn ? 1 : 0;
  const word = [t('Below warning'), t('Warning'), t('Critical')][state];
  return (
    <li className={`border bg-bg p-3 ${['border-op-border', 'border-warning', 'border-critical'][state]}`}>
      <p className="flex justify-between gap-2 text-sm">
        <b>{t(s.name)}</b>
        <span className="micro text-warning">{t('Exercise')}</span>
      </p>
      <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
        {now.depthM.toFixed(2)} m{' '}
        <span className={`text-xs ${['text-text-muted', 'text-warning', 'text-critical'][state]}`}>
          {word}
        </span>
      </p>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="mt-2 w-full"
        role="img"
        aria-label={t('{0}: modelled depth from {1} to {2} m over {3}', [
          t(s.name),
          s.readings[0].depthM,
          s.readings.at(-1)!.depthM,
          mins(end),
        ])}
      >
        <line x1={0} x2={W} y1={y(warn)} y2={y(warn)} stroke="var(--color-warning)" strokeDasharray="4 4" />
        <line x1={0} x2={W} y1={y(crit)} y2={y(crit)} stroke="var(--color-critical)" strokeDasharray="4 4" />
        <polyline
          fill="none"
          stroke="var(--color-brand)"
          strokeWidth={2}
          points={s.readings.map(r => `${x(r.min)},${y(r.depthM)}`).join(' ')}
        />
        {s.readings.map(r => (
          <rect
            key={r.min}
            x={x(r.min) - W / s.readings.length / 2}
            width={W / s.readings.length}
            height={H}
            fill="transparent"
          >
            <title>{`${mins(r.min)}: ${r.depthM.toFixed(2)} m`}</title>
          </rect>
        ))}
        <circle
          cx={x(now.min)}
          cy={y(now.depthM)}
          r={5}
          fill="var(--color-brand)"
          stroke="var(--color-bg)"
          strokeWidth={2}
        />
      </svg>
      <details className="mt-1 text-xs">
        <summary className="cursor-pointer">{t('Readings')}</summary>
        <table className="w-full font-mono">
          <tbody>
            {s.readings.map(r => (
              <tr key={r.min}>
                <td>{mins(r.min)}</td>
                <td className="text-right">{r.depthM.toFixed(2)} m</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </li>
  );
}
