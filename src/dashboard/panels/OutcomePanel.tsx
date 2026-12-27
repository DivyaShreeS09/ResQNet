import { t, when } from '../../lib/i18n';
import { useGet } from '../../lib/useApi';
import { methodName, Record } from '../../components/Outlook';
import { Waiting } from '../../components/OpenSource';
import { score, type ForecastRow } from '../../shared/outlook';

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
    none = t('Not assessed');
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
              <dl className="grid grid-cols-[minmax(0,1fr)_minmax(0,auto)] break-words gap-x-4 gap-y-1 tabular-nums">
                {(
                  [
                    [t('Forecasts stored'), own.length],
                    [t('Compared'), n('evaluated')],
                    [t('Waiting for the day or its measurement'), n('pending')],
                    [t('No measurement was published'), n('missing')],
                    [
                      t('Highest temperature, average error'),
                      r.heat.n ? `${r.heat.mae!.toFixed(1)} °C` : none,
                    ],
                    ...(m === 'open-meteo-best' || !r.chance.n
                      ? []
                      : [
                          [
                            t('Error of the heavy rain chance (Brier, 0 is perfect)'),
                            r.chance.brier!.toFixed(3),
                          ],
                        ]),
                    [
                      t('Days with 64.5 mm of rain or more'),
                      r.rain.n
                        ? t('{0} caught, {1} missed, {2} false', [r.rain.hit, r.rain.miss, r.rain.false])
                        : none,
                    ],
                  ] as [string, string | number][]
                ).map(([k, v]) => (
                  <div key={k} className="contents">
                    <dt className="text-text-muted">{k}</dt>
                    <dd className="text-right font-semibold">{v}</dd>
                  </div>
                ))}
              </dl>
            </li>
          );
        })}
      </ul>
      <section className="panel p-5 text-sm">
        <Record rows={rows} />
        {newest && (
          <p className="mt-2 text-xs text-text-muted">{t('Newest forecast stored: {0}.', [when(newest)])}</p>
        )}
      </section>
    </div>
  );
}
