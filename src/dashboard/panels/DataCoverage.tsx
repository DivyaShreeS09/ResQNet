import { useEffect, useState } from 'react';
import { t, when } from '../../lib/i18n';
import { useAuth } from '../../lib/auth';
import { api } from '../../lib/api';
import { useListing } from '../../lib/useApi';
import { DataGate, StateBadge } from '../../components/Provenance';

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

interface Src {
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

/** Public: what data ResQNet actually has, where it comes from, and what it does not have. */
export function PublicCoverage() {
  const { config } = useAuth();
  const cov = useObject<Coverage>('/coverage');
  const sources = useListing<Src>('/sources');
  const evidence = useListing<Evidence>('/evidence');
  return (
    <div className="space-y-5">
      <h2 className="text-lg font-semibold">{t('Data coverage and sources')}</h2>
      <p className="max-w-3xl text-sm text-text-muted">
        {t(
          'This page states what verified data ResQNet holds. Having a source listed here does not mean its data is loaded, current, or licensed for reuse. A district is not "ready" because its boundary exists.',
        )}
      </p>
      <section aria-labelledby="cv-c">
        <h3 id="cv-c" className="mb-1 font-semibold">
          {t('Geographic coverage')}
        </h3>
        {cov.loading ? (
          <p role="status" className="text-sm text-text-muted">
            {t('Loading coverage…')}
          </p>
        ) : cov.error || !cov.value ? (
          <div role="alert" className="border border-critical/40 p-3 text-sm">
            <StateBadge state="unavailable" />{' '}
            <span className="ml-2">{t('Coverage unavailable: {0}.', [cov.error])}</span>
          </div>
        ) : (
          <>
            <p className="text-sm" data-testid="boundary-coverage">
              <b>
                {config?.demo || config?.training
                  ? t('The districts in this practice copy are made up. No official boundary is loaded.')
                  : t('Districts with a verified official boundary: {0} of {1} expected.', [
                      cov.value.districtsWithVerifiedBoundary,
                      cov.value.expectedDistricts,
                    ])}
              </b>{' '}
              {t('Tamil Nadu has 38 districts; this is the target, not loaded data.')}
            </p>
            <p className="text-xs text-text-muted">{t(cov.value.readinessNote)}</p>
            <h4 className="mt-3 text-sm font-semibold">{t('Datasets with verified records')}</h4>
            {cov.value.datasets.length === 0 ? (
              <p className="text-sm text-text-muted">
                {t(
                  'No dataset definitions are registered, so no verified records exist. This is a gap, not an all-clear.',
                )}
              </p>
            ) : (
              <ul className="space-y-1 text-sm">
                {cov.value.datasets.map(d => (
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
          </>
        )}
      </section>
      <section aria-labelledby="cv-e">
        <h3 id="cv-e" className="mb-1 font-semibold">
          {t('Dataset evidence')}
        </h3>
        <p className="mb-2 max-w-3xl text-xs text-text-muted">
          {t(
            'Every dataset found, and exactly how far it got. Each stage is separate: a downloaded file is not a validated one, and a validated one is not approved for use.',
          )}
        </p>
        <DataGate label={t('Dataset evidence')} state={evidence}>
          {rows => (
            <ul className="space-y-3" data-testid="dataset-evidence">
              {rows.map(e => (
                <li key={e.slug} className="border border-op-border p-2 text-sm">
                  <b>{e.title}</b> <span className="text-text-muted">- {e.authority}</span>
                  <div className="text-xs text-text-muted">
                    {t(TEMPORAL[e.temporal_class] ?? e.temporal_class)} · {t(LICENCE[e.licence] ?? e.licence)}
                    {e.record_count != null ? t(' · {0} records in the source file', [e.record_count]) : ''}
                    {e.publication_date
                      ? t(' · published {0}', [String(e.publication_date).slice(0, 10)])
                      : ''}
                  </div>
                  <Stages e={e} />
                  {e.approved ? (
                    <p className="mt-1 text-xs">{t('Approved for: {0}', [e.approved_for.join(', ')])}</p>
                  ) : (
                    <p className="mt-1 text-xs">
                      <StateBadge state="unavailable" />{' '}
                      <span className="ml-1">
                        {t('Not approved for any use{0}{1}.', [
                          e.blocked ? t(' (blocked)') : '',
                          e.rejected ? t(' (kept as a reference document only)') : '',
                        ])}
                      </span>
                    </p>
                  )}
                  {e.limitations ? <p className="mt-1 text-xs text-text-muted">{e.limitations}</p> : null}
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
          )}
        </DataGate>
      </section>
      <section aria-labelledby="cv-s">
        <h3 id="cv-s" className="mb-1 font-semibold">
          {t('Source registry')}
        </h3>
        <DataGate label={t('Source registry')} state={sources}>
          {rows => (
            <div
              tabIndex={0}
              role="group"
              aria-label={t('Table, scrolls sideways or down')}
              className="overflow-x-auto"
            >
              <table className="w-full min-w-[40rem] text-left text-xs">
                <caption className="mb-1 text-left text-text-muted">
                  {t(
                    'Candidate official sources and what was actually verified. "Website loads" is not dataset availability.',
                  )}
                </caption>
                <thead>
                  <tr className="border-b border-op-border">
                    <th scope="col" className="py-1 pr-2">
                      {t('Source')}
                    </th>
                    <th scope="col" className="pr-2">
                      {t('Class')}
                    </th>
                    <th scope="col" className="pr-2">
                      {t('Access')}
                    </th>
                    <th scope="col" className="pr-2">
                      {t('Licence')}
                    </th>
                    <th scope="col">{t('Ingesting')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(s => (
                    <tr key={s.id} className="border-b border-op-border/50 align-top">
                      <td className="py-1 pr-2">
                        <b>{s.organisation}</b>
                        <br />
                        {s.name}
                        {s.access_verified_on ? (
                          <>
                            <br />
                            <span className="text-text-muted">
                              {t('checked {0}', [String(s.access_verified_on).slice(0, 10)])}
                            </span>
                          </>
                        ) : null}
                      </td>
                      <td className="pr-2">{t(CLASS_LABEL[s.classification] ?? s.classification)}</td>
                      <td className="pr-2">{t(ACCESS[s.access_status] ?? s.access_status)}</td>
                      <td className="pr-2">
                        {t(LICENCE[s.licence] ?? s.licence)}
                        {s.licence_note ? (
                          <>
                            <br />
                            <span className="text-text-muted">{s.licence_note}</span>
                          </>
                        ) : null}
                      </td>
                      <td>{s.enabled ? t('Enabled') : t('No (disabled)')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </DataGate>
      </section>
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
        <ul className="space-y-1 text-sm">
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
      </section>
      <section aria-labelledby="dq-b">
        <h3 id="dq-b" className="mb-1 font-semibold">
          {t('Blocked or unapproved sources ({0})', [v.blockedSources.length])}
        </h3>
        <ul className="space-y-1 text-xs">
          {v.blockedSources.map((s, i) => (
            <li key={i}>
              <b>{s.organisation}</b> — {s.name}: {t(ACCESS[s.accessStatus] ?? s.accessStatus)};{' '}
              {t(LICENCE[s.licence] ?? s.licence)}
              {s.requiredApproval ? t('. Needed: {0}', [s.requiredApproval]) : ''}
            </li>
          ))}
        </ul>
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
            {t('None recorded. (No data has been ingested, so this is not evidence of good quality.)')}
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
