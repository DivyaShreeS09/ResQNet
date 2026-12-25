import React from 'react';
import { CloudOff, RefreshCw } from 'lucide-react';
import { t, when } from '../lib/i18n';
import { btn } from './ui';

export interface OpenReply<T> {
  data: T;
  stale: boolean;
  fetchedAt: string;
  direct?: boolean; // asked by this browser, because the source refused the server
  source: {
    name: string;
    kind: 'model' | 'satellite' | 'instrument' | 'alert' | 'map';
    licence: string;
    attribution: string;
    url: string;
    limits: string;
  };
}
const KIND = {
  model: 'Computer model, not a measurement',
  satellite: 'Satellite observation',
  instrument: 'Instrument record',
  alert: 'International estimate, not an official Indian warning',
  map: 'Volunteer map',
} as const;
/** Says where shown data comes from, what kind it is, when it was fetched and what it cannot tell. */
export function SourceNote({ r }: { r: OpenReply<unknown> }) {
  return (
    <div className="space-y-1 text-xs text-text-muted" data-testid="source-note">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={`border px-1.5 py-0.5 font-semibold ${r.source.kind === 'model' ? 'border-warning/60 text-warning' : 'border-brand/60 text-brand'}`}
        >
          {t(KIND[r.source.kind])}
        </span>
        {r.stale && (
          <span className="inline-flex items-center gap-1 border border-critical/60 px-1.5 py-0.5 font-semibold text-critical">
            <CloudOff size={11} aria-hidden />
            {t('Last known copy')}
          </span>
        )}
        <span>{t('Fetched {0}.', [when(r.fetchedAt)])}</span>
        {r.direct && (
          <span>
            {t(
              'Your browser asked Open-Meteo itself, because our server was refused. The place was rounded to about 5 km.',
            )}
          </span>
        )}
      </p>
      <p>
        {t(r.source.limits)}{' '}
        <a className="underline" href={r.source.url} target="_blank" rel="noreferrer">
          {r.source.attribution}
        </a>{' '}
        ({r.source.licence})
      </p>
    </div>
  );
}
/** Loading, or a specific reason with something useful to do next. */
export function Waiting({
  s,
  what,
  retry,
  children,
}: {
  s: { loading: boolean; error: string | null; value: unknown };
  what: string;
  retry?: () => void;
  children?: React.ReactNode;
}) {
  if (s.loading)
    return (
      <div role="status" className="space-y-2">
        <p className="text-sm text-text-muted">{t('Loading {0}…', [what])}</p>
        <div aria-hidden className="skeleton h-24" />
      </div>
    );
  if (!s.error && s.value) return null;
  return (
    <div role="alert" className="border border-warning/50 bg-warning/10 p-3 text-sm">
      <p>
        <b>{what}</b>: {s.error}
      </p>
      {children}
      {retry && (
        <button type="button" className={`${btn} mt-2`} onClick={retry}>
          <RefreshCw size={13} aria-hidden className="inline" /> {t('Try again')}
        </button>
      )}
    </div>
  );
}
/** Where official warnings are published. These are links; nothing is copied from them. */
const OFFICIAL = [
  { name: 'IMD Chennai: warnings and forecasts', url: 'https://mausam.imd.gov.in/chennai/' },
  {
    name: 'IMD: district warnings for India',
    url: 'https://mausam.imd.gov.in/imd_latest/contents/district-wise-warning.php',
  },
  { name: 'SACHET: official alerts (NDMA)', url: 'https://sachet.ndma.gov.in/' },
  { name: 'TNSDMA: Tamil Nadu disaster management', url: 'https://tnsdma.tn.gov.in/' },
  { name: 'INCOIS: tsunami, high waves and swell', url: 'https://incois.gov.in/' },
  { name: 'CWC: flood forecasts for rivers', url: 'https://ffs.india-water.gov.in/' },
] as const;
export const OfficialLinks = () => (
  <ul className="grid gap-2 text-sm sm:grid-cols-2">
    {OFFICIAL.map(o => (
      <li key={o.url}>
        <a
          className="flex min-h-10 items-center border border-op-border px-3 py-2 hover:border-brand"
          href={o.url}
          target="_blank"
          rel="noreferrer"
        >
          {t(o.name)}
          <span className="sr-only"> {t('(opens in a new tab)')}</span>
        </a>
      </li>
    ))}
  </ul>
);
