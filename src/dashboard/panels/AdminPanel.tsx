import React, { useState } from 'react';
import { nice, t, when } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useListing } from '../../lib/useApi';
import { DataGate } from '../../components/Provenance';

import { btn, field, primary, useAction, type Area } from '../../components/ui';

export function AuditPanel() {
  const l = useListing<any>('/admin/audit?limit=300');
  const [f, setF] = useState(''),
    [all, setAll] = useState(false);
  return (
    <section className="space-y-2">
      <h2 className="sr-only">{t('Audit history')}</h2>
      <p className="text-sm text-text-muted">
        {t(
          'The newest 300 entries. Entries cannot be edited or deleted, and each is chained to the one before.',
        )}
      </p>
      <label className="block max-w-sm text-sm">
        {t('Filter')}
        <input
          className={field}
          value={f}
          onChange={e => setF(e.target.value)}
          placeholder={t('incident, denied, a user id')}
        />
      </label>
      <DataGate label={t('Audit history')} state={l}>
        {rows => (
          <div
            tabIndex={0}
            role="group"
            aria-label={t('Table, scrolls sideways or down')}
            className="overflow-x-auto"
          >
            <table className="w-full text-left text-xs" data-testid="audit">
              <thead>
                <tr>
                  <th className="p-1">{t('Time')}</th>
                  <th>{t('Action')}</th>
                  <th>{t('Result')}</th>
                  <th>{t('Who')}</th>
                  <th>{t('On')}</th>
                  <th>{t('Details')}</th>
                </tr>
              </thead>
              <tbody>
                {rows
                  .filter((r: any) => JSON.stringify(r).toLowerCase().includes(f.toLowerCase()))
                  .slice(0, all || f ? undefined : 30)
                  .map((r: any) => (
                    <tr key={r.id} className="border-t border-op-border align-top">
                      <td className="whitespace-nowrap p-1">{when(r.at)}</td>
                      <td>{nice(r.action.replace(/\./g, ' '))}</td>
                      <td className={r.outcome === 'success' ? '' : 'text-warning'}>{nice(r.outcome)}</td>
                      <td className="mono">{r.actorId?.slice(0, 8) ?? t('no account')}</td>
                      <td>{r.targetType && nice(r.targetType)}</td>
                      <td className="break-all">
                        <details>
                          <summary className="cursor-pointer">{t('Show')}</summary>
                          {t('Record')}: {r.action} {r.targetId ?? ''}
                          {Object.entries(r.meta).map(([k, v]) => (
                            <div key={k}>
                              {nice(k)}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                            </div>
                          ))}
                        </details>
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
            {!all && !f && rows.length > 30 && (
              <button className={`${btn} mt-2`} onClick={() => setAll(true)}>
                {t('Show all {0}', [rows.length])}
              </button>
            )}
          </div>
        )}
      </DataGate>
    </section>
  );
}
/** An area can be named without a shape. Without a verified shape, no report is matched to it automatically. */
function Areas({
  l,
}: {
  l: ReturnType<typeof useListing<Area & { hasBoundary: boolean; verification: string }>>;
}) {
  const [f, setF] = useState({ level: 'state', name: '', parentId: '' });
  const a = useAction(l.reload),
    looking = useAuth().config?.demo;
  const LEVELS = ['state', 'district', 'taluk', 'urban_local_body', 'ward', 'village'];
  return (
    <section aria-labelledby="ad-r">
      <h3 id="ad-r" className="mb-1 font-semibold">
        {t('Areas')}
      </h3>
      <p className="mb-2 text-sm text-text-muted">
        {t(
          'An area added here has a name but no boundary. Citizen reports are matched to areas automatically only when a verified boundary exists; until then the state authority places them by hand.',
        )}
      </p>
      {!looking && (
        <form
          className="mb-2 grid max-w-3xl gap-2 sm:grid-cols-4"
          onSubmit={async e => {
            e.preventDefault();
            if (
              await a.run(
                () =>
                  api('/admin/areas', {
                    method: 'POST',
                    body: { level: f.level, name: f.name, ...(f.parentId ? { parentId: f.parentId } : {}) },
                  }),
                t('Added.'),
              )
            )
              setF({ ...f, name: '' });
          }}
        >
          <label className="text-sm">
            {t('Level')}
            <select className={field} value={f.level} onChange={e => setF({ ...f, level: e.target.value })}>
              {LEVELS.map(x => (
                <option key={x} value={x}>
                  {nice(x)}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            {t('Name')}
            <input
              required
              className={field}
              value={f.name}
              onChange={e => setF({ ...f, name: e.target.value })}
            />
          </label>
          <label className="text-sm">
            {t('Inside')}
            <select
              className={field}
              value={f.parentId}
              onChange={e => setF({ ...f, parentId: e.target.value })}
            >
              <option value="">{t('nothing')}</option>
              {l.value?.data.map(x => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <button disabled={a.busy} className={`${primary} self-end`}>
            {t('Add area')}
          </button>
        </form>
      )}
      {a.note}
      <DataGate label={t('Areas')} state={l}>
        {rows => (
          <ul className="text-sm">
            {rows.map(x => (
              <li key={x.id}>
                {x.name} ({nice(x.level)}):{' '}
                {x.hasBoundary ? t('boundary {0}', [nice(x.verification)]) : t('no boundary')}
              </li>
            ))}
          </ul>
        )}
      </DataGate>
    </section>
  );
}
export default function AdminPanel() {
  const looking = useAuth().config?.demo; // the server refuses every change in the public demonstration, so none is offered
  const users = useListing<any>('/admin/users');
  const asg = useListing<any>('/admin/assignments');
  const areas = useListing<Area & { hasBoundary: boolean; verification: string }>('/areas');
  const person = (id: string) => {
      const u = users.value?.data.find((x: any) => x.id === id);
      return u?.email ?? u?.displayName ?? t('Account {0}', [id.slice(0, 8)]);
    },
    areaName = (id: string) => areas.value?.data.find(x => x.id === id)?.name ?? `${id.slice(0, 8)}…`;
  const [f, setF] = useState({ userId: '', roleKey: 'emergency_responder', areaId: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [old, setOld] = useState(false);
  async function create(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    try {
      await api('/admin/assignments', {
        method: 'POST',
        body: {
          userId: f.userId,
          roleKey: f.roleKey,
          ...(f.areaId && f.roleKey !== 'system_admin' ? { areaId: f.areaId } : {}),
        },
      });
      setMsg(
        t(
          'Created as PENDING. A second administrator must independently verify the person before it grants anything.',
        ),
      );
      await asg.reload();
    } catch (x) {
      setMsg((x as Error).message);
    }
  }
  async function act(id: string, what: 'verify' | 'revoke') {
    setMsg(null);
    try {
      await api(`/admin/assignments/${id}/${what}`, {
        method: 'POST',
        body: what === 'verify' ? { verificationNote: note } : {},
      });
      await asg.reload();
    } catch (x) {
      setMsg((x as Error).message);
    }
  }
  async function deact(id: string) {
    try {
      await api(`/admin/users/${id}/deactivate`, { method: 'POST' });
      await users.reload();
    } catch (x) {
      setMsg((x as Error).message);
    }
  }
  return (
    <div className="space-y-5">
      <h2 className="text-lg font-semibold">{t('Administration')}</h2>
      <p className="text-sm text-text-muted">
        {t(
          'Official roles exist only when an administrator provisions them and a different administrator verifies the person out-of-band. Nobody can grant themselves access.',
        )}
      </p>
      {looking && (
        <p role="note" data-testid="read-only" className="border border-brand/50 bg-brand/5 p-3 text-sm">
          <b>{t('Only for looking.')}</b>{' '}
          {t(
            'In this demonstration nobody can change roles, accounts, areas or imported data, so those controls are left out.',
          )}
        </p>
      )}
      {msg && (
        <p role="status" className="border border-op-border p-2 text-sm">
          {msg}
        </p>
      )}
      {!looking && (
        <form onSubmit={create} className="grid max-w-2xl gap-2 sm:grid-cols-3">
          <select
            required
            className={field}
            value={f.userId}
            onChange={e => setF({ ...f, userId: e.target.value })}
            aria-label={t('Person')}
          >
            <option value="">{t('Choose a person…')}</option>
            {users.value?.data
              .filter((u: any) => u.status === 'active')
              .map((u: any) => (
                <option key={u.id} value={u.id}>
                  {u.email ?? u.id}
                </option>
              ))}
          </select>
          <select
            className={field}
            value={f.roleKey}
            onChange={e => setF({ ...f, roleKey: e.target.value })}
            aria-label={t('Role')}
          >
            {[
              'emergency_responder',
              'medical_personnel',
              'shelter_manager',
              'verified_volunteer',
              'ngo_coordinator',
              'local_authority',
              'district_authority',
              'state_authority',
              'research_analyst',
              'system_admin',
            ].map(r => (
              <option key={r} value={r}>
                {nice(r)}
              </option>
            ))}
          </select>
          <select
            className={field}
            value={f.areaId}
            onChange={e => setF({ ...f, areaId: e.target.value })}
            aria-label={t('Area')}
            required={f.roleKey !== 'system_admin'}
            disabled={f.roleKey === 'system_admin'}
          >
            <option value="">{t('Choose an area…')}</option>
            {areas.value?.data.map(x => (
              <option key={x.id} value={x.id}>
                {x.name} ({nice(x.level)})
              </option>
            ))}
          </select>
          <button className="rounded-md bg-brand px-3 py-2 text-sm font-semibold text-ink hover:brightness-110 sm:col-span-3">
            {t('Give the role (to be verified)')}
          </button>
        </form>
      )}
      <section aria-labelledby="ad-a">
        <h3 id="ad-a" className="mb-1 font-semibold">
          {t('Role assignments')}
        </h3>
        {!looking && (
          <input
            placeholder={t('Verification note (how identity was independently confirmed)')}
            className={`${field} mb-2 max-w-2xl`}
            value={note}
            onChange={e => setNote(e.target.value)}
            aria-label={t('Verification note')}
          />
        )}
        <label className="mb-2 flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={old} onChange={e => setOld(e.target.checked)} />
          {t('Show revoked roles and deactivated accounts')}
        </label>
        <DataGate label={t('Assignments')} state={asg}>
          {rows => (
            <ul className="space-y-1 text-sm">
              {rows
                .filter((a: any) => old || a.status !== 'revoked')
                .map((a: any) => (
                  <li key={a.id} className="border border-op-border p-2">
                    {person(a.userId)}: {nice(a.roleKey)}
                    {a.areaId ? `, ${areaName(a.areaId)}` : ''} — <b>{nice(a.status)}</b>
                    {!looking && a.status === 'pending' && (
                      <button className="ml-2 underline" onClick={() => act(a.id, 'verify')}>
                        {t('verify')}
                      </button>
                    )}
                    {!looking && a.status !== 'revoked' && (
                      <button className="ml-2 underline" onClick={() => act(a.id, 'revoke')}>
                        {t('revoke')}
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </DataGate>
      </section>
      <Areas l={areas} />
      <section aria-labelledby="ad-u">
        <h3 id="ad-u" className="mb-1 font-semibold">
          {t('Accounts')}
        </h3>
        <DataGate label={t('Accounts')} state={users}>
          {rows => (
            <ul className="space-y-1 text-sm">
              {rows
                .filter((u: any) => old || u.status === 'active')
                .map((u: any) => (
                  <li key={u.id} className="border border-op-border p-2">
                    {person(u.id)} — {nice(u.status)}{' '}
                    {!looking && u.status === 'active' && (
                      <button className="ml-2 underline" onClick={() => deact(u.id)}>
                        {t('deactivate')}
                      </button>
                    )}
                    {!looking && u.status !== 'active' && (
                      <button
                        className="ml-2 underline"
                        onClick={async () => {
                          try {
                            await api(`/admin/users/${u.id}/reactivate`, { method: 'POST' });
                            await users.reload();
                          } catch (x) {
                            setMsg((x as Error).message);
                          }
                        }}
                      >
                        {t('reactivate')}
                      </button>
                    )}
                  </li>
                ))}
            </ul>
          )}
        </DataGate>
      </section>
    </div>
  );
}
