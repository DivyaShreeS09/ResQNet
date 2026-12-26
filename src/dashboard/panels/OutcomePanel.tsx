import { t, when } from '../../lib/i18n';
import { useGet } from '../../lib/useApi';
import { Record, type ForecastRow } from '../../components/Outlook';
import { Waiting } from '../../components/OpenSource';
import { score } from '../../shared/outlook';

/** Forecasts of this site against what was measured later. The figures are worked out again each time from the stored rows. */
export default function OutcomePanel() {
  const s = useGet<{ data: ForecastRow[] }>('/open/forecast-record');
  if (!s.value) return <Waiting s={s} what={t('Our own record')} />;
  const rows = s.value.data,
    r = score(rows);
  const box = 'panel p-4';
  return (
    <div className="space-y-5" data-testid="outcomes">
      <p className="max-w-prose text-sm">
        {t(
          'Each day the forecasts for the next days are stored before the days come, and compared by themselves when measurements are published. Nothing is removed, misses included.',
        )}
      </p>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className={box}>
          <dt className="text-sm text-text-muted">{t('Forecasts stored')}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{rows.length}</dd>
        </div>
        <div className={box}>
          <dt className="text-sm text-text-muted">{t('Already compared')}</dt>
          <dd className="text-2xl font-semibold tabular-nums">{r.compared || t('None yet')}</dd>
        </div>
        <div className={box}>
          <dt className="text-sm text-text-muted">{t('Highest temperature, average error')}</dt>
          <dd className="text-2xl font-semibold tabular-nums">
            {r.heat.n ? `${r.heat.mae!.toFixed(1)} °C` : t('Not assessed')}
          </dd>
        </div>
        <div className={box}>
          <dt className="text-sm text-text-muted">{t('Days with 64.5 mm of rain or more')}</dt>
          <dd className="text-lg font-semibold tabular-nums">
            {r.rain.n
              ? t('{0} caught, {1} missed, {2} false', [r.rain.hit, r.rain.miss, r.rain.false])
              : t('Not assessed')}
          </dd>
        </div>
      </dl>
      {!r.compared && rows.length > 0 && (
        <p role="status" className="border-l-4 border-brand bg-brand/5 p-3 text-sm">
          {t(
            'No forecast day has a published measurement yet. The first stored day is {0}; measurements usually follow within a few days. Until then nothing can be said about how good this record is.',
            [rows.map(x => x.validOn).sort()[0]],
          )}
        </p>
      )}
      <section className="panel p-5 text-sm">
        <Record />
        {rows.length > 0 && (
          <p className="mt-2 text-xs text-text-muted">
            {t('Newest forecast stored: {0}.', [
              when(
                rows
                  .map(x => x.issuedAt)
                  .sort()
                  .at(-1)!,
              ),
            ])}
          </p>
        )}
      </section>
    </div>
  );
}
