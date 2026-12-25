import React from 'react';
import { DatabaseZap, RefreshCw, Sigma } from 'lucide-react';
import L from 'leaflet';
import { nice, t, when } from '../lib/i18n';
import { useGet } from '../lib/useApi';
import { useDark } from '../lib/prefs';
import { mark } from '../lib/localMap';
import Chart from './Chart';
import LocalMap from './LocalMap';
import { Waiting } from './OpenSource';
import { btn, Head } from './ui';

interface H {
  key: string;
  name: string;
  kind: string;
  licence: string;
  url: string;
  everyMin: number;
  limits: string;
  lastSuccessAt: string | null;
  lastError: string | null;
  failures: number;
}
const KIND: Record<string, string> = {
  model: 'Computer model',
  satellite: 'Satellite',
  instrument: 'Instrument record',
  alert: 'International alert',
  map: 'Volunteer map',
};
/** Every outside source, when it last answered and how old its data may be. */
export function SourceHealth() {
  const [n, set] = React.useState(0),
    s = useGet<{ data: H[] }>(`/open/sources?v=${n}`);
  const state = (h: H) =>
    h.lastError
      ? ['bg-critical', t('Did not answer')]
      : !h.lastSuccessAt
        ? ['bg-text-muted', t('Not asked yet')]
        : Date.now() - Date.parse(h.lastSuccessAt) > h.everyMin * 3 * 60_000
          ? ['bg-warning', t('Older copy, refreshed when used')]
          : ['bg-safe', t('Working')];
  return (
    <section className="panel p-5" data-testid="source-health">
      <Head icon={DatabaseZap} title={t('Connected open sources')}>
        <button className={btn} onClick={() => set(n + 1)}>
          <RefreshCw size={13} aria-hidden className="inline" /> {t('Check again')}
        </button>
      </Head>
      {!s.value ? (
        <Waiting s={s} what={t('Source list')} />
      ) : (
        <div
          className="overflow-x-auto"
          tabIndex={0}
          role="group"
          aria-label={t('Table, scrolls sideways or down')}
        >
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                <th className="py-1.5 pr-3">{t('Source')}</th>
                <th className="pr-3">{t('Kind')}</th>
                <th className="pr-3">{t('State')}</th>
                <th className="pr-3">{t('Last answer')}</th>
                <th className="pr-3">{t('Refreshed every')}</th>
                <th>{t('Licence')}</th>
              </tr>
            </thead>
            <tbody>
              {s.value.data.map(h => {
                const [c, w] = state(h);
                return (
                  <tr key={h.key} className="border-t border-op-border align-top">
                    <td className="py-1.5 pr-3">
                      <a className="underline" href={h.url} target="_blank" rel="noreferrer">
                        {h.name}
                      </a>
                      <span className="block max-w-prose text-xs text-text-muted">{t(h.limits)}</span>
                    </td>
                    <td className="pr-3">{t(KIND[h.kind] ?? h.kind)}</td>
                    <td className="whitespace-nowrap pr-3">
                      <span aria-hidden className={`mr-1.5 inline-block h-2 w-2 rounded-full ${c}`} />
                      {w}
                    </td>
                    <td className="whitespace-nowrap pr-3">
                      {h.lastSuccessAt ? when(h.lastSuccessAt) : '–'}
                    </td>
                    <td className="whitespace-nowrap pr-3">
                      {h.everyMin < 60
                        ? t('{0} min', [h.everyMin])
                        : t('{0} h', [Math.round(h.everyMin / 60)])}
                    </td>
                    <td>{h.licence}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
interface F {
  total: { n: number; noPlace: number; onMap: number; repeats: number; linked: number; unread: number };
  kinds: { k: string; n: number }[];
  days: { day: string; n: number }[];
  groups: { n: number; lat: number; lng: number; kinds: string[]; newest: string }[];
}
/** What the citizen reports say together: how many, how complete, how often repeated and where they cluster. */
export function ReportFigures() {
  const s = useGet<{ data: F }>('/analysis/figures'),
    dark = useDark(),
    v = s.value?.data,
    pc = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : '–');
  return (
    <section className="panel space-y-5 p-5" data-testid="report-figures">
      <Head icon={Sigma} title={t('What the reports show together')} />
      {!v ? (
        <Waiting s={s} what={t('Citizen reports')} />
      ) : !v.total.n ? (
        <p className="text-sm">{t('No reports in your areas yet.')}</p>
      ) : (
        <>
          <dl className="grid gap-x-6 text-sm sm:grid-cols-3">
            {(
              [
                [t('Reports in your areas'), v.total.n],
                [t('Not read yet'), v.total.unread],
                [t('With a point on the map'), pc(v.total.onMap, v.total.n)],
                [t('With no place at all'), pc(v.total.noPlace, v.total.n)],
                [t('Marked as repeats'), pc(v.total.repeats, v.total.n)],
                [t('Joined to an incident'), pc(v.total.linked, v.total.n)],
              ] as const
            ).map(([k, x]) => (
              <div key={k} className="flex justify-between gap-3 border-t border-op-border py-2">
                <dt>{k}</dt>
                <dd className="font-mono font-semibold">{x}</dd>
              </div>
            ))}
          </dl>
          <div className="grid gap-6 xl:grid-cols-2">
            <Chart
              title={t('Reports each day, last 30 days')}
              unit={t('reports')}
              labels={v.days.map(d => d.day)}
              tick={(l, i) => (i % 7 === 0 ? l.slice(5) : null)}
              lines={[
                {
                  name: t('Reports'),
                  kind: 'bar',
                  colour: dark ? '#4f9bd9' : '#1d5f96',
                  values: v.days.map(d => d.n),
                },
              ]}
            />
            <div>
              <h3 className="mb-2 text-sm font-semibold">{t('By kind')}</h3>
              <ul className="space-y-1.5 text-sm">
                {v.kinds.map(k => (
                  <li key={k.k} className="grid grid-cols-[10rem_1fr_2.5rem] items-center gap-2">
                    <span>{nice(k.k)}</span>
                    <span
                      aria-hidden
                      className="h-2.5 rounded-r bg-brand"
                      style={{ width: `${(100 * k.n) / v.kinds[0].n}%` }}
                    />
                    <span className="text-right font-mono">{k.n}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <div>
            <h3 className="mb-2 text-sm font-semibold">{t('Groups of reports within 500 m')}</h3>
            {!v.groups.length ? (
              <p className="text-sm">{t('No two open reports are that close.')}</p>
            ) : (
              <LocalMap
                label={t('Groups of reports within 500 m')}
                photo={false}
                center={[v.groups[0].lat, v.groups[0].lng]}
                zoom={12}
                className="h-72"
                deps={[v]}
                draw={g =>
                  v.groups.forEach(x => {
                    const e = document.createElement('span');
                    e.textContent = `${t('{0} reports', [x.n])}: ${x.kinds.map(k => nice(k)).join(', ')}`;
                    L.circleMarker([x.lat, x.lng], {
                      radius: 6 + 3 * Math.sqrt(x.n),
                      color: '#0a1b2d',
                      weight: 2,
                      fillColor: mark(),
                      fillOpacity: 0.8,
                    })
                      .bindTooltip(e)
                      .addTo(g);
                  })
                }
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}
