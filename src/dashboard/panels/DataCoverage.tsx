import { useEffect, useState } from 'react';
import { nice, t, when } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { go } from '../../lib/router';
import { Status, useGet, useListing } from '../../lib/useApi';
import { StateBadge } from '../../components/Provenance';
import { LIBRARY } from '../../shared/library';
import { IN_LIBRARY, STATES, stateOfRegistered, twinOf, type State } from '../../shared/sources';

/** Plain-language labels. Official and supplementary sources are never visually merged. */
export const CLASS_LABEL: Record<string, string> = {
  official_observation: 'Official government observation',
  official_forecast: 'Official government forecast',
  official_warning: 'Official government warning',
  official_reference: 'Official government reference dataset',
  official_historical: 'Official historical record',
  agency_submission: 'Authorised agency submission',
  citizen_reported: 'Citizen-reported',
  third_party_observation: 'Third party - NOT a government source',
  third_party_modelled: 'Third-party model - NOT a government source',
};
const ACCESS: Record<string, string> = {
  unverified: 'Not verified',
  homepage_only: 'Website loads; no dataset verified',
  dataset_accessible: 'Dataset reachable',
  requires_credentials: 'Needs an API key',
  requires_approval: 'Needs approval',
  blocked: 'Blocked (site fails strict TLS or access)',
  retired: 'Retired',
};
export const LICENCE: Record<string, string> = {
  unknown: 'Licence unconfirmed',
  open_licence_confirmed: 'Open licence confirmed',
  restricted: 'Restricted',
  permission_required: 'Permission required',
  permission_granted: 'Permission granted',
};

export interface Src {
  id: string;
  organisation: string;
  name: string;
  classification: string;
  website?: string;
  access_status: string;
  access_verified_on?: string;
  licence: string;
  licence_note?: string;
  known_limitations?: string;
  enabled: boolean;
}
interface Evidence {
  slug: string;
  title: string;
  authority: string;
  landing_url: string;
  format?: string;
  temporal_class: string;
  licence: string;
  attribution?: string;
  record_count?: number | null;
  limitations?: string;
  access_verified: boolean;
  licence_checked: boolean;
  downloaded: boolean;
  schema_validated: boolean;
  quality_validated: boolean;
  imported: boolean;
  approved: boolean;
  approved_for: string[];
  blocked: boolean;
  rejected: boolean;
  publication_date?: string | null;
}
const TEMPORAL: Record<string, string> = {
  current_observation: 'Current observation',
  forecast: 'Forecast',
  warning: 'Warning',
  reference: 'Reference (not a live condition)',
  historical: 'Historical (not current conditions)',
};
const STAGE_KEYS: [keyof Evidence, string][] = [
  ['access_verified', 'Access'],
  ['licence_checked', 'Licence read'],
  ['downloaded', 'Downloaded'],
  ['schema_validated', 'Schema'],
  ['quality_validated', 'Quality'],
  ['imported', 'Imported'],
  ['approved', 'Approved'],
];
function Stages({ e }: { e: Evidence }) {
  return (
    <ul className="flex flex-wrap gap-1" aria-label={t('Acquisition stages for {0}', [e.title])}>
      {STAGE_KEYS.map(([k, label]) => {
        const on = e[k] === true;
        return (
          <li
            key={k}
            className={`border px-1.5 py-0.5 text-xs ${on ? 'border-op-border font-semibold' : 'border-dashed border-op-border/60 text-text-muted'}`}
          >
            {t(label)}: {on ? t('yes') : t('no')}
          </li>
        );
      })}
    </ul>
  );
}

interface Coverage {
  expectedDistricts: number;
  districtsKnown: number;
  districtsWithVerifiedBoundary: number;
  readinessNote: string;
  datasets: {
    key: string;
    name: string;
    recordType: string;
    organisation: string;
    verifiedRecords: number;
    totalRecords: number;
    latestObservedAt: string | null;
  }[];
  hazards: { hazard: string; datasets: number; withVerifiedRecords: number }[];
}

