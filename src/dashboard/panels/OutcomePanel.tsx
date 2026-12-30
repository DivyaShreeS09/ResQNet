import { t, when } from '../../lib/i18n';
import { useGet } from '../../lib/useApi';
import { methodName, Record } from '../../components/Outlook';
import { Waiting } from '../../components/OpenSource';
import { ENOUGH_HEAVY, savedLate, score, seenRain, type ForecastRow } from '../../shared/outlook';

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
    days = (x: ForecastRow[]) => new Set(x.filter(r => r.status === 'evaluated').map(r => r.validOn)).size;
  return (
    <div className="space-y-5" data-testid="outcomes">
      <p className="max-w-prose text-sm">
        {t(
          'Each day the forecasts for the next days are stored and compared by themselves when measurements are published. Nothing is removed, misses included. A rain forecast saved after its rain day had begun is not counted in the rain score.',
        )}
      </p>
      {rows.length > 0 && !rows.some(r => r.status === 'evaluated') && (
        <p role="status" className="border-l-4 border-brand bg-brand/5 p-3 text-sm">
          {t(
            'No forecast day has a published measurement yet. The first stored day is {0}; measurements usually follow within a few days. Until then nothing can be said about how good this record is.',
            [first],
          )}
        </p>
      )}
      <ul className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        {[...new Set(rows.map(r => r.method))].sort().map(m => {
          const own = rows.filter(r => r.method === m),
            r = score(own),
            n = (k: ForecastRow['status']) => own.filter(x => x.status === k).length;
          return (
            <li key={m} className="panel p-4 text-sm">
              <h3 className="font-semibold">{methodName(m)}</h3>
              <p className="mb-2 text-xs text-text-muted">{m}</p>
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
      <section className="panel p-5 text-sm">
        <h3 className="mb-2 font-semibold">{t('By days ahead')}</h3>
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
      </section>
      <section className="panel p-5 text-sm">
        <Record rows={rows} />
        {newest && (
          <p className="mt-2 text-xs text-text-muted">{t('Newest forecast stored: {0}.', [when(newest)])}</p>
        )}
      </section>
    </div>
  );
}
