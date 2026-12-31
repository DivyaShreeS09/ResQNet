import { useState } from 'react';
import { CircleCheck, CircleHelp, MapPin, Phone, TriangleAlert } from 'lucide-react';
import { nice, t, useLang, when } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { go } from '../../lib/router';
import { Status, useGet, useListing } from '../../lib/useApi';
import { PlaceBar, usePlace } from '../../components/Place';
import { DataGate, StateBadge } from '../../components/Provenance';
import { btn, field, Practice, primary, useAction } from '../../components/ui';
import { emergencyLikely, metres, nameless, oneEach, type PlaceHit } from '../../shared/places';

type Supply = 'ok' | 'low' | 'out';
interface Services {
  food?: Supply;
  water?: Supply;
  medical?: Supply;
  power?: Supply;
  icuTotal?: number;
  icuFree?: number;
  trauma?: boolean;
}
interface Site {
  id: string;
  kind: string;
  name: string;
  lat: number | null;
  lng: number | null;
  verification: string;
  operationalStatus: string | null;
  capacityTotal: number | null;
  capacityAvailable: number | null;
  capacityAsOf: string | null;
  contactPhone?: string | null;
  services?: Services | null;
  servicesAsOf?: string | null;
}
const SUPPLY = { ok: 'Enough', low: 'Low', out: 'Run out' } as const,
  KEYS = { food: 'Food', water: 'Water', medical: 'Medical help', power: 'Power' } as const;