function useObject<T>(path: string) {
  const [s, set] = useState<{ loading: boolean; error: string | null; value: T | null }>({
    loading: true,
    error: null,
    value: null,
  });
  useEffect(() => {
    let live = true;
    api<T>(path).then(
      v => live && set({ loading: false, error: null, value: v }),
      e => live && set({ loading: false, error: (e as Error).message, value: null }),
    );
    return () => {
      live = false;
    };
  }, [path]);
  return s;
}

/** Reasons a registered source gives nothing here, in the order they are drawn. */
const WHY: State[] = ['permission', 'blocked', 'none', 'past'];
/** Public: is official data connected, if not why, and what is held instead. */
export function PublicCoverage() {
  const { config } = useAuth(),
    cov = useObject<Coverage>('/coverage'),
    evidence = useListing<Evidence>('/evidence'),
    reg = useListing<Src>('/sources'),
    live = useGet<{ data: { key: string }[] }>('/open/sources'),
    missing = (reg.value?.data ?? []).filter(r => !twinOf(r.name) && !IN_LIBRARY.test(r.name)),
    counts = WHY.map(k => ({
      k,
      n: missing.filter(r => stateOfRegistered(r.access_status, r.licence) === k).length,
    })).filter(x => x.n),
    most = Math.max(1, ...counts.map(x => x.n)),
    held = cov.value?.datasets.filter(d => d.verifiedRecords > 0) ?? [];
  return (
    <div className="space-y-5">
      <section className="panel space-y-4 border-l-4! border-l-warning! p-5">
        <div>
          <h2 className="text-xl font-semibold">
            {held.length
              ? t('{0} official Indian datasets are held here.', [held.length])
              : t('No official Indian government feed is connected.')}
          </h2>
          <p className="mt-1 max-w-prose text-sm">
            {t(
              'Warnings, rain and river gauges and dam reports must be read at the offices themselves. A gap here is not an all-clear.',
            )}
          </p>
        </div>
        <dl className="grid grid-cols-1 gap-4 text-sm sm:grid-cols-3">
          {(
            [
              [live.value?.data.length, 'open sources are read instead', '/app/data/health'],
              [
                LIBRARY.length,
                'datasets in the library, most of them of past events',
                '/app/data/health?part=library',
              ],
              [
                reg.value ? missing.length : undefined,
                'registered sources give no data yet',
                '/app/data/health?part=roadmap',
              ],
            ] as const
          ).map(([n, label, to]) => (
            <div key={label} className="flex flex-col-reverse justify-end gap-1">
              <dt>
                <button className="text-left underline underline-offset-2" onClick={() => go(to)}>
                  {t(label)}
                </button>
              </dt>
              <dd className="text-3xl font-semibold tabular-nums">{n ?? '…'}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="panel p-5" aria-labelledby="cv-why">
        <h2 id="cv-why" className="text-lg font-semibold">
          {t('What stands in the way')}
        </h2>
        {!reg.value ? (
          <Status s={reg} what={t('Source registry')} />
        ) : (
          <dl className="mt-3 space-y-4 text-sm" data-testid="why-missing">
            {counts.map(({ k, n }) => (
              <div key={k} className="grid gap-x-6 gap-y-1 md:grid-cols-[22rem_1fr]">
                <dt>
                  <b>{t(STATES[k][0])}</b>
                  <span className="block text-xs text-text-muted">{t(STATES[k][1])}</span>
                </dt>
                <dd className="flex items-center gap-2 tabular-nums">
                  <span
                    aria-hidden
                    className="h-4 rounded-r bg-brand"
                    style={{ width: `${(85 * n) / most}%` }}
                  />
                  <b>{n}</b>
                </dd>
              </div>
            ))}
          </dl>
        )}
      </section>
      <section className="panel space-y-2 p-5 text-sm" aria-labelledby="cv-c">
        <h2 id="cv-c" className="text-lg font-semibold">
          {t('District boundaries')}
        </h2>
        {!cov.value ? (
          <Status s={cov} what={t('District boundaries')} />
        ) : (
          <p data-testid="boundary-coverage">
            {config?.demo || config?.training
              ? t('The districts in this practice copy are made up. No official boundary is loaded.')
              : t('Districts with a verified official boundary: {0} of {1} expected.', [
                  cov.value.districtsWithVerifiedBoundary,
                  cov.value.expectedDistricts,
                ])}
          </p>
        )}
        {held.length > 0 && (
          <ul className="space-y-1">
            {held.map(d => (
              <li key={d.key}>
                {d.name} <span className="text-text-muted">({d.organisation})</span>:{' '}
                {t('{0} verified of {1} stored', [d.verifiedRecords, d.totalRecords])},{' '}
                {d.latestObservedAt
                  ? t('latest observation {0}', [when(d.latestObservedAt)])
                  : t('no observation time')}
              </li>
            ))}
          </ul>
        )}
      </section>
      {Boolean(evidence.value?.data.length) && (
        <section className="panel p-5" aria-labelledby="cv-e">
          <h2 id="cv-e" className="text-lg font-semibold">
            {t('Government files examined')}
          </h2>
          <p className="mb-3 max-w-prose text-sm text-text-muted">
            {t(
              'How far each file got. Downloaded does not mean checked, and checked does not mean approved.',
            )}
          </p>
          <ul className="divide-y divide-op-border" data-testid="dataset-evidence">
            {evidence.value!.data.map(e => (
              <li key={e.slug} className="space-y-1 py-3 text-sm">
                <b>{e.title}</b> <span className="text-text-muted">- {e.authority}</span>
                <div className="text-xs text-text-muted">
                  {t(TEMPORAL[e.temporal_class] ?? e.temporal_class)} · {t(LICENCE[e.licence] ?? e.licence)}
                  {e.record_count != null ? t(' · {0} records in the source file', [e.record_count]) : ''}
                  {e.publication_date ? t(' · published {0}', [String(e.publication_date).slice(0, 10)]) : ''}
                </div>
                <Stages e={e} />
                <p className="text-xs">
                  {e.approved
                    ? t('Approved for: {0}', [e.approved_for.join(', ')])
                    : t('Not approved for any use{0}{1}.', [
                        e.blocked ? t(' (blocked)') : '',
                        e.rejected ? t(' (kept as a reference document only)') : '',
                      ])}
                </p>
                {e.limitations ? <p className="text-xs text-text-muted">{e.limitations}</p> : null}
                <a
                  className="text-xs underline"
                  href={e.landing_url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {t('Official source')}
                </a>
                {e.attribution ? <span className="text-xs text-text-muted"> · {e.attribution}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

interface Health {
  source_id: string;
  organisation: string;
  name: string;
  enabled: boolean;
  access_status: string;
  licence: string;
  last_attempt_at: string | null;
  last_success_at: string | null;
  failures_in_last_20: number;
  last_status: string | null;
  last_error_class: string | null;
}
interface Detail extends Coverage {
  sources: Health[];
  quarantine: { open: number; total: number };
  openQualityIssues: { code: string; n: number }[];
  blockedSources: {
    organisation: string;
    name: string;
    accessStatus: string;
    licence: string;
    requiredApproval: string | null;
  }[];
}

/** Administrators: source health, quarantine and what still needs external approval. */
export function AdminDataQuality() {
  const d = useObject<Detail>('/admin/data/coverage');
  if (d.loading)
    return (
      <p role="status" className="text-sm text-text-muted">
        {t('Loading data quality…')}
      </p>
    );
  if (d.error || !d.value)
    return (
      <div role="alert" className="border border-critical/40 p-3 text-sm">
        <StateBadge state="unavailable" />{' '}
        <span className="ml-2">{t('Data-quality view unavailable: {0}.', [d.error])}</span>
      </div>
    );
  const v = d.value;
  const now = Date.now();
  return (
    <div className="space-y-4">
      <h2 className="text-lg font-semibold">{t('Data quality and source health')}</h2>
      <p className="text-sm">
        {t('Verified boundaries: {0} of {1} districts. Quarantine: {2} open of {3}.', [
          v.districtsWithVerifiedBoundary,
          v.expectedDistricts,
          v.quarantine.open,
          v.quarantine.total,
        ])}
      </p>
      <section aria-labelledby="dq-h">
        <h3 id="dq-h" className="mb-1 font-semibold">
          {t('Source health')}
        </h3>
        {!v.sources.some(s => s.enabled) && (
          <p className="text-sm">
            {t(
              'The {0} registered government and research sources are not read automatically. The open sources that answer live stand under Data sources.',
              [v.sources.length],
            )}
          </p>
        )}
        <details className="text-sm" open={v.sources.some(s => s.enabled)}>
          <summary className="cursor-pointer font-semibold">{t('Show all {0}', [v.sources.length])}</summary>
          <ul className="mt-2 space-y-1">
            {v.sources.map(s => {
              const state = !s.enabled ? 'unavailable' : s.last_success_at ? 'unverified' : 'unavailable';
              return (
                <li key={s.source_id} className="border border-op-border p-2">
                  <StateBadge state={state} /> <b>{s.organisation}</b> — {s.name}
                  <br />
                  <span className="text-xs text-text-muted">
                    {t('{0} · last attempt {1} · last success {2} · {3} failure(s) in last 20 runs{4}', [
                      s.enabled ? t('ingesting') : t('not ingesting (disabled)'),
                      s.last_attempt_at ? when(s.last_attempt_at) : t('never'),
                      s.last_success_at
                        ? t('{0} ({1} min ago)', [
                            when(s.last_success_at),
                            Math.round((now - Date.parse(s.last_success_at)) / 60000),
                          ])
                        : t('never'),
                      s.failures_in_last_20,
                      s.last_error_class ? t(' · last error: {0}', [s.last_error_class]) : '',
                    ])}
                  </span>
                </li>
              );
            })}
          </ul>
        </details>
      </section>
      <section aria-labelledby="dq-b">
        <h3 id="dq-b" className="mb-1 font-semibold">
          {t('Blocked or unapproved sources ({0})', [v.blockedSources.length])}
        </h3>
        <details>
          <summary className="cursor-pointer text-sm">{t('Show all {0}', [v.blockedSources.length])}</summary>
          <ul className="mt-2 space-y-1 text-xs">
            {v.blockedSources.map((s, i) => (
              <li key={i}>
                <b>{s.organisation}</b> — {s.name}: {t(ACCESS[s.accessStatus] ?? s.accessStatus)};{' '}
                {t(LICENCE[s.licence] ?? s.licence)}
                {s.requiredApproval ? t('. Needed: {0}', [nice(s.requiredApproval)]) : ''}
              </li>
            ))}
          </ul>
        </details>
      </section>
      <section aria-labelledby="dq-i">
        <h3 id="dq-i" className="mb-1 font-semibold">
          {t('Open data-quality issues')}
        </h3>
        {v.openQualityIssues.length ? (
          <ul className="text-sm">
            {v.openQualityIssues.map(i => (
              <li key={i.code}>
                {i.code}: {i.n}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-text-muted">
            {t(
              'None recorded. No file has been taken in through this check, so this says nothing about quality.',
            )}
          </p>
        )}
      </section>
      <section aria-labelledby="dq-h2">
        <h3 id="dq-h2" className="mb-1 font-semibold">
          {t('Hazards')}
        </h3>
        <ul className="text-sm">
          {v.hazards.length ? (
            v.hazards.map(h => (
              <li key={h.hazard}>
                {t('{0}: {1} of {2} dataset(s) have verified records', [
                  h.hazard,
                  h.withVerifiedRecords,
                  h.datasets,
                ])}
              </li>
            ))
          ) : (
            <li className="text-text-muted">{t('No hazard-tagged datasets are registered.')}</li>
          )}
        </ul>
      </section>
    </div>
  );
}
