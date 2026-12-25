import { useEffect, useState } from 'react';
import { nice, t, when } from '../../lib/i18n';
import { api, apiBlobUrl } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useGet, useListing, Status } from '../../lib/useApi';
import { DataGate, StateBadge } from '../../components/Provenance';
import { openStream } from '../../lib/live';
import { go } from '../../lib/router';
import { btn, useAction } from '../../components/ui';
import { IncidentForm } from './IncidentsPanel';

interface Rep {
  id: string;
  hazardType: string;
  severity: string;
  description: string;
  status: string;
  lat: number | null;
  lng: number | null;
  locationText: string | null;
  contactPhone: string | null;
  createdAt: string;
  duplicateOf: string | null;
  incidentId: string | null;
  areaId: string | null;
}
interface Case {
  updates: { status: string | null; note: string | null; at: string }[];
  photos: { id: string; bytes: number }[];
  similar: { id: string; description: string; status: string; createdAt: string; metresAway: number }[];
}

export function MyReports() {
  const l = useListing<Rep>('/reports/mine');
  return (
    <section aria-labelledby="mr">
      <h2 id="mr" className="mb-2 text-lg font-semibold">
        {t('My reports')}
      </h2>
      <DataGate label={t('Your reports')} state={l}>
        {rows => (
          <ul className="space-y-2">
            {rows.map(r => (
              <li key={r.id} className="border border-op-border p-3 text-sm">
                {t('{0}, status:', [nice(r.hazardType)])} <b>{nice(r.status)}</b>{' '}
                <span className="text-text-muted">· {when(r.createdAt)}</span>
                <p className="mt-1 text-text-muted">
                  {t('“Received” means stored by ResQNet only; it does not mean responders were notified.')}
                </p>
              </li>
            ))}
          </ul>
        )}
      </DataGate>
    </section>
  );
}

export function TriageQueue() {
  const { may, token } = useAuth();
  const l = useListing<Rep>('/reports');
  const [err, setErr] = useState<string | null>(null);
  const [live, setLive] = useState('connecting');
  const [open, setOpen] = useState<string | null>(null);
  const [filter, setFilter] = useState('open');
  useEffect(
    () =>
      openStream(
        '/events/private',
        token,
        e => {
          if (e === 'connected' || e === 'report.created') void l.reload();
        },
        setLive as any,
      ),
    [],
  ); // eslint-disable-line react-hooks/exhaustive-deps
  const mayTriage = may('reports.triage');
  const act = async (f: () => Promise<unknown>) => {
    setErr(null);
    try {
      await f();
      await l.reload();
    } catch (e) {
      setErr((e as Error).message);
    }
  };
  const shown = (r: Rep) =>
    filter === 'all' ||
    (filter === 'open'
      ? !['resolved', 'dismissed'].includes(r.status) && !r.duplicateOf
      : ['resolved', 'dismissed'].includes(r.status) || Boolean(r.duplicateOf));
  return (
    <section aria-labelledby="tq">
      <h2 id="tq" className="mb-1 text-lg font-semibold">
        {t('Reports in your jurisdiction')}
      </h2>
      <p className="mb-2 text-xs text-text-muted">
        {t(
          'Citizen reports are unverified until a person reviews them. Changing a status here does not send anyone. Automatic updates: {0}.',
          [live === 'open' ? t('connected') : t('not connected')],
        )}
      </p>
      <label className="mb-2 block text-sm">
        {t('Show')}{' '}
        <select value={filter} onChange={e => setFilter(e.target.value)} className="ml-1">
          <option value="open">{t('Open cases')}</option>
          <option value="closed">{t('Closed and duplicates')}</option>
          <option value="all">{t('All')}</option>
        </select>
      </label>
      {err && (
        <p role="alert" className="mb-2 text-sm text-critical">
          {err}
        </p>
      )}
      <DataGate label={t('Reports')} state={l.value ? { ...l, loading: false } : l}>
        {rows =>
          !rows.some(shown) ? (
            <p className="text-sm">{t('No reports match this filter.')}</p>
          ) : (
            <ul className="space-y-2">
              {rows.filter(shown).map(r => (
                <li key={r.id} className="border border-op-border p-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <b>{nice(r.hazardType)}</b>
                    <span>{t('reported severity: {0}', [nice(r.severity)])}</span>
                    <StateBadge state={r.status === 'verified' ? 'verified' : 'unverified'} />
                    <span className="text-text-muted">
                      {nice(r.status)}
                      {r.duplicateOf ? t(' · linked as a duplicate') : ''}
                      {r.areaId ? '' : t(' · not matched to an area')} · {when(r.createdAt)}
                    </span>
                  </div>
                  <p className="mt-1">{r.description}</p>
                  <p className="text-text-muted">
                    {r.lat != null ? `${r.lat.toFixed(5)}, ${r.lng!.toFixed(5)}` : r.locationText}{' '}
                    {r.contactPhone ? `· ☎ ${r.contactPhone}` : ''}
                  </p>
                  <button
                    className={`${btn} mt-2`}
                    aria-expanded={open === r.id}
                    onClick={() => setOpen(open === r.id ? null : r.id)}
                  >
                    {open === r.id ? t('Close case') : t('Open case')}
                  </button>
                  {open === r.id && <CaseView r={r} mayTriage={mayTriage} act={act} />}
                </li>
              ))}
            </ul>
          )
        }
      </DataGate>
    </section>
  );
}

