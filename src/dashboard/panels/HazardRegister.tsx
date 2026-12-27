import { t } from '../../lib/i18n';
import { go } from '../../lib/router';
import { useAuth } from '../../lib/auth';
import { HAZARD_NOW, HAZARDS, NOW } from '../../shared/hazards';
import { btn } from '../../components/ui';
import { Overview } from './IntelPanel';

const TONE = {
  tested: 'border-safe/60 text-safe',
  early: 'border-warning/60 text-warning',
  weak: 'border-warning/60 text-warning',
  untested: 'border-info/60 text-info',
  watched: 'border-info/60 text-info',
  rule: 'border-op-border text-text-muted',
  none: 'border-op-border text-text-muted',
};
/** One honest line per hazard, for everybody: is it forecast here, only watched, or not known at all. The same table feeds the start page. */
export default function HazardRegister() {
  const { may } = useAuth();
  return (
    <div className="space-y-6">
      <p className="max-w-prose text-sm">
        {t(
          'Some hazards can be forecast, some can only be watched, and some cannot be known in advance by anybody. Nothing here replaces an official warning.',
        )}{' '}
        <button className={btn} onClick={() => go('/app/hazards/weather')}>
          {t('See the outlook for your place')}
        </button>
      </p>
      <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2 xl:grid-cols-3">
        {(Object.keys(NOW) as (keyof typeof NOW)[]).map(k => (
          <div key={k} className="flex flex-wrap gap-x-2">
            <dt className={`shrink-0 self-start border px-1.5 font-semibold ${TONE[k]}`}>{t(NOW[k][0])}</dt>
            <dd className="min-w-0 flex-1 basis-40 text-text-muted">{t(NOW[k][1])}</dd>
          </div>
        ))}
      </dl>
      <ul className="grid gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="hazard-grid">
        {HAZARDS.map(h => {
          const [k, text] = HAZARD_NOW[h.key];
          return (
            <li key={h.key} className="panel flex flex-col gap-2 p-4 text-sm">
              <h2 className="text-[15px] font-semibold">{t(h.name)}</h2>
              <span className={`self-start border px-1.5 text-xs font-semibold ${TONE[k]}`}>
                {t(NOW[k][0])}
              </span>
              <p>{t(text)}</p>
              <details className="mt-auto text-xs text-text-muted">
                <summary className="cursor-pointer">{t('Records, limits and who is responsible')}</summary>
                {h.analysis.length > 0 && (
                  <ul className="mt-1 list-disc pl-5">
                    {h.analysis.map(a => (
                      <li key={a}>{t(a)}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-1">{t(h.limits)}</p>
                <p className="mt-1">{t('Responsible: {0}', [t(h.authority)])}</p>
              </details>
            </li>
          );
        })}
      </ul>
      {may('intel.read') && <Overview />}
    </div>
  );
}
