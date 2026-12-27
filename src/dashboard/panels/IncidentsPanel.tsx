import React, { useRef, useState } from 'react';
import { availableUnits } from '../../shared/resources';
import { nice, t, when } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { go } from '../../lib/router';
import { useLive, useLiveState } from '../../lib/live';
import { useGet, useListing, Status } from '../../lib/useApi';
import { DataGate } from '../../components/Provenance';
import { AreaSelect, btn, field, Practice, primary, Priority, useAction } from '../../components/ui';
import { HAZARD_TYPES, INCIDENT_STATUS, NOT_DISPATCH, PRIORITIES } from '../../shared/incidents';

export interface Incident {
  id: string;
  number: number;
  areaId: string;
  areaName: string;
  title: string;
  hazardType: string;
  priority: string;
  status: string;
  lat: number | null;
  lng: number | null;
  locationText: string | null;
  assignedTo: string | null;
  assignedToMe: boolean;
  assigneeName: string | null;
  createdAt: string;
  updatedAt: string;
  closureNote: string | null;
  version: number;
  reportCount: number;
  activeAllocations: number;
}
interface Detail extends Incident {
  updates: { at: string; note: string | null; actor: string; change: Record<string, any> }[];
  reports: {
    id: string;
    description: string;
    status: string;
    severity: string;
    createdAt: string;
    duplicateOf: string | null;
  }[];
  allocations: {
    id: string;
    quantity: number;
    consumed: number | null;
    label: string;
    unit: string;
    allocatedAt: string;
    releasedAt: string | null;
  }[];
}
interface Stock {
  id: string;
  label: string;
  quantity: number;
  allocated: number;
  unit: string;
}

