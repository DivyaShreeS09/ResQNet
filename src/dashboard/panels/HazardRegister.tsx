import { ChevronDown } from 'lucide-react';
import { t } from '../../lib/i18n';
import { go } from '../../lib/router';
import { useAuth } from '../../lib/auth';
import { HAZARD_NOW, HAZARDS, NOW } from '../../shared/hazards';
import { btn } from '../../components/ui';
import { Overview } from './IntelPanel';

const TONE = {
  tested: 'border-l-safe!',
  early: 'border-l-warning!',
  weak: 'border-l-warning!',
  untested: 'border-l-info!',
  watched: 'border-l-info!',
  rule: 'border-l-op-border!',
  none: 'border-l-op-border!',
};
/** One honest line per hazard, for everybody: is it forecast here, only watched, or not known at all. The same table feeds the start page. */
export default function HazardRegister() {
  const { may } = useAuth();
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p>{t('Nothing here replaces an official warning.')}</p>
        <button className={btn} onClick={() => go('/app/hazards/weather')}>
          {t('See the outlook for your place')}
        </button>
      </div>
      <div className="space-y-5" data-testid="hazard-grid">
        {(Object.keys(NOW) as (keyof typeof NOW)[]).map(k => {
          const own = HAZARDS.filter(h => HAZARD_NOW[h.key][0] === k);
          return (
            own.length > 0 && (
              <section key={k} className={`panel border-l-4! p-5 ${TONE[k]}`}>
                <h2 className="text-lg font-semibold">{t(NOW[k][0])}</h2>
                <p className="mb-2 text-sm text-text-muted">{t(NOW[k][1])}</p>
                <ul className="divide-y divide-op-border">
                  {own.map(h => (
                    <li key={h.key}>
                      <details className="group text-sm">
                        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2">
                          <ChevronDown size={14} aria-hidden className="shrink-0 group-open:rotate-180" />
                          <h3 className="font-semibold">{t(h.name)}</h3>
                        </summary>
                        <div className="max-w-prose space-y-2 pb-3 pl-6">
                          <p>{t(HAZARD_NOW[h.key][1])}</p>
                          <p className="text-text-muted">{t(h.limits)}</p>
                          <p className="text-text-muted">{t('Responsible: {0}', [t(h.authority)])}</p>
                          {h.analysis.length > 0 && (
                            <ul className="list-disc pl-5 text-text-muted">
                              {h.analysis.map(a => (
                                <li key={a}>{t(a)}</li>
                              ))}
                            </ul>
                          )}
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              </section>
            )
          );
        })}
      </div>
      {may('intel.read') && <Overview />}
    </div>
  );
}
