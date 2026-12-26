import React from 'react';
import { nice, t, when } from '../lib/i18n';
import { AlertTriangle, CircleSlash, Clock, FlaskConical, ShieldCheck } from 'lucide-react';
import type { ListingState } from '../lib/useApi';

type State =
  | 'verified'
  | 'unverified'
  | 'stale'
  | 'conflicting'
  | 'quarantined'
  | 'unavailable'
  | 'simulated'
  | 'none on record';
const STYLE: Record<State, string> = {
  verified: 'text-safe border-safe/40',
  unverified: 'text-warning border-warning/40',
  stale: 'text-warning border-warning/40',
  conflicting: 'text-critical border-critical/40',
  quarantined: 'text-critical border-critical/40',
  unavailable: 'text-text-muted border-op-border',
  simulated: 'text-info border-info/50',
  'none on record': 'text-text-muted border-op-border',
};
export function StateBadge({ state }: { state: State }) {
  return (
    <span
      className={`inline-flex items-center gap-1 border px-1.5 py-0.5 text-xs font-semibold first-letter:uppercase ${STYLE[state]}`}
    >
      {state === 'verified' ? (
        <ShieldCheck size={11} aria-hidden />
      ) : state === 'simulated' ? (
        <FlaskConical size={11} aria-hidden />
      ) : state === 'unavailable' || state === 'none on record' ? (
        <CircleSlash size={11} aria-hidden />
      ) : (
        <AlertTriangle size={11} aria-hidden />
      )}
      {t(state)}
    </span>
  );
}

/** Source + timestamp line. Freshness is whatever the record itself declares; if it declares none we say "unknown", never "fresh". */
export function SourceLine({
  source,
  observedAt,
  expiresAt,
}: {
  source?: string | null;
  observedAt?: string | null;
  expiresAt?: string | null;
}) {
  const stale = expiresAt ? new Date(expiresAt) < new Date() : null;
  return (
    <p className="text-xs text-text-muted flex items-center gap-1">
      <Clock size={11} aria-hidden />
      {source ? t('Source: {0}', [source]) : t('Source: not recorded')} ·{' '}
      {observedAt ? t('observed {0}', [when(observedAt)]) : t('observation time unknown')} ·
      {stale === null
        ? t(' freshness unknown')
        : stale
          ? t(' STALE (past its own expiry)')
          : t(' within declared validity')}
    </p>
  );
}

const REASONS: Record<string, string> = {
  no_verified_records_loaded:
    'No verified records have been loaded for this data type. This is NOT a statement that conditions are normal or safe.',
  no_verified_facilities_loaded:
    'No verified facilities are loaded. Absence here does not mean none exist; ask local authorities or call 112.',
  no_official_alert_feed_is_connected:
    'No official alert feed is connected, so ResQNet cannot know whether a warning is active. Check IMD and TNSDMA.',
  no_human_verified_reports: 'No reports have been verified by an authorised human reviewer.',
  no_administrative_areas_loaded: 'Administrative boundaries have not been loaded yet.',
  no_reports_in_your_jurisdiction: 'No reports in your jurisdiction.',
  you_have_not_submitted_reports: 'You have not submitted any reports from this account.',
  open_data_off: 'Open weather sources are switched off on this server.',
  no_facilities_in_your_jurisdiction: 'No facilities in your jurisdiction.',
};
const reasonText = (r?: string) => (r && REASONS[r] ? t(REASONS[r]) : r ? nice(r) : t('No data.'));

/** Renders loading / unavailable / no-data explicitly. Missing data is never rendered as zero or "all clear". */
export function DataGate<T>({
  state,
  children,
  label,
}: {
  state: ListingState<T>;
  label: string;
  children: (rows: T[]) => React.ReactNode;
}) {
  const { loading, error, value } = state;
  if (loading)
    return (
      <div className="space-y-2.5">
        <p role="status" className="text-sm text-text-muted">
          {t('Loading {0}…', [label])}
        </p>
        {[100, 86, 94].map(w => (
          <div key={w} aria-hidden className="skeleton h-9" style={{ width: `${w}%` }} />
        ))}
      </div>
    );
  if (error)
    return (
      <div role="alert" className="border border-critical/40 p-3 text-sm">
        <StateBadge state="unavailable" />{' '}
        <span className="ml-2">
          {t('{0} unavailable: {1}. Nothing is shown in its place.', [label, error])}
        </span>
      </div>
    );
  if (!value || value.availability === 'unavailable')
    return (
      <div role="alert" className="border border-op-border p-3 text-sm">
        <StateBadge state="unavailable" />{' '}
        <span className="ml-2">
          {t('{0} unavailable ({1}). Nothing is shown in its place.', [label, reasonText(value?.reason)])}
        </span>
      </div>
    );
  if (value.availability === 'no_data' || value.data.length === 0)
    return (
      <div className="border border-op-border p-3 text-sm">
        <StateBadge state="none on record" /> <span className="ml-2">{reasonText(value.reason)}</span>
      </div>
    );
  return <>{children(value.data)}</>;
}

export function NonOfficialNotice({ text }: { text?: string }) {
  return (
    <p className="text-xs text-text-muted">
      {text
        ? t(text)
        : t(
            'ResQNet is an independent development project: not affiliated with or authorised by any government body, and it issues no official alerts. In an emergency call 112.',
          )}
    </p>
  );
}