/** Places somebody has reported on come first. */
const known = (x: Site) => Number(x.capacityAvailable !== null) * 2 + Number(x.lat !== null);
/** The original shelter and hospital directories. Staff see and edit the full record; the public sees verified places only. */
export default function CarePanel({ kind }: { kind: 'shelter' | 'hospital' }) {
  const { may } = useAuth(),
    staff = may('facilities.read_detail'),
    write = may('facilities.write');
  const l = useListing<Site>(staff ? '/facility-admin' : `/facilities?kind=${kind}`);
  const a = useAction(l.reload);
  const [q, setQ] = useState(''),
    [n, setN] = useState(20);
  const care = kind === 'hospital',
    [place] = usePlace(),
    far = (x: Site) => (x.lat === null ? Infinity : metres(place.lat, place.lng, x.lat, x.lng!) / 1000);
  const mine = l.value
    ? {
        ...l,
        loading: false,
        value: {
          ...l.value,
          data: l.value.data
            .filter(x => x.kind === kind)
            .sort((a, b) => known(b) - known(a) || far(a) - far(b)),
        },
      }
    : l;
  return (
    <div className="space-y-4" data-testid={`care-${kind}`}>
      {care ? <Mapped /> : <PlaceBar />}
      <header className="flex flex-wrap items-center gap-4">
        <div className="grow basis-72">
          <h2 className="text-lg font-semibold">
            {care ? t('Hospitals with records checked by staff') : t('Relief centres on record')}
          </h2>
          <p className="text-sm text-text-muted">
            {care
              ? t('Beds and intensive care as staff last entered them, with the time. Call ahead.')
              : t(
                  'Free places, food, water, medical help and power, as staff last entered them. Call ahead.',
                )}{' '}
            {!staff && t('Only places checked by an administrator are shown.')}
          </p>
        </div>
        {write && (
          <button className={btn} onClick={() => go('/app/respond/centres')}>
            {t('Add a place')}
          </button>
        )}
      </header>
      {a.note}
      <DataGate label={care ? t('Hospitals') : t('Shelters')} state={mine}>
        {rows => {
          const hits = rows.filter(x => x.name.toLowerCase().includes(q.trim().toLowerCase()));
          return (
            <>
              {rows.length > 6 && (
                <label className="block text-sm">
                  {t('Find by name')}
                  <input className={`${field} max-w-md`} value={q} onChange={e => setQ(e.target.value)} />
                </label>
              )}
              <ul className="grid gap-4 xl:grid-cols-2">
                {hits.slice(0, n).map(x => (
                  <Card
                    key={x.id}
                    x={x}
                    km={far(x)}
                    care={care}
                    write={write}
                    busy={a.busy}
                    send={b => a.run(() => api(`/facility-admin/${x.id}`, { method: 'PATCH', body: b }))}
                  />
                ))}
              </ul>
              <p className="text-xs text-text-muted">
                {t('Showing {0} of {1}.', [Math.min(n, hits.length), hits.length])}{' '}
                {hits.length > n && (
                  <button className="underline" onClick={() => setN(n + 20)}>
                    {t('Show more')}
                  </button>
                )}
              </p>
            </>
          );
        }}
      </DataGate>
    </div>
  );
}
function Card({
  x,
  km,
  care,
  write,
  busy,
  send,
}: {
  x: Site;
  km: number;
  care: boolean;
  write: boolean;
  busy: boolean;
  send: (b: object) => Promise<boolean>;
  key?: string;
}) {
  const [edit, setEdit] = useState(false);
  const full =
      x.capacityTotal && x.capacityAvailable !== null
        ? Math.round(100 * (1 - x.capacityAvailable / x.capacityTotal))
        : null,
    s = x.services ?? {};
  const word =
    x.operationalStatus === 'closed'
      ? 'closed'
      : full === null
        ? null
        : full >= 100
          ? 'full'
          : full >= 85
            ? 'near capacity'
            : 'space available';
  const tone =
    word === 'full' || word === 'closed'
      ? 'border-critical text-critical'
      : word === 'near capacity'
        ? 'border-warning text-warning'
        : 'border-safe text-safe';
  return (
    <li className="panel space-y-4 p-5 text-sm">
      <div className="flex flex-wrap items-start gap-2">
        <div className="grow">
          <h3 className="text-base font-bold">
            {x.name} <Practice />
          </h3>
          <p className="mt-1 flex items-center gap-1.5 font-mono text-xs text-text-muted">
            <MapPin size={13} aria-hidden />
            {x.lat !== null
              ? `${x.lat.toFixed(4)}, ${x.lng!.toFixed(4)} · ${t('{0} km from your place in a straight line', [km.toFixed(1)])}`
              : t('No place on the map')}
          </p>
        </div>
        {word && <span className={`micro border px-2 py-0.5 ${tone}`}>{nice(word)}</span>}
        <StateBadge state={x.verification === 'verified' ? 'verified' : 'unverified'} />
      </div>
      <div>
        <p className="flex justify-between gap-3">
          <span>{care ? t('Beds in use') : t('Places in use')}</span>
          <b className="font-mono">
            {full === null
              ? t('Not reported')
              : `${x.capacityTotal! - x.capacityAvailable!} / ${x.capacityTotal} (${full}%)`}
          </b>
        </p>
        {full !== null && (
          <div aria-hidden className="mt-1.5 h-2 overflow-hidden rounded-full bg-surface-2">
            <div
              className={`h-full ${full >= 100 ? 'bg-critical' : full >= 85 ? 'bg-warning' : 'bg-brand'}`}
              style={{ width: `${full}%` }}
            />
          </div>
        )}
        {x.capacityAsOf && (
          <p className="mt-1 text-xs text-text-muted">{t('entered {0}', [when(x.capacityAsOf)])}</p>
        )}
      </div>
      {x.services !== undefined && (
        <dl className="grid grid-cols-2 gap-3 border-t border-op-border pt-3 sm:grid-cols-4">
          {care && (
            <>
              <div>
                <dt className="micro text-text-muted">{t('Free ICU beds')}</dt>
                <dd className={`font-mono font-bold ${s.icuFree === 0 ? 'text-critical' : ''}`}>
                  {s.icuTotal === undefined ? t('Not reported') : `${s.icuFree ?? '?'} / ${s.icuTotal}`}
                </dd>
              </div>
              <div>
                <dt className="micro text-text-muted">{t('Trauma centre')}</dt>
                <dd className="font-bold">
                  {s.trauma === undefined ? t('Not reported') : s.trauma ? t('Yes') : t('No')}
                </dd>
              </div>
            </>
          )}
          {(care ? (['power', 'water'] as const) : (['food', 'water', 'medical', 'power'] as const)).map(
            k => (
              <div key={k}>
                <dt className="micro text-text-muted">{t(KEYS[k])}</dt>
                <dd
                  className={`flex items-center gap-1 font-bold ${s[k] === 'out' ? 'text-critical' : s[k] === 'low' ? 'text-warning' : ''}`}
                >
                  {s[k] === 'ok' ? (
                    <CircleCheck size={14} aria-hidden className="text-safe" />
                  ) : s[k] ? (
                    <TriangleAlert size={14} aria-hidden />
                  ) : (
                    <CircleHelp size={14} aria-hidden className="text-text-muted" />
                  )}
                  {s[k] ? t(SUPPLY[s[k]!]) : t('Not reported')}
                </dd>
              </div>
            ),
          )}
        </dl>
      )}
      {x.servicesAsOf && (
        <p className="text-xs text-text-muted">{t('entered {0}', [when(x.servicesAsOf)])}</p>
      )}
      <div className="flex flex-wrap items-center gap-2 border-t border-op-border pt-3">
        {x.contactPhone && (
          <a className={btn} href={`tel:${x.contactPhone}`}>
            <Phone size={13} aria-hidden className="inline" /> {x.contactPhone}
          </a>
        )}
        {x.lat !== null && (
          <button className={btn} onClick={() => go(`/app/maps/map?at=${x.lat},${x.lng}`)}>
            {t('Show on map and plan a route')}
          </button>
        )}
        {write && (
          <button className={btn} aria-expanded={edit} onClick={() => setEdit(!edit)}>
            {t('Update this record')}
          </button>
        )}
      </div>
      {edit && (
        <Edit
          x={x}
          care={care}
          busy={busy}
          onSave={async b => {
            if (await send(b)) setEdit(false);
          }}
        />
      )}
    </li>
  );
}
function Edit({
  x,
  care,
  busy,
  onSave,
}: {
  x: Site;
  care: boolean;
  busy: boolean;
  onSave: (b: object) => void;
}) {
  const [total, setTotal] = useState(x.capacityTotal?.toString() ?? ''),
    [free, setFree] = useState(x.capacityAvailable?.toString() ?? ''),
    [st, setSt] = useState(x.operationalStatus ?? 'unknown'),
    [s, setS] = useState<Services>(x.services ?? {});
  const num = (v: string) => (v === '' ? undefined : Number(v));
  return (
    <form
      className="grid gap-3 border border-brand/50 bg-bg p-3 sm:grid-cols-3"
      onSubmit={e => {
        e.preventDefault();
        onSave({
          operationalStatus: ['open', 'closed', 'full'].includes(st) ? st : 'unknown',
          ...(total !== '' ? { capacityTotal: Number(total) } : {}),
          ...(free !== '' ? { capacityAvailable: Number(free) } : {}),
          ...(Object.values(s).some(v => v !== undefined) ? { services: s } : {}),
        });
      }}
    >
      <label className="text-xs">
        {care ? t('Total beds') : t('Total places')}
        <input
          type="number"
          min={0}
          className={field}
          value={total}
          onChange={e => setTotal(e.target.value)}
        />
      </label>
      <label className="text-xs">
        {care ? t('Free beds now') : t('Free places now')}
        <input
          type="number"
          min={0}
          max={num(total)}
          className={field}
          value={free}
          onChange={e => setFree(e.target.value)}
        />
      </label>
      <label className="text-xs">
        {t('Status')}
        <select className={field} value={st} onChange={e => setSt(e.target.value)}>
          {['open', 'closed', 'full', 'unknown'].map(k => (
            <option key={k} value={k}>
              {nice(k)}
            </option>
          ))}
        </select>
      </label>
      {(Object.keys(KEYS) as (keyof typeof KEYS)[]).map(k => (
        <label key={k} className="text-xs">
          {t(KEYS[k])}
          <select
            className={field}
            value={s[k] ?? ''}
            onChange={e => setS({ ...s, [k]: (e.target.value || undefined) as Supply })}
          >
            <option value="">{t('Not reported')}</option>
            {(Object.keys(SUPPLY) as Supply[]).map(v => (
              <option key={v} value={v}>
                {t(SUPPLY[v])}
              </option>
            ))}
          </select>
        </label>
      ))}
      {care && (
        <>
          <label className="text-xs">
            {t('ICU beds in total')}
            <input
              type="number"
              min={0}
              className={field}
              value={s.icuTotal ?? ''}
              onChange={e => setS({ ...s, icuTotal: num(e.target.value) })}
            />
          </label>
          <label className="text-xs">
            {t('Free ICU beds')}
            <input
              type="number"
              min={0}
              max={s.icuTotal}
              className={field}
              value={s.icuFree ?? ''}
              onChange={e => setS({ ...s, icuFree: num(e.target.value) })}
            />
          </label>
          <label className="text-xs">
            {t('Trauma centre')}
            <select
              className={field}
              value={s.trauma === undefined ? '' : String(s.trauma)}
              onChange={e =>
                setS({ ...s, trauma: e.target.value === '' ? undefined : e.target.value === 'true' })
              }
            >
              <option value="">{t('Not reported')}</option>
              <option value="true">{t('Yes')}</option>
              <option value="false">{t('No')}</option>
            </select>
          </label>
        </>
      )}
      <button className={`${primary} sm:col-span-3`} disabled={busy}>
        {t('Save')}
      </button>
    </form>
  );
}
const GROUPS = [
  [
    'emergency',
    'Marked as taking emergencies',
    'A volunteer marked it so on the map. Nobody has confirmed it. Call first.',
  ],
  [
    'public',
    'Government hospitals',
    'Most district and taluk hospitals take emergencies, but this list cannot confirm it.',
  ],
  ['general', 'Other hospitals', 'The map does not say whether they take emergencies.'],
  ['basic', 'Small centres: basic care', 'Primary health centres, clinics and nursing homes.'],
  [
    'special',
    'Special care only',
    'Eye, dental, cancer, children and similar. Probably not for an emergency.',
  ],
] as const;
/** Hospitals drawn by volunteers near the chosen place, sorted by what the map says about them. Capacity is never guessed. */
function Mapped() {
  const [place] = usePlace(),
    lang = useLang(),
    [km, setKm] = useState(10),
    [all, setAll] = useState<string[]>([]),
    s = useGet<{ data: PlaceHit[] }>(
      `/places/nearby?lat=${place.lat.toFixed(4)}&lng=${place.lng.toFixed(4)}&kind=hospital&km=${km}&limit=100`,
    ),
    rows = oneEach(s.value?.data ?? []),
    group = (h: PlaceHit) => h.care ?? (emergencyLikely(h.name) ? 'general' : 'special');
  return (
    <div className="space-y-4" data-testid="mapped-hospitals">
      <PlaceBar />
      <section aria-labelledby="mapped-h" className="panel space-y-4 p-5 text-sm">
        <div className="flex flex-wrap items-end gap-3">
          <div className="grow">
            <h2 id="mapped-h" className="text-base font-semibold">
              {t('Hospitals on the volunteer map near this place')}
            </h2>
            <p className="text-text-muted">
              {t('Added by volunteers, nearest first. Free beds are not known: call before you travel.')}
            </p>
          </div>
          <label>
            {t('Within')}{' '}
            <select value={km} onChange={e => setKm(+e.target.value)}>
              {[5, 10, 25, 50].map(k => (
                <option key={k} value={k}>
                  {k} km
                </option>
              ))}
            </select>
          </label>
        </div>
        {!s.value ? (
          <Status s={s} what={t('Hospitals')} />
        ) : !rows.length ? (
          <p>{t('No volunteer has mapped one within this distance. That does not mean there is none.')}</p>
        ) : (
          GROUPS.map(([k, name, about]) => {
            const own = rows.filter(h => group(h) === k);
            return (
              own.length > 0 && (
                <details key={k} open={k !== 'special' && k !== 'basic'}>
                  <summary className="cursor-pointer font-semibold">
                    {t(name)} ({own.length})
                  </summary>
                  <p className="mb-2 text-xs text-text-muted">{t(about)}</p>
                  <ul className="grid gap-x-6 sm:grid-cols-2 xl:grid-cols-3">
                    {(all.includes(k) ? own : own.slice(0, 5)).map(h => (
                      <li key={h.id} className="flex items-baseline gap-2 border-t border-op-border py-2">
                        <button
                          className="min-w-0 grow text-left underline underline-offset-2 wrap-anywhere"
                          onClick={() => go(`/app/maps/map?at=${h.lat},${h.lng}`)}
                        >
                          {nameless(h.name)
                            ? t('Hospital without a name on the map')
                            : (lang === 'ta' && h.nameTa) || h.name}
                        </button>
                        {h.phone && (
                          <a
                            className="shrink-0 text-xs underline"
                            href={`tel:${h.phone.split(/[;,]/)[0].replace(/[^\d+]/g, '')}`}
                          >
                            {t('Call')}
                            <span className="sr-only"> {h.name}</span>
                          </a>
                        )}
                        <span className="shrink-0 font-mono text-xs text-text-muted">
                          {(h.metres! / 1000).toFixed(1)} km
                        </span>
                      </li>
                    ))}
                  </ul>
                  {own.length > 5 && !all.includes(k) && (
                    <button className={`${btn} mt-1`} onClick={() => setAll([...all, k])}>
                      {t('Show all {0}', [own.length])}
                    </button>
                  )}
                </details>
              )
            );
          })
        )}
        {s.value?.data.length === 100 && (
          <p className="text-xs text-text-muted">{t('Only the nearest 100 are listed.')}</p>
        )}
      </section>
    </div>
  );
}