export default function IncidentsPanel() {
  const { may } = useAuth();
  const l = useListing<Incident>('/incidents');
  const [open, setOpen] = useState<string | null>(new URLSearchParams(window.location.search).get('id'));
  const [show, setShow] = useState('open');
  const [adding, setAdding] = useState(false);
  const live = useLiveState();
  const [tick, setTick] = useState(0);
  useLive(e => {
    if (e === 'connected' || e.startsWith('incident.')) {
      void l.reload();
      setTick(x => x + 1);
    }
  });
  const rows = l.value?.data ?? [];
  const match = (i: Incident) =>
    show === 'all' ||
    (show === 'closed'
      ? i.status === 'closed'
      : show === 'mine'
        ? i.assignedToMe && i.status !== 'closed'
        : show === 'unassigned'
          ? !i.assignedTo && i.status !== 'closed'
          : i.status !== 'closed');
  return (
    <section aria-labelledby="ip-h" className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        <h2 id="ip-h" className="text-lg font-semibold">
          {t('Incidents')}
        </h2>
        <span className="text-xs text-text-muted">
          {live === 'open'
            ? t('Updates arrive automatically.')
            : t('Automatic updates are not connected; reload to refresh.')}
        </span>
        {may('incidents.manage') && (
          <button className={`${primary} ml-auto`} onClick={() => setAdding(!adding)}>
            {adding ? t('Cancel') : t('New incident')}
          </button>
        )}
      </div>
      <p role="note" className="border border-warning/40 p-2 text-sm">
        {t(NOT_DISPATCH)}
      </p>
      {adding && (
        <IncidentForm
          onDone={id => {
            setAdding(false);
            setOpen(id);
            void l.reload();
          }}
        />
      )}
      <label className="block text-sm">
        {t('Show')}{' '}
        <select value={show} onChange={e => setShow(e.target.value)}>
          <option value="open">{t('Open')}</option>
          <option value="mine">{t('Assigned to me')}</option>
          <option value="unassigned">{t('Not assigned')}</option>
          <option value="closed">{t('Closed')}</option>
          <option value="all">{t('All')}</option>
        </select>
      </label>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <DataGate label={t('Incidents')} state={l.value ? { ...l, loading: false } : l}>
          {() =>
            !rows.some(match) ? (
              <p className="text-sm">{t('No incidents match this filter.')}</p>
            ) : (
              <ul className="space-y-2" data-testid="incident-list">
                {rows.filter(match).map(i => (
                  <li key={i.id}>
                    <button
                      aria-pressed={open === i.id}
                      onClick={() => setOpen(i.id)}
                      className={`w-full border p-3 text-left text-sm ${open === i.id ? 'border-brand bg-surface-2 shadow-[inset_4px_0_0_var(--color-brand)]' : 'border-op-border bg-surface hover:bg-surface-2'}`}
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <b>
                          #{i.number} {i.title} <Practice />
                        </b>
                        <Priority p={i.priority} />
                        <span className="text-text-muted">{nice(i.status)}</span>
                      </span>
                      <span className="mt-1 block text-xs text-text-muted">
                        {[
                          nice(i.hazardType),
                          i.areaName,
                          i.assigneeName ? t('assigned to {0}', [i.assigneeName]) : t('not assigned'),
                          i.reportCount === 1 ? t('1 report') : t('{0} reports', [i.reportCount]),
                          when(i.createdAt),
                        ].join(' · ')}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )
          }
        </DataGate>
        {open ? (
          <IncidentDetail key={open} id={open} tick={tick} onChange={l.reload} />
        ) : (
          rows.length > 0 && (
            <p className="hidden border border-dashed border-op-border p-6 text-sm text-text-muted xl:block">
              {t('Select an incident to see its reports, resources and history.')}
            </p>
          )
        )}
      </div>
    </section>
  );
}

/** Opens an incident, either directly or from a citizen report. */
export function IncidentForm({
  report,
  onDone,
}: {
  report?: {
    id: string;
    hazardType: string;
    severity: string;
    areaId: string | null;
    locationText: string | null;
  };
  onDone: (id: string) => void;
}) {
  const [f, setF] = useState({
    title: '',
    hazardType: report?.hazardType ?? 'flood',
    priority: report?.severity ?? 'medium',
    areaId: report?.areaId ?? '',
    locationText: '',
    lat: '',
    lng: '',
    note: '',
  });
  const a = useAction();
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    let id = '';
    if (
      await a.run(async () => {
        id = (
          await api('/incidents', {
            method: 'POST',
            body: {
              ...(report ? { reportId: report.id } : {}),
              title: f.title,
              hazardType: f.hazardType,
              priority: f.priority,
              areaId: f.areaId || undefined,
              locationText: f.locationText.trim() || undefined,
              note: f.note.trim() || undefined,
              ...(f.lat && f.lng ? { location: { lat: Number(f.lat), lng: Number(f.lng) } } : {}),
            },
          })
        ).id;
      })
    )
      onDone(id);
  }
  return (
    <form
      onSubmit={save}
      className="grid gap-3 border border-op-border p-3 sm:grid-cols-2"
      aria-label={t('New incident')}
    >
      <label className="text-sm sm:col-span-2">
        {t('Title')}
        <input required maxLength={160} className={field} value={f.title} onChange={set('title')} />
      </label>
      <label className="text-sm">
        {t('Type')}
        <select className={field} value={f.hazardType} onChange={set('hazardType')}>
          {HAZARD_TYPES.map(h => (
            <option key={h} value={h}>
              {nice(h)}
            </option>
          ))}
        </select>
      </label>
      <label className="text-sm">
        {t('Priority')}
        <select className={field} value={f.priority} onChange={set('priority')}>
          {PRIORITIES.map(p => (
            <option key={p} value={p}>
              {nice(p)}
            </option>
          ))}
        </select>
      </label>
      {!report?.areaId && (
        <AreaSelect
          perm="incidents.manage"
          value={f.areaId}
          onChange={v => setF({ ...f, areaId: v })}
          label={report ? t('Area (this report was not matched to one)') : t('Area')}
        />
      )}
      {!report && (
        <>
          <label className="text-sm">
            {t('Place in words')}
            <input maxLength={300} className={field} value={f.locationText} onChange={set('locationText')} />
          </label>
          <label className="text-sm">
            {t('Latitude (optional)')}
            <input
              type="number"
              step="any"
              min={6}
              max={37.5}
              className={field}
              value={f.lat}
              onChange={set('lat')}
            />
          </label>
          <label className="text-sm">
            {t('Longitude (optional)')}
            <input
              type="number"
              step="any"
              min={68}
              max={97.5}
              className={field}
              value={f.lng}
              onChange={set('lng')}
            />
          </label>
        </>
      )}
      <label className="text-sm sm:col-span-2">
        {t('First note (optional)')}
        <input maxLength={1000} className={field} value={f.note} onChange={set('note')} />
      </label>
      <div className="sm:col-span-2 space-y-2">
        <button disabled={a.busy} className={primary}>
          {t('Open incident')}
        </button>
        {a.note}
      </div>
    </form>
  );
}

const describe = (c: Record<string, any>) =>
  [
    c.opened && t('opened the incident'),
    c.status && t('status: {0}', [nice(c.status)]),
    c.priority && !c.opened && t('priority: {0}', [nice(c.priority)]),
    c.title && t('title: {0}', [c.title]),
    c.assignedTo !== undefined &&
      (c.assignedTo ? t('assigned to {0}', [c.assignedTo]) : t('assignment removed')),
    c.reportId && t('linked a citizen report'),
    c.allocated && t('allocated {0}', [c.allocated]),
    c.returned !== undefined && t('ended an allocation: {0} returned, {1} used up', [c.returned, c.usedUp]),
  ]
    .filter(Boolean)
    .join('; ');
function IncidentDetail({
  id,
  tick,
  onChange,
}: {
  id: string;
  tick: number;
  onChange: () => unknown;
  key?: string;
}) {
  const { may, me } = useAuth();
  const [n, setN] = useState(0);
  const s = useGet<{ data: Detail }>(`/incidents/${id}?v=${n}-${tick}`);
  const kept = useRef<Detail | null>(null);
  if (s.value) kept.current = s.value.data;
  const i = kept.current; // keep the open incident on screen while it refreshes
  const people = useGet<{ data: { id: string; name: string; role: string }[] }>(
    i && may('incidents.manage') ? `/incidents/assignees?areaId=${i.areaId}` : null,
  );
  const [note, setNote] = useState('');
  const a = useAction(async () => {
    setN(x => x + 1);
    await onChange();
  });
  if (!i || s.error) return <Status s={s} what={t('this incident')} />;
  const change = (body: Record<string, unknown>, done?: string) =>
    a.run(async () => {
      await api(`/incidents/${id}`, {
        method: 'PATCH',
        body: { version: i.version, ...body, ...(note.trim() ? { note: note.trim() } : {}) },
      });
      setNote('');
    }, done);
  const edit = may('incidents.manage'),
    closed = i.status === 'closed';
  return (
    <article
      className="panel space-y-5 p-4 text-sm"
      data-testid="incident-detail"
      aria-label={t('Incident {0}', [i.number])}
    >
      <header>
        <h3 className="text-base font-semibold">
          #{i.number} {i.title} <Practice />
        </h3>
        <p className="text-text-muted">
          {nice(i.hazardType)} · {i.areaName} ·{' '}
          {i.locationText ??
            (i.lat != null ? `${i.lat.toFixed(4)}, ${i.lng!.toFixed(4)}` : t('no place given'))}
          {i.lat != null && (
            <>
              {' '}
              ·{' '}
              <button className="underline" onClick={() => go(`/app/maps/map?at=${i.lat},${i.lng}`)}>
                {t('show on map')}
              </button>
            </>
          )}
        </p>
        {edit && (
          <button className={`${btn} mt-2`} onClick={() => go(`/app/recover/needs?incident=${i.id}`)}>
            {t('Record what is still needed')}
          </button>
        )}
        {i.closureNote && (
          <p className="mt-1">
            <b>{t('Closed:')}</b> {i.closureNote}
          </p>
        )}
      </header>
      {edit && (
        <div className="grid gap-3 sm:grid-cols-3">
          <label>
            {t('Priority')}
            <select
              disabled={a.busy || closed}
              className={field}
              value={i.priority}
              onChange={e => change({ priority: e.target.value })}
            >
              {PRIORITIES.map(p => (
                <option key={p} value={p}>
                  {nice(p)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Assigned to')}
            <select
              disabled={a.busy || closed}
              className={field}
              value={i.assignedTo ?? ''}
              onChange={e => change({ assignedTo: e.target.value || null })}
            >
              <option value="">{t('Nobody')}</option>
              {people.value?.data.map(p => (
                <option key={p.id + p.role} value={p.id}>
                  {p.name}
                  {p.id === me?.id ? t(' (me)') : ''}, {nice(p.role)}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Status')}
            <select
              disabled={a.busy}
              className={field}
              value={i.status}
              onChange={e => change({ status: e.target.value })}
            >
              {INCIDENT_STATUS.map(x => (
                <option key={x} value={x} disabled={x === 'closed' && !note.trim() && !closed}>
                  {nice(x)}
                  {x === 'closed' && !note.trim() && !closed ? t(' (write a note first)') : ''}
                </option>
              ))}
            </select>
          </label>
          <div className="flex gap-2 sm:col-span-3">
            <label className="grow">
              {t('Note')}
              <input
                maxLength={1000}
                className={field}
                value={note}
                onChange={e => setNote(e.target.value)}
                placeholder={t('What changed, who was told, what was decided')}
              />
            </label>
            <button
              disabled={a.busy || !note.trim()}
              className={`${btn} self-end`}
              onClick={() => change({})}
            >
              {t('Add note')}
            </button>
          </div>
        </div>
      )}
      {a.note}
      <Allocations i={i} act={a.run} busy={a.busy} />
      <section>
        <h4 className="font-semibold">{t('Citizen reports ({0})', [i.reports.length])}</h4>
        {i.reports.length === 0 ? (
          <p className="text-text-muted">{t('None linked. Link one from the reports queue.')}</p>
        ) : (
          <ul className="list-disc pl-5">
            {i.reports.map(r => (
              <li key={r.id}>
                {r.description}{' '}
                <span className="text-text-muted">
                  ({nice(r.severity)}, {nice(r.status)}
                  {r.duplicateOf ? t(', duplicate') : ''}, {when(r.createdAt)})
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section>
        <h4 className="font-semibold">{t('History')}</h4>
        <ol className="space-y-1" data-testid="incident-history">
          {i.updates.map((u, k) => (
            <li key={k} className="border-l-2 border-op-border pl-2">
              <span className="text-text-muted">
                {when(u.at)}, {u.actor}:
              </span>{' '}
              {describe(u.change)}
              {describe(u.change) && u.note ? '. ' : ''}
              {u.note}
            </li>
          ))}
        </ol>
      </section>
    </article>
  );
}
function Allocations({
  i,
  act,
  busy,
}: {
  i: Detail;
  act: (f: () => Promise<unknown>, done?: string) => Promise<boolean>;
  busy: boolean;
}) {
  const { may } = useAuth();
  const write = may('resources.write');
  const stock = useListing<Stock>(write ? '/resources' : null, [i.allocations.length, i.updates.length]);
  const [r, setR] = useState('');
  const [q, setQ] = useState(1);
  const [used, setUsed] = useState<Record<string, number>>({});
  return (
    <section>
      <h4 className="font-semibold">{t('Resources set aside')}</h4>
      {i.allocations.length === 0 ? (
        <p className="text-text-muted">{t('None.')}</p>
      ) : (
        <ul className="space-y-1">
          {i.allocations.map(x => (
            <li key={x.id} className="flex flex-wrap items-center gap-2">
              {x.quantity} {x.unit}, {x.label}{' '}
              {x.releasedAt ? (
                <span className="text-text-muted">
                  {t('(ended {0}; {1} used up)', [when(x.releasedAt), x.consumed])}
                </span>
              ) : (
                write && (
                  <>
                    <label className="flex items-center gap-1 text-xs">
                      {t('used up')}{' '}
                      <input
                        type="number"
                        min={0}
                        max={x.quantity}
                        value={used[x.id] ?? 0}
                        onChange={e => setUsed({ ...used, [x.id]: Number(e.target.value) })}
                        className="w-20"
                      />
                    </label>
                    <button
                      disabled={busy}
                      className={btn}
                      onClick={() =>
                        act(() =>
                          api(`/incidents/allocations/${x.id}/release`, {
                            method: 'POST',
                            body: { consumed: used[x.id] ?? 0 },
                          }),
                        )
                      }
                    >
                      {t('Return the rest')}
                    </button>
                  </>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      {write && i.status !== 'closed' && (
        <form
          className="mt-2 flex flex-wrap items-end gap-2"
          onSubmit={e => {
            e.preventDefault();
            void act(async () => {
              await api(`/incidents/${i.id}/allocations`, {
                method: 'POST',
                body: { resourceId: r, quantity: q },
              });
              await stock.reload();
              setQ(1);
            }, t('Set aside. Nobody has been contacted.'));
          }}
        >
          <label className="grow">
            {t('Resource')}
            <select required className={field} value={r} onChange={e => setR(e.target.value)}>
              <option value="">{t('Choose…')}</option>
              {stock.value?.data.map(x => (
                <option key={x.id} value={x.id} disabled={!availableUnits(x)}>
                  {t('{0}: {1} of {2} {3} available to send', [
                    x.label,
                    availableUnits(x),
                    x.quantity,
                    x.unit,
                  ])}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t('Quantity')}
            <input
              type="number"
              min={1}
              required
              className={`${field} w-24`}
              value={q}
              onChange={e => setQ(Number(e.target.value))}
            />
          </label>
          <button disabled={busy} className={btn}>
            {t('Set aside')}
          </button>
        </form>
      )}
    </section>
  );
}
