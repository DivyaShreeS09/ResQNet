import React, { useState } from 'react';
import { nice, t, when } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { go } from '../../lib/router';
import { useListing } from '../../lib/useApi';
import { DataGate } from '../../components/Provenance';
import { Record } from '../../components/Outlook';
import { AreaSelect, btn, field, Loading, Practice, primary, useAction } from '../../components/ui';
import { NEEDS, RECOVERY_NOTICE, RECOVERY_STATUS, REPAIRS } from '../../shared/recovery';
import type { Incident } from './IncidentsPanel';

interface Item {
  id: string;
  areaName: string;
  incidentId: string | null;
  incidentNumber: number | null;
  incidentTitle: string | null;
  createdAt: string;
  kind: 'need' | 'repair';
  category: string;
  title: string;
  place: string | null;
  quantity: number | null;
  unit: string | null;
  delivered: number;
  status: string;
  updatedAt: string;
  version: number;
  note: string | null;
}
/** What is still needed and what has to be put back, from the first request to the last delivery. */
export default function RecoveryPanel() {
  const { may } = useAuth(),
    l = useListing<Item>('/recovery'),
    inc = useListing<Incident>('/incidents'),
    from = new URLSearchParams(window.location.search).get('incident') ?? '',
    [adding, setAdding] = useState(Boolean(from)),
    [show, setShow] = useState('open');
  const rows = l.value?.data ?? [],
    left = (k: Item['kind']) => rows.filter(r => r.kind === k && r.status !== 'done').length,
    done = rows.filter(r => r.status === 'done').length,
    incidents = inc.value?.data ?? [],
    seen = rows.filter(r =>
      show === 'open' ? r.status !== 'done' : show === 'done' ? r.status === 'done' : true,
    );
  const steps: [string, React.ReactNode, string][] = [
    [t('Prepare'), t('Outlook, checklist and stock before anything happens'), '/app/prepare/ready'],
    [
      t('Respond'),
      inc.value ? (
        t('Open incidents: {0}', [incidents.filter(i => i.status !== 'closed').length])
      ) : inc.error ? (
        t('Not known')
      ) : (
        <Loading />
      ),
      '/app/respond/incidents',
    ],
    [
      t('Recover'),
      l.value ? (
        t('Needs open: {0}, repairs open: {1}, finished: {2}', [left('need'), left('repair'), done])
      ) : l.error ? (
        t('Not known')
      ) : (
        <Loading />
      ),
      '/app/recover/needs',
    ],
  ];
  return (
    <section aria-labelledby="rc-h" className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="rc-h" className="text-lg font-semibold">
          {t('Recovery')}
        </h2>
        {may('incidents.manage') && (
          <button className={`${primary} ml-auto`} onClick={() => setAdding(!adding)}>
            {adding ? t('Cancel') : t('Add a need or repair')}
          </button>
        )}
      </div>
      <ol className="grid gap-3 sm:grid-cols-3">
        {steps.map(([name, text, to], i) => (
          <li key={to}>
            <button className="panel h-full w-full p-3 text-left text-sm" onClick={() => go(to)}>
              <b className="block">
                {i + 1}. {name}
              </b>
              <span className="text-text-muted">{text}</span>
            </button>
          </li>
        ))}
      </ol>
      <p role="note" className="border border-warning/40 p-2 text-sm">
        {t(RECOVERY_NOTICE)}
      </p>
      {adding && (
        <RecoveryForm
          incidents={incidents}
          incident={from}
          onDone={() => {
            setAdding(false);
            void l.reload();
          }}
        />
      )}
      <label className="block text-sm">
        {t('Show')}{' '}
        <select value={show} onChange={e => setShow(e.target.value)}>
          <option value="open">{t('Open')}</option>
          <option value="done">{t('Finished')}</option>
          <option value="all">{t('All')}</option>
        </select>
      </label>
      <DataGate label={t('Recovery')} state={l.value ? { ...l, loading: false } : l}>
        {() =>
          seen.length ? (
            <ul className="grid gap-3 xl:grid-cols-2" data-testid="recovery-list">
              {seen.map(r => (
                <Row key={r.id} r={r} edit={may('incidents.manage')} reload={l.reload} />
              ))}
            </ul>
          ) : (
            <p className="text-sm">{t('Nothing matches this filter.')}</p>
          )
        }
      </DataGate>
      {rows.length > 0 && <Report rows={rows} />}
      <details className="panel p-4 text-sm">
        <summary className="cursor-pointer font-semibold">
          {t('Look back: forecast, picture and outcome')}
        </summary>
        <div className="mt-3 space-y-3">
          <p>
            {t(
              'Satellite pictures before and after show where water or bare ground may have changed. They show possible effects, never confirmed damage.',
            )}
          </p>
          <button className={btn} onClick={() => go('/app/maps/satellite')}>
            {t('Compare satellite pictures')}
          </button>
          <Record />
        </div>
      </details>
    </section>
  );
}