function CaseView({
  r,
  mayTriage,
  act,
}: {
  r: Rep;
  mayTriage: boolean;
  act: (f: () => Promise<unknown>) => Promise<void>;
}) {
  const [n, setN] = useState(0);
  const c = useGet<Case>(`/reports/${r.id}/case?v=${n}`);
  const [note, setNote] = useState('');
  const run = (f: () => Promise<unknown>) => act(f).then(() => setN(x => x + 1));
  if (!c.value) return <Status s={c} what={t('this case')} />;
  return (
    <div className="mt-3 space-y-3 border-t border-op-border pt-3">
      <ToIncident r={r} go={run} />
      <Assist id={r.id} />
      {c.value.photos.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {c.value.photos.map(p => (
            <Photo key={p.id} path={`/reports/${r.id}/photos/${p.id}`} />
          ))}
        </div>
      )}
      <div>
        <h4 className="font-semibold">{t('History')}</h4>
        {c.value.updates.length === 0 ? (
          <p className="text-text-muted">{t('Nobody has reviewed this yet.')}</p>
        ) : (
          <ol className="list-decimal pl-5">
            {c.value.updates.map((u, i) => (
              <li key={i}>
                {when(u.at)}: {u.status ? nice(u.status) : ''}
                {u.note ? ` — ${u.note}` : ''}
              </li>
            ))}
          </ol>
        )}
      </div>
      <div>
        <h4 className="font-semibold">{t('Possibly the same incident')}</h4>
        <p className="text-xs text-text-muted">{t('Same type, within 500 m and 6 hours. You decide.')}</p>
        {c.value.similar.length === 0 ? (
          <p className="text-text-muted">{t('None found.')}</p>
        ) : (
          <ul className="space-y-1">
            {c.value.similar.map(s => (
              <li key={s.id}>
                {t('{0} m away, {1}: {2}', [s.metresAway, when(s.createdAt), s.description.slice(0, 160)])}{' '}
                {mayTriage && !r.duplicateOf && (
                  <button
                    className={btn}
                    onClick={() =>
                      run(() => api(`/reports/${r.id}/duplicate`, { method: 'POST', body: { of: s.id } }))
                    }
                  >
                    {t('Link this report to that one')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {r.duplicateOf && mayTriage && (
          <button
            className={btn}
            onClick={() =>
              run(() => api(`/reports/${r.id}/duplicate`, { method: 'POST', body: { of: null } }))
            }
          >
            {t('Remove the duplicate link')}
          </button>
        )}
      </div>
      {mayTriage && (
        <div>
          <label className="block">
            {t('Note for this case (internal)')}
            <input value={note} maxLength={1000} onChange={e => setNote(e.target.value)} className="w-full" />
          </label>
          <div className="mt-2 flex flex-wrap gap-2">
            {['under_review', 'verified', 'in_progress', 'resolved', 'dismissed'].map(s => (
              <button
                key={s}
                onClick={() =>
                  run(async () => {
                    await api(`/reports/${r.id}`, {
                      method: 'PATCH',
                      body: { status: s, ...(note.trim() ? { note: note.trim() } : {}) },
                    });
                    setNote('');
                  })
                }
                className={btn}
              >
                {nice(s)}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
interface Suggestion {
  model: string;
  suggestion: {
    suggestedHazardType: string;
    summaryForTriager: string;
    clarifyingQuestions: string[];
    uncertainty: string;
  };
}
/** Advice for the person reviewing: nothing is saved and the status never changes. */
function Assist({ id }: { id: string }) {
  const { may, config } = useAuth();
  const [s, setS] = useState<Suggestion | null>(null);
  const a = useAction();
  if (!may('ai.use') || !config || config.features.ai === 'none') return null;
  return (
    <div className="space-y-2">
      <button
        className={btn}
        disabled={a.busy}
        onClick={() => {
          setS(null);
          void a.run(async () =>
            setS(await api<Suggestion>(`/ai/report-assist/${id}`, { method: 'POST', body: {} })),
          );
        }}
      >
        {a.busy ? t('Reading the report…') : t('Ask AI to help review this report')}
      </button>
      {a.busy && <p role="status">{t('This can take a minute.')}</p>}
      {a.note}
      {s && (
        <div data-testid="report-assist" className="space-y-1 border border-op-border p-3">
          <p lang="en">{s.suggestion.summaryForTriager}</p>
          <p>{t('Possible type: {0}', [nice(s.suggestion.suggestedHazardType)])}</p>
          {s.suggestion.clarifyingQuestions.length > 0 && (
            <>
              <h4 className="font-semibold">{t('Questions to ask the reporter')}</h4>
              <ul lang="en" className="list-disc pl-5">
                {s.suggestion.clarifyingQuestions.map(q => (
                  <li key={q}>{q}</li>
                ))}
              </ul>
            </>
          )}
          <p className="text-text-muted">
            {t('Uncertain:')} <span lang="en">{s.suggestion.uncertainty}</span>
          </p>
          <p className="text-xs text-text-muted">
            {t(
              'AI draft by {0}. It has not checked whether the report is true and has changed nothing. You decide.',
              [s.model],
            )}
          </p>
        </div>
      )}
    </div>
  );
}
/** A report leads to an incident: open a new one or add it to one that is already open. */
function ToIncident({ r, go: act }: { r: Rep; go: (f: () => Promise<unknown>) => Promise<void> }) {
  const { may } = useAuth();
  const [form, setForm] = useState(false);
  const [to, setTo] = useState('');
  const open =
    useListing<{ id: string; number: number; title: string; status: string }>(
      may('incidents.manage') && !r.incidentId ? '/incidents' : null,
    ).value?.data.filter(i => i.status !== 'closed') ?? [];
  if (r.incidentId)
    return (
      <p>
        {t('Part of an incident.')}{' '}
        <button className="underline" onClick={() => go(`/app/operations/incidents?id=${r.incidentId}`)}>
          {t('Open it')}
        </button>
      </p>
    );
  if (!may('incidents.manage') || r.duplicateOf) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button className={btn} onClick={() => setForm(!form)}>
          {form ? t('Cancel') : t('Open an incident from this report')}
        </button>
        {open.length > 0 && (
          <>
            <label>
              {t('or add it to')}{' '}
              <select value={to} onChange={e => setTo(e.target.value)} className="max-w-64">
                <option value="">{t('choose…')}</option>
                {open.map(i => (
                  <option key={i.id} value={i.id}>
                    #{i.number} {i.title}
                  </option>
                ))}
              </select>
            </label>
            <button
              className={btn}
              disabled={!to}
              onClick={() =>
                void act(() => api(`/incidents/${to}/reports`, { method: 'POST', body: { reportId: r.id } }))
              }
            >
              {t('Add')}
            </button>
          </>
        )}
      </div>
      {form && <IncidentForm report={r} onDone={id => go(`/app/operations/incidents?id=${id}`)} />}
    </div>
  );
}
function Photo({ path }: { path: string; key?: string }) {
  const [u, setU] = useState<string | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    let url: string | null = null,
      live = true;
    apiBlobUrl(path).then(
      x => {
        url = x;
        if (live) setU(x);
        else URL.revokeObjectURL(x);
      },
      () => live && setErr(true),
    );
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [path]);
  return err ? (
    <span role="alert">{t('Photo unavailable')}</span>
  ) : u ? (
    <a href={u} target="_blank" rel="noreferrer">
      <img src={u} alt={t('Photo sent with the report')} className="h-32 border border-op-border" />
    </a>
  ) : (
    <span role="status">{t('Loading photo…')}</span>
  );
}
