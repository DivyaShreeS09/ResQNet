import { CalendarDays, List, MapPin, Scale } from 'lucide-react';
import { t, when } from '../../lib/i18n';
import { useGet } from '../../lib/useApi';
import { methodName, Record } from '../../components/Outlook';
import { Waiting } from '../../components/OpenSource';
import { Fold } from '../../components/ui';
import {
  ENOUGH_HEAVY,
  savedLate,
  score,
  seenRain,
  SKILL,
  STATIONS,
  type ForecastRow,
} from '../../shared/outlook';

const heat = SKILL.heat['1'];
/** What the tests on past days found, one day ahead. The numbers come from the stored test results. */
const TESTED: [string, string, { tp: number; fn: number; fp: number }][] = [
  ['Heavy rain', '64.5 mm or more; we said 5% or more', SKILL.three['1'].possible],
  ['Thunder at an airport', 'Four airports', SKILL.storm['1'].model],
  ['Forest fires, same day', 'Eight forests', SKILL.fire.model],
  [
    'River floods',
    'Failed the test, so no river forecast is given',
    {
      tp: SKILL.river.events.tp,
      fn: SKILL.river.events.floods - SKILL.river.events.tp,
      fp: SKILL.river.events.fp,
    },
  ],
];
const PARTS = [
  ['tp', 'Caught', 'bg-safe'],
  ['fn', 'Missed', 'bg-critical'],
  ['fp', 'False alarm', 'bg-warning'],
] as const;
/** Caught, missed and false alarms as one bar per hazard. The numbers stand under the bar, so no colour is needed to read them. */
function Tests() {
  return (
    <section className="panel space-y-5 p-5" data-testid="past-tests">
      <div>
        <h2 className="text-lg font-semibold">{t('How often were forecasts right on past days?')}</h2>
        <p className="text-sm text-text-muted">
          {t('One day ahead, October 2025 to December 2026. Fires: 2024 and 2025. Rivers: past floods.')}
        </p>
      </div>
      <ul className="space-y-4">
        {TESTED.map(([name, about, c]) => {
          const all = c.tp + c.fn + c.fp;
          return (
            <li key={name} className="grid gap-x-6 gap-y-1.5 text-sm md:grid-cols-[15rem_1fr]">
              <div>
                <h3 className="font-semibold">{t(name)}</h3>
                <p className="text-xs text-text-muted">{t(about)}</p>
              </div>
              <div>
                <div aria-hidden className="flex h-5 gap-0.5">
                  {PARTS.map(([k, , tone]) => (
                    <span
                      key={k}
                      className={`${tone} min-w-0.5 first:rounded-l last:rounded-r`}
                      style={{ width: `${(100 * c[k]) / all}%` }}
                    />
                  ))}
                </div>
                <p className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1 tabular-nums">
                  {PARTS.map(([k, label, tone]) => (
                    <span key={k} className="flex items-center gap-1.5">
                      <span aria-hidden className={`h-2.5 w-2.5 rounded-sm ${tone}`} />
                      {t(label)}: <b>{c[k]}</b>
                    </span>
                  ))}
                </p>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="grid gap-x-6 gap-y-2 border-t border-op-border pt-4 text-sm md:grid-cols-[15rem_1fr]">
        <div>
          <h3 className="font-semibold">{t('Highest temperature')}</h3>
          <p className="text-xs text-text-muted">{t('Average error, shorter is better')}</p>
        </div>
        <dl className="space-y-2">
          {(
            [
              ['Our forecast', heat.mae, 'bg-brand'],
              ['Repeating the last reading', heat.persistence, 'bg-text-muted'],
              ['The season average', heat.climatology, 'bg-text-muted'],
            ] as const
          ).map(([k, v, tone]) => (
            <div
              key={k}
              className="grid grid-cols-[11rem_1fr] items-center gap-3 max-sm:grid-cols-1 max-sm:gap-1"
            >
              <dt>{t(k)}</dt>
              <dd className="flex items-center gap-2 tabular-nums">
                <span
                  aria-hidden
                  className={`h-3 rounded-r ${tone}`}
                  style={{ width: `${(v / 2) * 100}%` }}
                />
                <b className="shrink-0">{v.toFixed(1)}°C</b>
              </dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}
/** Forecasts of this site against what was measured later, method by method. The figures are worked out again each time from the stored rows. */
export default function OutcomePanel() {
  const s = useGet<{ data: ForecastRow[] }>('/open/forecast-record');
  if (!s.value) return <Waiting s={s} what={t('Our own record')} />;
  const rows = s.value.data,
    first = rows.map(x => x.validOn).sort()[0],
    newest = rows
      .map(x => x.issuedAt)
      .sort()
      .at(-1),
    none = t('Not assessed'),
    days = (x: ForecastRow[]) => new Set(x.filter(r => r.status === 'evaluated').map(r => r.validOn)).size,
    done = rows.filter(r => r.status === 'evaluated'),
    wetDays = new Set(done.filter(r => (seenRain(r) ?? 0) >= 64.5).map(r => r.validOn)).size,
    late = rows.filter(savedLate).length,
    all = score(rows);
  return (
    <div className="space-y-5" data-testid="outcomes">
      <section className="panel border-l-4! border-l-brand! space-y-3 p-5">
        {!done.length ? (
          <p role="status" className="text-lg font-semibold">
            {rows.length
              ? t(
                  'No forecast day has a published measurement yet. The first stored day is {0}; measurements usually follow within a few days.',
                  [first],
                )
              : t('No forecast has been stored yet. One is stored each day the server runs.')}
          </p>
        ) : (
          <>
            <p className="text-xl font-semibold">
              {wetDays >= ENOUGH_HEAVY
                ? t('Heavy rain fell on {0} of the {1} days compared.', [wetDays, days(rows)])
                : t(
                    'Too early to judge. Heavy rain fell on {0} of the {1} days compared; we need at least {2}.',
                    [wetDays, days(rows), ENOUGH_HEAVY],
                  )}
            </p>
            {all.heat.n > 0 && (
              <p>
                {t('The highest temperature was wrong by {0}°C on average.', [all.heat.mae!.toFixed(1)])}{' '}
                {all.heat.base.n > 0 &&
                  t('Repeating the last reading would have been wrong by {0}°C on the same {1} forecasts.', [
                    all.heat.base.same!.toFixed(1),
                    all.heat.base.n,
                  ])}
              </p>
            )}
          </>
        )}
        <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-5">
          {(
            [
              [t('Forecasts stored'), rows.length],
              [t('Compared'), done.length],
              [t('Waiting'), rows.filter(r => r.status === 'pending').length],
              [t('Never measured'), rows.filter(r => r.status === 'missing').length],
              [t('Saved too late, not counted'), late],
            ] as const
          ).map(([k, v]) => (
            <div key={k}>
              <dt className="text-text-muted">{k}</dt>
              <dd className="text-xl font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-text-muted">
          {t(
            'Stored forecasts are never changed, and misses stay in the list. A rain forecast saved after its rain day had begun is kept but not scored. Forecasts for the same day made on different dates are not separate events.',
          )}
        </p>
      </section>
      <Tests />
      <Fold icon={Scale} title={t('Method by method')}>
        <ul className="grid grid-cols-1 gap-3 lg:grid-cols-3">
          {[...new Set(rows.map(r => r.method))].sort().map(m => {
            const own = rows.filter(r => r.method === m),
              r = score(own),
              n = (k: ForecastRow['status']) => own.filter(x => x.status === k).length;
            return (
              <li key={m} className="panel p-4 text-sm">
                <h3 className="mb-2 font-semibold">{methodName(m)}</h3>
                <dl className="grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] break-words gap-x-4 gap-y-1 tabular-nums">
                  {(
                    [
                      [t('Forecasts stored'), own.length],
                      [t('Compared'), n('evaluated')],
                      [t('Waiting for the day or its measurement'), n('pending')],
                      [t('No measurement was published'), n('missing')],
                      [t('Different days measured'), days(own)],
                      [
                        t('Highest temperature, average error'),
                        r.heat.n ? t('{0} °C on {1} forecasts', [r.heat.mae!.toFixed(1), r.heat.n]) : none,
                      ],
                      ...(r.heat.base.n
                        ? [
                            [
                              t('The same if the last reading were repeated'),
                              t('{0} °C, against {1} °C, on {2} forecasts', [
                                r.heat.base.same!.toFixed(1),
                                r.heat.base.mae!.toFixed(1),
                                r.heat.base.n,
                              ]),
                            ],
                          ]
                        : []),
                      [t('Rain forecasts that can be counted'), r.rain.n],
                      [
                        t('Of these, with 64.5 mm or more measured'),
                        r.rain.n ? r.rain.hit + r.rain.miss : none,
                      ],
                      [
                        t('Heavy rain: caught, missed, false'),
                        r.rain.hit + r.rain.miss >= ENOUGH_HEAVY
                          ? t('{0} caught, {1} missed, {2} false', [r.rain.hit, r.rain.miss, r.rain.false])
                          : t('Cannot be judged yet'),
                      ],
                      ...(m === 'open-meteo-best' || !r.chance.n
                        ? []
                        : [
                            [
                              t('Error of the heavy rain chance (Brier score)'),
                              r.chance.enough ? r.chance.brier!.toFixed(3) : t('Cannot be judged yet'),
                            ],
                          ]),
                    ] as [string, string | number][]
                  ).map(([k, v]) => (
                    <div key={k} className="contents">
                      <dt className="text-text-muted">{k}</dt>
                      <dd className="text-right font-semibold">{v}</dd>
                    </div>
                  ))}
                </dl>
                {r.rain.n > 0 && r.rain.hit + r.rain.miss < ENOUGH_HEAVY && (
                  <p className="mt-2 border-l-4 border-warning bg-warning/10 p-2 text-xs">
                    {t(
                      'Heavy rain was measured in {0} of {1} compared forecasts; at least {2} are needed. Until then a small error only shows that it stayed dry. It does not show skill.',
                      [r.rain.hit + r.rain.miss, r.rain.n, ENOUGH_HEAVY],
                    )}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      </Fold>
      <Fold icon={CalendarDays} title={t('By days ahead')}>
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="group"
          aria-label={t('Table, scrolls sideways or down')}
        >
          <table className="w-full min-w-[34rem] text-left text-xs">
            <thead>
              <tr>
                {[
                  'Days ahead',
                  'Forecasts compared',
                  'Highest temperature, average error',
                  'Rain, average error',
                  'With 64.5 mm or more measured',
                ].map(h => (
                  <th key={h} className="py-1 pr-3">
                    {t(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {[...new Set(rows.filter(r => r.status === 'evaluated').map(r => r.leadDays))]
                .sort((a, b) => a - b)
                .map(lead => {
                  const own = rows.filter(r => r.status === 'evaluated' && r.leadDays === lead),
                    r = score(own),
                    wet = own.filter(x => x.rainMm !== null && seenRain(x) !== null && !savedLate(x));
                  return (
                    <tr key={lead} className="border-t border-op-border">
                      <td className="py-1 pr-3">{lead}</td>
                      <td className="pr-3">{own.length}</td>
                      <td className="pr-3">
                        {r.heat.n ? `${r.heat.mae!.toFixed(1)} °C (${r.heat.n})` : none}
                      </td>
                      <td className="pr-3">
                        {wet.length
                          ? `${(wet.reduce((a, x) => a + Math.abs(x.rainMm! - seenRain(x)!), 0) / wet.length).toFixed(1)} mm (${wet.length})`
                          : none}
                      </td>
                      <td>{wet.length ? wet.filter(x => seenRain(x)! >= 64.5).length : none}</td>
                    </tr>
                  );
                })}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-xs text-text-muted">
          {t('In brackets: how many forecasts the figure rests on. All forecast methods together.')}
        </p>
      </Fold>
      <Fold icon={MapPin} title={t('By place')}>
        <ul className="grid gap-x-8 text-sm sm:grid-cols-2">
          {STATIONS.map(x => ({ x, own: done.filter(r => r.station === x.id) }))
            .filter(q => q.own.length)
            .map(({ x, own }) => {
              const r = score(own);
              return (
                <li
                  key={x.id}
                  className="flex flex-wrap justify-between gap-x-3 border-t border-op-border py-2"
                >
                  <b>{x.name}</b>
                  <span className="tabular-nums">
                    {r.heat.n
                      ? t('{0} °C on {1} forecasts', [r.heat.mae!.toFixed(1), r.heat.n])
                      : t('Not assessed')}
                    {', '}
                    {t('{0} days', [days(own)])}
                  </span>
                </li>
              );
            })}
        </ul>
      </Fold>
      <Fold icon={List} title={t('Every stored forecast')}>
        <Record rows={rows} />
        {newest && (
          <p className="mt-2 text-xs text-text-muted">{t('Newest forecast stored: {0}.', [when(newest)])}</p>
        )}
      </Fold>
    </div>
  );
}