const DAY = 86_400_000;
/** The same records by event: how far each is, what is most behind, and what was written down on the way. */
function Report({ rows }: { rows: Item[] }) {
  const by = new Map<string, Item[]>();
  for (const r of rows) {
    const k = r.incidentNumber
      ? `#${r.incidentNumber} ${r.incidentTitle ?? ''}`
      : t('Not tied to an incident');
    by.set(k, [...(by.get(k) ?? []), r]);
  }
  const groups = [...by].map(([name, own]) => {
    const needs = own.filter(r => r.kind === 'need' && r.quantity),
      open = own.filter(r => r.status !== 'done'),
      behind = [...open].sort(
        (a, b) =>
          (a.quantity ? a.delivered / a.quantity : 1) - (b.quantity ? b.delivered / b.quantity : 1) ||
          a.createdAt.localeCompare(b.createdAt),
      )[0];
    return {
      name,
      areas: [...new Set(own.map(r => r.areaName))].join(', '),
      done: own.length - open.length,
      all: own.length,
      // each need counts the same, because litres and blankets cannot be added up
      share: needs.length
        ? Math.round(
            (100 * needs.reduce((a, r) => a + Math.min(1, r.delivered / r.quantity!), 0)) / needs.length,
          )
        : null,
      oldest: open.length
        ? Math.floor((Date.now() - Math.min(...open.map(r => Date.parse(r.createdAt)))) / DAY)
        : null,
      behind,
    };
  });
  const notes = rows.filter(r => r.note);
  return (
    <section className="panel space-y-3 p-4 text-sm" data-testid="recovery-report">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="font-semibold">{t('Recovery by event')}</h3>
        <button className={`${btn} ml-auto`} onClick={() => window.print()}>
          {t('Print')}
        </button>
      </div>
      <div
        className="overflow-x-auto"
        tabIndex={0}
        role="group"
        aria-label={t('Table, scrolls sideways or down')}
      >
        <table className="w-full min-w-[40rem] text-left">
          <thead>
            <tr>
              {['Event', 'Finished', 'Needs met', 'Longest open', 'Most behind'].map(h => (
                <th key={h} className="py-1 pr-3">
                  {t(h)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map(g => (
              <tr key={g.name} className="border-t border-op-border align-top">
                <td className="py-1.5 pr-3">
                  <b>{g.name}</b> <Practice />
                  <br />
                  <span className="text-xs text-text-muted">{g.areas}</span>
                </td>
                <td className="pr-3 tabular-nums">{t('{0} of {1}', [g.done, g.all])}</td>
                <td className="pr-3 tabular-nums">{g.share === null ? '–' : `${g.share}%`}</td>
                <td className="pr-3 tabular-nums">{g.oldest === null ? '–' : t('{0} days', [g.oldest])}</td>
                <td>{g.behind?.title ?? '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-text-muted">
        {t(
          '"Most behind" is the open need with the smallest part delivered, then the oldest record. It is a simple rule; people decide what comes first.',
        )}
      </p>
      <h3 className="font-semibold">{t('What was learned')}</h3>
      {notes.length ? (
        <ul className="list-disc space-y-1 pl-5">
          {notes.map(r => (
            <li key={r.id}>
              <b>{r.title}</b>: {r.note}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-text-muted">
          {t('No note was written yet. Notes added to a need or repair are collected here.')}
        </p>
      )}
    </section>
  );
}

function Row({ r, edit, reload }: { r: Item; edit: boolean; reload: () => unknown; key?: string }) {
  const [delivered, setDelivered] = useState(String(r.delivered)),
    [status, setStatus] = useState(r.status),
    [note, setNote] = useState(''),
    a = useAction(reload);
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    void a
      .run(
        () =>
          api(`/recovery/${r.id}`, {
            method: 'PATCH',
            body: {
              version: r.version,
              status,
              ...(r.kind === 'need' ? { delivered: Number(delivered) } : {}),
              ...(note.trim() ? { note: note.trim() } : {}),
            },
          }),
        t('Saved.'),
      )
      .then(ok => ok && setNote(''));
  };
  return (
    <li className="panel space-y-2 p-3 text-sm">
      <p>
        <b>{r.title}</b> <span className="text-text-muted">{nice(r.status)}</span> <Practice />
      </p>
      <p className="text-xs text-text-muted">
        {[
          nice(r.category),
          r.areaName,
          r.place,
          r.incidentNumber && t('incident {0}', [r.incidentNumber]),
          t('changed {0}', [when(r.updatedAt)]),
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {r.kind === 'need' && (
        <p>
          {t('Delivered {0} of {1} {2}', [r.delivered, r.quantity!, r.unit!])}
          {r.delivered < r.quantity! && `, ${t('still missing {0}', [r.quantity! - r.delivered])}`}
        </p>
      )}
      {r.note && <p>{r.note}</p>}
      {edit && (
        <form onSubmit={save} className="grid gap-2 sm:grid-cols-2">
          {r.kind === 'need' && (
            <label>
              {t('Delivered so far')}
              <input
                required
                type="number"
                min={0}
                className={field}
                value={delivered}
                onChange={e => setDelivered(e.target.value)}
              />
            </label>
          )}
          <label>
            {t('Status')}
            <select className={field} value={status} onChange={e => setStatus(e.target.value)}>
              {RECOVERY_STATUS.map(s => (
                <option key={s} value={s}>
                  {nice(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="sm:col-span-2">
            {t('Note')}
            <input maxLength={1000} className={field} value={note} onChange={e => setNote(e.target.value)} />
          </label>
          <div className="space-y-2 sm:col-span-2">
            <button disabled={a.busy} className={btn}>
              {t('Save')}
            </button>
            {a.note}
          </div>
        </form>
      )}
    </li>
  );
}

function RecoveryForm({
  incidents,
  incident,
  onDone,
}: {
  incidents: Incident[];
  incident: string;
  onDone: () => void;
}) {
  const [f, setF] = useState({
      kind: 'need',
      category: 'water',
      title: '',
      place: '',
      quantity: '',
      unit: '',
      incidentId: incident,
      areaId: '',
    }),
    a = useAction(),
    set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }),
    need = f.kind === 'need';
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const ok = await a.run(() =>
      api('/recovery', {
        method: 'POST',
        body: {
          kind: f.kind,
          category: f.category,
          title: f.title,
          place: f.place.trim() || undefined,
          ...(f.incidentId ? { incidentId: f.incidentId } : { areaId: f.areaId }),
          ...(need ? { quantity: Number(f.quantity), unit: f.unit } : {}),
        },
      }),
    );
    if (ok) onDone();
  };
  return (
    <form
      onSubmit={save}
      className="panel grid gap-3 p-3 sm:grid-cols-2"
      aria-label={t('Add a need or repair')}
    >
      <label className="text-sm">
        {t('What is it?')}
        <select
          className={field}
          value={f.kind}
          onChange={e =>
            setF({ ...f, kind: e.target.value, category: e.target.value === 'need' ? NEEDS[0] : REPAIRS[0] })
          }
        >
          <option value="need">{t('People need something')}</option>
          <option value="repair">{t('Something must be repaired')}</option>
        </select>
      </label>
      <label className="text-sm">
        {t('Type')}
        <select className={field} value={f.category} onChange={set('category')}>
          {(need ? NEEDS : REPAIRS).map(c => (
            <option key={c} value={c}>
              {nice(c)}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm sm:col-span-2">
        {t('Title')}
        <input required maxLength={160} className={field} value={f.title} onChange={set('title')} />
      </label>
      {need && (
        <>
          <label className="text-sm">
            {t('Amount needed')}
            <input
              required
              type="number"
              min={1}
              className={field}
              value={f.quantity}
              onChange={set('quantity')}
            />
          </label>
          <label className="text-sm">
            {t('Unit, for example litres or blankets')}
            <input required maxLength={30} className={field} value={f.unit} onChange={set('unit')} />
          </label>
        </>
      )}
      <label className="text-sm">
        {t('Incident (optional)')}
        <select className={field} value={f.incidentId} onChange={set('incidentId')}>
          <option value="">{t('None')}</option>
          {incidents.map(i => (
            <option key={i.id} value={i.id}>
              #{i.number} {i.title}
            </option>
          ))}
        </select>
      </label>
      {!f.incidentId && (
        <AreaSelect perm="incidents.manage" value={f.areaId} onChange={v => setF({ ...f, areaId: v })} />
      )}
      <label className="text-sm">
        {t('Place in words')}
        <input maxLength={300} className={field} value={f.place} onChange={set('place')} />
      </label>
      <div className="space-y-2 sm:col-span-2">
        <button disabled={a.busy} className={primary}>
          {t('Save')}
        </button>
        {a.note}
      </div>
    </form>
  );
}
