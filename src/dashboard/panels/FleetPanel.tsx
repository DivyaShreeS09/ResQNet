import { useState } from 'react';
import { Fuel, Phone, RefreshCw, Users, Wrench } from 'lucide-react';
import { nice, t, when } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { useListing } from '../../lib/useApi';
import { DataGate } from '../../components/Provenance';
import { btn, field, primary, useAction } from '../../components/ui';
import { classOf, RESOURCE_CLASSES, type ResourceClass, availableUnits } from '../../shared/resources';
import type { Incident } from './IncidentsPanel';

interface Unit {
  id: string;
  kind: string;
  label: string;
  status: string | null;
  statusAsOf: string | null;
  quantity: number;
  unit: string;
  allocated: number;
  supplyPct: number | null;
  supplyAsOf: string | null;
  crew: number | null;
  equipment: string | null;
  contactPhone: string | null;
  details: Record<string, string>;
  setAsideFor: { number: number; title: string; quantity: number }[] | null;
}
const STATUS = ['available', 'deployed', 'en_route', 'maintenance'] as const,
  LOW = 40;
/** The original fleet directory. Every figure is what staff last typed in. */
export default function FleetPanel() {
  const { may } = useAuth(),
    write = may('resources.write');
  const l = useListing<Unit>('/resources'),
    incidents =
      useListing<Incident>(may('incidents.read') ? '/incidents' : null).value?.data.filter(
        i => i.status !== 'closed',
      ) ?? [];
  const a = useAction(l.reload);
  const [ask, setAsk] = useState(false);
  const rows = l.value?.data ?? [],
    known = rows.filter(r => r.supplyPct !== null),
    patch = (id: string, body: object) =>
      void a.run(() => api(`/resources/${id}`, { method: 'PATCH', body }));
  const stat = 'panel p-4';
  return (
    <div className="space-y-4" data-testid="fleet">
      <header className="flex flex-wrap items-center gap-4">
        <div className="grow basis-72">
          <p className="micro text-brand">{t('Fleet operations and supply command')}</p>
          <h2 className="text-lg font-semibold">{t('Emergency fleet directory')}</h2>
          <p className="text-sm text-text-muted">
            {t(
              'Boats, pumps, vehicles, teams and stores in your area, as staff last entered them. Nothing is tracked.',
            )}
          </p>
        </div>
        {write &&
          known.some(r => r.supplyPct! < 100) &&
          (ask ? (
            <p className="flex flex-wrap items-center gap-2 text-sm">
              {t('Record every unit as full?')}
              <button
                className={primary}
                disabled={a.busy}
                onClick={() =>
                  void a.run(async () => {
                    for (const r of known.filter(x => x.supplyPct! < 100))
                      await api(`/resources/${r.id}`, { method: 'PATCH', body: { supplyPct: 100 } });
                    setAsk(false);
                  }, t('All units are recorded as full.'))
                }
              >
                {t('Yes, all full')}
              </button>
              <button className={btn} onClick={() => setAsk(false)}>
                {t('Cancel')}
              </button>
            </p>
          ) : (
            <button className={btn} onClick={() => setAsk(true)}>
              <RefreshCw size={13} aria-hidden className="inline" /> {t('Refill all units')}
            </button>
          ))}
      </header>
      {l.value && (
        <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <div className={stat}>
            <dt className="micro text-text-muted">{t('Stock records')}</dt>
            <dd className="text-2xl font-bold">
              {rows.length}
              <span className="mt-1 block font-mono text-xs font-normal text-brand">
                {t('{0} with items set aside, {1} marked as deployed', [
                  rows.filter(r => r.allocated).length,
                  rows.filter(r => r.status === 'deployed' || r.status === 'en_route').length,
                ])}
              </span>
            </dd>
          </div>
          <div className={stat}>
            <dt className="micro text-text-muted">{t('Average supply level')}</dt>
            <dd className="font-mono text-2xl font-bold">
              {known.length
                ? `${Math.round(known.reduce((x, r) => x + r.supplyPct!, 0) / known.length)}%`
                : t('Not reported')}
              <span className="mt-1 block text-xs font-normal text-text-muted">
                {t('from {0} of {1} records', [known.length, rows.length])}
              </span>
            </dd>
          </div>
          <div className={stat}>
            <dt className="micro text-text-muted">{t('Records low on supply')}</dt>
            <dd
              className={`text-2xl font-bold ${known.some(r => r.supplyPct! < LOW) ? 'text-critical' : ''}`}
            >
              {known.filter(r => r.supplyPct! < LOW).length}
              <span className="mt-1 block font-mono text-xs font-normal text-text-muted">
                {t('below {0}%', [LOW])}
              </span>
            </dd>
          </div>
          <div className={stat}>
            <dt className="micro text-text-muted">{t('Crew on record')}</dt>
            <dd className="text-2xl font-bold">
              {rows.some(r => r.crew !== null)
                ? rows.reduce((x, r) => x + (r.crew ?? 0), 0)
                : t('Not reported')}
            </dd>
          </div>
        </dl>
      )}
      {a.note}
      <DataGate label={t('Resources')} state={l.value ? { ...l, loading: false } : l}>
        {rs => (
          <div className="space-y-6">
            {(Object.keys(RESOURCE_CLASSES) as ResourceClass[])
              .map(c => [c, rs.filter(r => classOf(r.kind) === c)] as const)
              .filter(x => x[1].length)
              .map(([c, own]) => (
                <section key={c} aria-label={t(RESOURCE_CLASSES[c].name)}>
                  <h3 className="mb-2 font-semibold">
                    {t(RESOURCE_CLASSES[c].name)} ({own.length})
                  </h3>
                  <ul className="grid gap-4 xl:grid-cols-2">
                    {own.map(r => (
                      <Card
                        key={r.id}
                        r={r}
                        write={write}
                        busy={a.busy}
                        patch={b => patch(r.id, b)}
                        incidents={write ? incidents : []}
                        assign={(id, n) =>
                          void a.run(
                            () =>
                              api(`/incidents/${id}/allocations`, {
                                method: 'POST',
                                body: { resourceId: r.id, quantity: n },
                              }),
                            t('Set aside. Nobody has been contacted.'),
                          )
                        }
                      />
                    ))}
                  </ul>
                </section>
              ))}
          </div>
        )}
      </DataGate>
    </div>
  );
}
function Card({
  r,
  write,
  busy,
  patch,
  incidents,
  assign,
}: {
  r: Unit;
  write: boolean;
  busy: boolean;
  patch: (b: object) => void;
  incidents: Incident[];
  assign: (incident: string, n: number) => void;
  key?: string;
}) {
  const [edit, setEdit] = useState(false),
    [f, setF] = useState({
      crew: r.crew?.toString() ?? '',
      equipment: r.equipment ?? '',
      phone: r.contactPhone ?? '',
    }),
    c = RESOURCE_CLASSES[classOf(r.kind)],
    [more, setMore] = useState<Record<string, string>>(r.details),
    [to, setTo] = useState(''),
    [n, setN] = useState(1);
  const free = availableUnits(r),
    p = r.supplyPct;
  const step = (d: number, label: string) => (
    <button
      className={btn}
      disabled={busy || p === null}
      onClick={() => patch({ supplyPct: Math.max(0, Math.min(100, p! + d)) })}
    >
      {label}
      <span className="sr-only"> {r.label}</span>
    </button>
  );
  return (
    <li className="panel space-y-4 p-5 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className="grow">
          <h4 className="text-base font-bold">{r.label}</h4>
          <p className="mt-0.5 text-xs text-text-muted">
            <span>{r.kind}</span> ·{' '}
            <span>
              {t('{0} of {1} {2} available to send', [
                free.toLocaleString(),
                r.quantity.toLocaleString(),
                r.unit,
              ])}
            </span>
          </p>
        </div>
        {write ? (
          <label>
            <span className="sr-only">{t('Status of {0}', [r.label])}</span>
            <select
              className="text-xs"
              disabled={busy}
              value={r.status ?? ''}
              onChange={e => patch({ status: e.target.value })}
            >
              {!STATUS.includes(r.status as never) && (
                <option value={r.status ?? ''}>{r.status ? nice(r.status) : t('Status not entered')}</option>
              )}
              {STATUS.map(x => (
                <option key={x} value={x}>
                  {nice(x)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          r.status && <span className="micro border border-op-border px-2 py-1">{nice(r.status)}</span>
        )}
      </div>
      {c.level && (
        <div className="border-t border-op-border pt-3">
          <p className="flex items-center gap-2">
            <Fuel size={15} aria-hidden className="text-brand" />
            <span className="micro grow text-text-muted">{t(c.level)}</span>
            <b
              className={`font-mono ${p === null ? 'text-text-muted' : p < LOW ? 'text-critical' : 'text-safe'}`}
            >
              {p === null ? t('Not reported') : `${p}%`}
            </b>
          </p>
          {p !== null && (
            <div aria-hidden className="mt-2 h-2.5 overflow-hidden rounded-full bg-surface-2">
              <div className={`h-full ${p < LOW ? 'bg-critical' : 'bg-safe'}`} style={{ width: `${p}%` }} />
            </div>
          )}
          {r.supplyAsOf && (
            <p className="mt-1 text-xs text-text-muted">{t('entered {0}', [when(r.supplyAsOf)])}</p>
          )}
          {write && (
            <div className="mt-3 flex flex-wrap items-center gap-1.5">
              <span className="micro text-text-muted">{t('Used')}</span>
              {step(-10, '−10%')}
              {step(-25, '−25%')}
              <span className="micro ml-auto text-text-muted">{t('Refilled')}</span>
              {step(25, '+25%')}
              <button className={btn} disabled={busy} onClick={() => patch({ supplyPct: 100 })}>
                {t('100% full')}
                <span className="sr-only"> {r.label}</span>
              </button>
            </div>
          )}
        </div>
      )}
      <dl className="grid gap-3 sm:grid-cols-2">
        {Object.entries(c.fields).map(([k, label]) => (
          <div key={k}>
            <dt className="micro text-text-muted">{t(label)}</dt>
            <dd className="font-bold">{r.details[k] || t('Not reported')}</dd>
          </div>
        ))}
        {c.crew && (
          <div>
            <dt className="micro flex items-center gap-1.5 text-text-muted">
              <Users size={13} aria-hidden className="text-brand" />
              {t('Crew size')}
            </dt>
            <dd className="font-mono font-bold">
              {r.crew === null ? t('Not reported') : t('{0} people', [r.crew])}
            </dd>
          </div>
        )}
        <div>
          <dt className="micro flex items-center gap-1.5 text-text-muted">
            <Phone size={13} aria-hidden className="text-brand" />
            {t('Contact')}
          </dt>
          <dd className="font-mono font-bold">
            {r.contactPhone ? (
              <a className="underline" href={`tel:${r.contactPhone}`}>
                {r.contactPhone}
              </a>
            ) : (
              t('Not reported')
            )}
          </dd>
        </div>
      </dl>
      {c.crew && (
        <div>
          <p className="micro mb-1.5 flex items-center gap-1.5 text-text-muted">
            <Wrench size={13} aria-hidden />
            {t('Assigned equipment')}
          </p>
          {r.equipment ? (
            <ul className="flex flex-wrap gap-1.5">
              {r.equipment
                .split(',')
                .map(x => x.trim())
                .filter(Boolean)
                .map((x, i) => (
                  <li key={i} className="border border-op-border bg-bg px-2 py-0.5 text-xs">
                    {x}
                  </li>
                ))}
            </ul>
          ) : (
            <p className="text-text-muted">{t('Not reported')}</p>
          )}
        </div>
      )}
      {r.setAsideFor && (
        <div>
          <p className="micro mb-1 text-text-muted">{t('Set aside for')}</p>
          <ul>
            {r.setAsideFor.map((x, i) => (
              <li key={i}>
                #{x.number} {x.title}:{' '}
                <b>
                  {x.quantity} {r.unit}
                </b>
              </li>
            ))}
          </ul>
        </div>
      )}
      {write && (
        <div className="flex flex-wrap items-end gap-2 border-t border-op-border pt-3">
          {free > 0 && incidents.length > 0 && (
            <form
              className="flex grow flex-wrap items-end gap-2"
              onSubmit={e => {
                e.preventDefault();
                assign(to, n);
              }}
            >
              <label className="grow text-xs">
                {t('Assign to incident')}
                <select required className={field} value={to} onChange={e => setTo(e.target.value)}>
                  <option value="">{t('Choose…')}</option>
                  {incidents.map(i => (
                    <option key={i.id} value={i.id}>
                      #{i.number} {i.title}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs">
                {t('Quantity')}
                <input
                  type="number"
                  min={1}
                  max={free}
                  required
                  className={`${field} w-20`}
                  value={n}
                  onChange={e => setN(Number(e.target.value))}
                />
              </label>
              <button className={btn} disabled={busy}>
                {t('Set aside')}
              </button>
            </form>
          )}
          <button className={btn} aria-expanded={edit} onClick={() => setEdit(!edit)}>
            {t('Edit details')}
          </button>
        </div>
      )}
      {edit && (
        <form
          className="grid gap-2 sm:grid-cols-2"
          onSubmit={e => {
            e.preventDefault();
            patch({
              ...(c.crew ? { ...(f.crew ? { crew: Number(f.crew) } : {}), equipment: f.equipment } : {}),
              details: Object.fromEntries(Object.keys(c.fields).map(k => [k, more[k] ?? ''])),
              ...(f.phone ? { contactPhone: f.phone } : {}),
            });
            setEdit(false);
          }}
        >
          {Object.entries(c.fields).map(([k, label]) => (
            <label key={k} className="text-xs">
              {t(label)}
              <input
                maxLength={120}
                className={field}
                value={more[k] ?? ''}
                onChange={e => setMore({ ...more, [k]: e.target.value })}
              />
            </label>
          ))}
          {c.crew && (
            <label className="text-xs">
              {t('Crew size')}
              <input
                type="number"
                min={0}
                max={10000}
                className={field}
                value={f.crew}
                onChange={e => setF({ ...f, crew: e.target.value })}
              />
            </label>
          )}
          <label className="text-xs">
            {t('Phone (staff only)')}
            <input
              inputMode="tel"
              className={field}
              value={f.phone}
              onChange={e => setF({ ...f, phone: e.target.value })}
            />
          </label>
          {c.crew && (
            <label className="text-xs sm:col-span-2">
              {t('Equipment, separated by commas')}
              <input
                maxLength={500}
                className={field}
                value={f.equipment}
                onChange={e => setF({ ...f, equipment: e.target.value })}
              />
            </label>
          )}
          <button className={btn} disabled={busy}>
            {t('Save')}
          </button>
        </form>
      )}
    </li>
  );
}
