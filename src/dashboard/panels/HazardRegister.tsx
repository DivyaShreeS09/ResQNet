import {
  Activity,
  ChevronDown,
  CloudLightning,
  CloudRain,
  Factory,
  Flame,
  Layers,
  Mountain,
  Sprout,
  Sun,
  Tornado,
  Waves,
  Wind,
  type LucideIcon,
} from 'lucide-react';
import { t } from '../../lib/i18n';
import { go } from '../../lib/router';
import { useAuth } from '../../lib/auth';
import { HAZARD_NOW, HAZARDS, NOW } from '../../shared/hazards';
import { btn } from '../../components/ui';
import { Overview } from './IntelPanel';

type Now = keyof typeof NOW;
const TONE: Record<Now, string> = {
  tested: 'bg-safe',
  early: 'bg-warning',
  untested: 'bg-info',
  weak: 'bg-critical',
  watched: 'bg-text-muted',
  rule: 'bg-text-muted',
  none: 'bg-transparent border border-text-muted',
};
/** Days ahead for which something is given. 0 is the same day only. */
const AHEAD: Record<string, number> = {
  heatwave: 7,
  heavy_rain: 5,
  lightning: 3,
  forest_fire: 0,
  cyclone: 7,
  wind: 7,
  coastal_flood: 7,
  landslide: 3,
};
const ICON: Record<string, LucideIcon> = {
  heatwave: Sun,
  heavy_rain: CloudRain,
  lightning: CloudLightning,
  forest_fire: Flame,
  urban_fire: Flame,
  cyclone: Tornado,
  wind: Wind,
  drought: Sprout,
  earthquake: Activity,
  landslide: Mountain,
  industrial: Factory,
  compound: Layers,
};
const DAYS = [0, 1, 2, 3, 4, 5, 6, 7];
/** One row per hazard, for everybody: is it forecast here, how many days ahead, and how far it can be trusted. The same table feeds the start page. */
export default function HazardRegister() {
  const { may } = useAuth(),
    order = Object.keys(NOW) as Now[],
    rows = [...HAZARDS].sort(
      (a, b) => order.indexOf(HAZARD_NOW[a.key][0]) - order.indexOf(HAZARD_NOW[b.key][0]),
    );
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <p>{t('Nothing here replaces an official warning.')}</p>
        <button className={btn} onClick={() => go('/app/hazards/weather')}>
          {t('See the outlook for your place')}
        </button>
      </div>
      <ul className="flex flex-wrap gap-x-5 gap-y-2 text-sm" aria-label={t('What the colours mean')}>
        {order.map(k => (
          <li key={k} className="flex items-center gap-2">
            <span aria-hidden className={`h-3 w-3 rounded-sm ${TONE[k]}`} />
            {t(NOW[k][0])}
          </li>
        ))}
      </ul>
      <section className="panel px-4 sm:px-5" data-testid="hazard-grid" aria-label={t('Hazards')}>
        <p
          aria-hidden
          className="hidden grid-cols-[minmax(0,1fr)_15rem_13rem] gap-x-4 border-b border-op-border py-2 text-xs text-text-muted md:grid"
        >
          <span className="text-right">{t('Days ahead')}</span>
          <span className="grid grid-cols-8 gap-0.5 text-center">
            {DAYS.map(d => (
              <span key={d}>{d === 0 ? 0 : `+${d}`}</span>
            ))}
          </span>
          <span className="pl-5">{t('What you can expect here')}</span>
        </p>
        <ul className="divide-y divide-op-border">
          {rows.map(h => {
            const [now, about] = HAZARD_NOW[h.key],
              Icon = ICON[h.key] ?? Waves,
              ahead = AHEAD[h.key];
            return (
              <li key={h.key}>
                <details className="group text-sm">
                  <summary className="grid min-h-12 cursor-pointer list-none items-center gap-x-4 gap-y-1.5 py-2.5 md:grid-cols-[minmax(0,1fr)_15rem_13rem]">
                    <span className="flex items-center gap-2.5">
                      <Icon size={18} aria-hidden className="shrink-0 text-brand" />
                      <h2 className="font-semibold">{t(h.name)}</h2>
                    </span>
                    {ahead === undefined ? (
                      <span aria-hidden className="hidden border-t border-dashed border-op-border md:block" />
                    ) : (
                      <span
                        role="img"
                        aria-label={ahead ? t('Up to {0} days ahead', [ahead]) : t('Same day only')}
                        className="grid grid-cols-8 gap-0.5 max-md:ml-7"
                      >
                        {DAYS.map(d => (
                          <span
                            key={d}
                            className={`h-3 rounded-sm ${d <= ahead ? TONE[now] : 'bg-surface-2'}`}
                          />
                        ))}
                      </span>
                    )}
                    <span className="flex items-center justify-between gap-2 max-md:ml-7">
                      <span className="flex items-center gap-2">
                        <span aria-hidden className={`h-2.5 w-2.5 shrink-0 rounded-sm ${TONE[now]}`} />
                        {t(NOW[now][0])}
                      </span>
                      <ChevronDown
                        size={14}
                        aria-hidden
                        className="shrink-0 text-text-muted group-open:rotate-180"
                      />
                    </span>
                  </summary>
                  <div className="max-w-prose space-y-2 pb-4 pl-7">
                    <p>{t(about)}</p>
                    <p className="text-text-muted">{t(NOW[now][1])}</p>
                    <p className="text-text-muted">{t(h.limits)}</p>
                    <p>{t('Responsible: {0}', [t(h.authority)])}</p>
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
            );
          })}
        </ul>
      </section>
      {may('intel.read') && <Overview />}
    </div>
  );
}
