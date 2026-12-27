import React, { useState } from 'react';
import { availableUnits } from '../../shared/resources';
import { nice, t, when } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useListing } from '../../lib/useApi';
import { DataGate, StateBadge } from '../../components/Provenance';
import { AreaSelect, btn, field, primary, useAction } from '../../components/ui';

interface Facility {
  id: string;
  kind: string;
  name: string;
  verification: string;
  operationalStatus: string | null;
  capacityTotal: number | null;
  capacityAvailable: number | null;
  capacityAsOf: string | null;
  contactPhone: string | null;
}
const KINDS = ['shelter', 'hospital', 'fire_station', 'police_station', 'other'];
const num = (s: string) => (s.trim() === '' ? undefined : Number(s));
const spot = (lat: string, lng: string) =>
  lat && lng ? { location: { lat: Number(lat), lng: Number(lng) } } : {};

export function FacilitiesPanel() {
  const { may } = useAuth();
  const l = useListing<Facility>('/facility-admin');
  const [add, setAdd] = useState(false);
  const [f, setF] = useState({
    kind: 'shelter',
    name: '',
    areaId: '',
    total: '',
    free: '',
    phone: '',
    lat: '',
    lng: '',
  });
  const a = useAction(l.reload);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  async function save(e: React.FormEvent) {
    e.preventDefault();
    const cap =
      f.total || f.free
        ? {
            capacityTotal: num(f.total),
            capacityAvailable: num(f.free),
            capacityAsOf: new Date().toISOString(),
          }
        : {};
    if (
      await a.run(
        () =>
          api('/facility-admin', {
            method: 'POST',
            body: {
              kind: f.kind,
              name: f.name,
              areaId: f.areaId,
              contactPhone: f.phone || undefined,
              ...cap,
              ...spot(f.lat, f.lng),
            },
          }),
        t('Added as unverified. The public cannot see it until an administrator verifies it.'),
      )
    ) {
      setAdd(false);
      setF({ ...f, name: '', total: '', free: '', phone: '' });
    }
  }
  return (
    <section aria-labelledby="fp" className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 id="fp" className="text-lg font-semibold">
          {t('Relief centres and facilities')}
        </h2>
        {may('facilities.write') && (
          <button className={`${primary} ml-auto`} onClick={() => setAdd(!add)}>
            {add ? t('Cancel') : t('Add')}
          </button>
        )}
      </div>
      <p className="text-sm text-text-muted">
        {t(
          'Entries stay unverified until an administrator checks them against a registered source. Occupancy is what staff last typed in, with the time.',
        )}
      </p>
      {add && (
        <form
          onSubmit={save}
          aria-label={t('Add facility')}
          className="grid gap-3 border border-op-border p-3 sm:grid-cols-2"
        >
          <label className="text-sm">
            {t('Name')}
            <input required maxLength={200} className={field} value={f.name} onChange={set('name')} />
          </label>
          <label className="text-sm">
            {t('Kind')}
            <select className={field} value={f.kind} onChange={set('kind')}>
              {KINDS.map(k => (
                <option key={k} value={k}>
                  {k === 'shelter' ? t('relief centre') : nice(k)}
                </option>
              ))}
            </select>
          </label>
          <AreaSelect perm="facilities.write" value={f.areaId} onChange={v => setF({ ...f, areaId: v })} />
          <label className="text-sm">
            {t('Phone (staff only)')}
            <input inputMode="tel" className={field} value={f.phone} onChange={set('phone')} />
          </label>
          <label className="text-sm">
            {t('Total places')}
            <input type="number" min={0} className={field} value={f.total} onChange={set('total')} />
          </label>
          <label className="text-sm">
            {t('Free places now')}
            <input type="number" min={0} className={field} value={f.free} onChange={set('free')} />
          </label>
          <label className="text-sm">
            {t('Latitude (optional)')}
            <input type="number" step="any" className={field} value={f.lat} onChange={set('lat')} />
          </label>
          <label className="text-sm">
            {t('Longitude (optional)')}
            <input type="number" step="any" className={field} value={f.lng} onChange={set('lng')} />
          </label>
          <button disabled={a.busy} className={`${primary} sm:col-span-2`}>
            {t('Save')}
          </button>
        </form>
      )}
      {a.note}
      <DataGate label={t('Facilities')} state={l.value ? { ...l, loading: false } : l}>
        {rows => (
          <ul className="space-y-2 text-sm" data-testid="facility-list">
            {rows.map(x => (
              <FacilityRow key={x.id} f={x} edit={may('facilities.write')} act={a.run} busy={a.busy} />
            ))}
          </ul>
        )}
      </DataGate>
    </section>
  );
}
function FacilityRow({
  f,
  edit,
  act,
  busy,
}: {
  f: Facility;
  edit: boolean;
  act: (f: () => Promise<unknown>, d?: string) => Promise<boolean>;
  busy: boolean;
  key?: string;
}) {
  const [free, setFree] = useState(f.capacityAvailable?.toString() ?? '');
  const send = (body: object) => act(() => api(`/facility-admin/${f.id}`, { method: 'PATCH', body }));
  const share =
    f.capacityTotal && f.capacityAvailable != null
      ? Math.round(100 * (1 - f.capacityAvailable / f.capacityTotal))
      : null;
  return (
    <li className="border border-op-border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <b>{f.name}</b>
        <span className="text-text-muted">{f.kind === 'shelter' ? t('relief centre') : nice(f.kind)}</span>
        <StateBadge state={f.verification === 'verified' ? 'verified' : 'unverified'} />
      </div>
      {share !== null && (
        <div aria-hidden className="my-1.5 h-2 max-w-sm overflow-hidden bg-surface-2">
          <div
            className={`h-full ${share >= 90 ? 'bg-critical' : share >= 70 ? 'bg-warning' : 'bg-brand'}`}
            style={{ width: `${share}%` }}
          />
        </div>
      )}
      <p>
        {t('{0} · status: {1}{2}', [
          f.capacityAvailable != null
            ? t('{0} of {1} places free{2}, entered {3}', [
                f.capacityAvailable,
                f.capacityTotal ?? '?',
                share != null ? t(' ({0}% full)', [share]) : '',
                f.capacityAsOf ? when(f.capacityAsOf) : t('at an unknown time'),
              ])
            : t('Occupancy not known'),
          nice(f.operationalStatus ?? 'unknown'),
          f.contactPhone ? ` · ${f.contactPhone}` : '',
        ])}
      </p>
      {edit && (
        <div className="mt-2 flex flex-wrap items-end gap-2">
          <label className="text-xs">
            {t('Free places')}
            <input
              type="number"
              min={0}
              value={free}
              onChange={e => setFree(e.target.value)}
              className="ml-1 w-24"
            />
          </label>
          <button
            disabled={busy || free === ''}
            className={btn}
            onClick={() => send({ capacityAvailable: Number(free) })}
          >
            {t('Update')}
          </button>
          <label className="text-xs">
            {t('Status')}{' '}
            <select
              disabled={busy}
              value={f.operationalStatus ?? 'unknown'}
              onChange={e => send({ operationalStatus: e.target.value })}
            >
              {['open', 'closed', 'full', 'unknown'].map(s => (
                <option key={s} value={s}>
                  {nice(s)}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
    </li>
  );
}

interface Resource {
  id: string;
  kind: string;
  label: string;
  status: string | null;
  statusAsOf: string | null;
  quantity: number;
  unit: string;
  allocated: number;
}
export function ResourcesPanel() {
  const { may } = useAuth();
  const l = useListing<Resource>('/resources');
  const [add, setAdd] = useState(false);
  const [f, setF] = useState({ kind: '', label: '', areaId: '', quantity: '1', unit: 'item' });
  const [edit, setEdit] = useState<Record<string, string>>({});
  const a = useAction(l.reload);
  const set = (k: string) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const write = may('resources.write');
  return (
    <section aria-labelledby="rp" className="space-y-3">
      <div className="flex items-center gap-3">
        <h2 id="rp" className="text-lg font-semibold">
          {t('Inventory')}
        </h2>
        {write && (
          <button className={`${primary} ml-auto`} onClick={() => setAdd(!add)}>
            {add ? t('Cancel') : t('Add')}
          </button>
        )}
      </div>
      <p className="text-sm text-text-muted">
        {t(
          'Stock entered by staff for your area. Set items aside from an incident; the same item cannot be promised twice.',
        )}
      </p>
      {add && (
        <form
          aria-label={t('Add resource')}
          className="grid gap-3 border border-op-border p-3 sm:grid-cols-2"
          onSubmit={async e => {
            e.preventDefault();
            if (
              await a.run(
                () => api('/resources', { method: 'POST', body: { ...f, quantity: Number(f.quantity) } }),
                t('Added.'),
              )
            ) {
              setAdd(false);
              setF({ ...f, label: '', quantity: '1' });
            }
          }}
        >
          <label className="text-sm">
            {t('Name')}
            <input required maxLength={200} className={field} value={f.label} onChange={set('label')} />
          </label>
          <label className="text-sm">
            {t('Kind')}
            <input
              required
              maxLength={60}
              className={field}
              value={f.kind}
              onChange={set('kind')}
              placeholder={t('boat, pump, food')}
            />
          </label>
          <label className="text-sm">
            {t('Quantity')}
            <input
              required
              type="number"
              min={0}
              className={field}
              value={f.quantity}
              onChange={set('quantity')}
            />
          </label>
          <label className="text-sm">
            {t('Unit')}
            <input required maxLength={30} className={field} value={f.unit} onChange={set('unit')} />
          </label>
          <AreaSelect perm="resources.write" value={f.areaId} onChange={v => setF({ ...f, areaId: v })} />
          <button disabled={a.busy} className={`${primary} self-end`}>
            {t('Save')}
          </button>
        </form>
      )}
      {a.note}
      <DataGate label={t('Resources')} state={l.value ? { ...l, loading: false } : l}>
        {rows => (
          <div
            tabIndex={0}
            role="group"
            aria-label={t('Table, scrolls sideways or down')}
            className="overflow-x-auto"
          >
            <table className="w-full text-left text-sm" data-testid="inventory">
              <thead>
                <tr>
                  <th className="p-2">{t('Name')}</th>
                  <th>{t('Kind')}</th>
                  <th className="text-right">{t('Total')}</th>
                  <th className="text-right">{t('Set aside')}</th>
                  <th className="pr-2 text-right">{t('Available')}</th>
                  {write && <th>{t('Change total')}</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.id} className="border-t border-op-border">
                    <td className="p-2">
                      {r.label}
                      {r.status ? <span className="text-text-muted"> ({nice(r.status)})</span> : ''}
                    </td>
                    <td>{r.kind}</td>
                    <td className="text-right tabular-nums">
                      {r.quantity.toLocaleString()} {r.unit}
                    </td>
                    <td className="text-right tabular-nums">{r.allocated.toLocaleString()}</td>
                    <td
                      className={`pr-2 text-right font-semibold tabular-nums ${availableUnits(r) === 0 ? 'text-warning' : ''}`}
                    >
                      {availableUnits(r).toLocaleString()}
                    </td>
                    {write && (
                      <td>
                        <input
                          aria-label={t('New total for {0}', [r.label])}
                          type="number"
                          min={0}
                          className="w-24"
                          value={edit[r.id] ?? ''}
                          onChange={e => setEdit({ ...edit, [r.id]: e.target.value })}
                        />{' '}
                        <button
                          disabled={a.busy || !edit[r.id]}
                          className={btn}
                          onClick={async () => {
                            if (
                              await a.run(() =>
                                api(`/resources/${r.id}`, {
                                  method: 'PATCH',
                                  body: { quantity: Number(edit[r.id]) },
                                }),
                              )
                            )
                              setEdit({ ...edit, [r.id]: '' });
                          }}
                        >
                          {t('Save')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </DataGate>
    </section>
  );
}

export function NotificationsPanel() {
  const { may } = useAuth();
  const l = useListing<any>('/notifications');
  const [f, setF] = useState({ title: '', body: '', areaId: '' });
  const [msg, setMsg] = useState<string | null>(null);
  async function send(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      const r = await api('/notifications', { method: 'POST', body: { ...f, channel: 'in_app' } });
      setMsg(t(r.message));
      setF({ ...f, title: '', body: '' });
      await l.reload();
    } catch (err) {
      setMsg((err as Error).message);
    }
  }
  return (
    <section aria-labelledby="np" className="space-y-3">
      <h2 id="np" className="text-lg font-semibold">
        {t('Notifications')}
      </h2>
      <p className="text-sm text-text-muted">
        {t(
          'These appear inside ResQNet only, for staff of the chosen area. SMS, push and cell broadcast are switched off: no authorised provider exists. They are not official government alerts.',
        )}
      </p>
      {may('notifications.send') && (
        <form onSubmit={send} className="max-w-lg space-y-2">
          <AreaSelect perm="notifications.send" value={f.areaId} onChange={v => setF({ ...f, areaId: v })} />
          <label className="block text-sm">
            {t('Title')}
            <input
              required
              maxLength={120}
              className={field}
              value={f.title}
              onChange={e => setF({ ...f, title: e.target.value })}
            />
          </label>
          <label className="block text-sm">
            {t('Message')}
            <textarea
              required
              maxLength={1000}
              rows={3}
              className={field}
              value={f.body}
              onChange={e => setF({ ...f, body: e.target.value })}
            />
          </label>
          <button className={primary}>{t('Post in ResQNet')}</button>
          {msg && (
            <p role="status" className="text-sm">
              {msg}
            </p>
          )}
        </form>
      )}
      <DataGate label={t('Notifications')} state={l}>
        {rows => (
          <ul className="space-y-1 text-sm">
            {rows.map((n: any) => (
              <li key={n.id} className="border border-op-border p-2">
                <b>{n.title}</b> <span className="text-text-muted">{when(n.createdAt)}</span>
                <p>{n.body}</p>
              </li>
            ))}
          </ul>
        )}
      </DataGate>
    </section>
  );
}
