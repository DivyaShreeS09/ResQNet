import { useSyncExternalStore, useState } from 'react';
import { MapPin } from 'lucide-react';
import { t, useLang } from '../lib/i18n';
import { DISTRICT, TOWNS } from '../shared/places';
import { STUDY } from '../shared/simulation';
import { addressText, HereButton, PlaceSearch, useAddress } from './PlaceFinder';
import { btn, field } from './ui';

export interface Spot {
  lat: number;
  lng: number;
  name: string;
}
const KEY = 'resqnet-place',
  RECENT = 'resqnet-places',
  EXAMPLE: Spot = { lat: TOWNS[0][1], lng: TOWNS[0][2], name: TOWNS[0][0] };
const read = (k: string) => {
  try {
    return JSON.parse(localStorage.getItem(k) ?? 'null');
  } catch {
    return null;
  }
};
const save = (k: string, x: unknown) => {
  try {
    localStorage.setItem(k, JSON.stringify(x));
  } catch {
    /* applies until reload */
  }
};
/** One place for the whole application, so that weather, maps, pictures and routes always speak of the same one. */
let now: { spot: Spot; chosen: boolean; recent: Spot[] };
const subs = new Set<() => void>(),
  put = (x: Partial<typeof now>) => {
    now = { ...now, ...x };
    subs.forEach(f => f());
  };
{
  const x = read(KEY),
    r = read(RECENT);
  now = {
    spot: x?.lat && x?.lng ? x : EXAMPLE,
    chosen: Boolean(x?.lat && x?.lng),
    recent: Array.isArray(r) ? r : [],
  };
}
/** A link such as /app/hazards/weather?at=11.0,77.0 opens that place without remembering it. */
const fromAddress = () => {
  if (!/weather|ready|satellite/.test(location.pathname)) return;
  const q = (new URLSearchParams(location.search).get('at') ?? '').split(',').map(Number);
  if (q[0] && q[1] && (q[0] !== now.spot.lat || q[1] !== now.spot.lng))
    put({ spot: { lat: q[0], lng: q[1], name: '' }, chosen: true });
};
fromAddress();
addEventListener('popstate', fromAddress);
/** A chosen town or search result is remembered on this device; a measured position is not. */
export const setPlace = (x: Spot, keep = true) => {
  const spot = { lat: x.lat, lng: x.lng, name: x.name };
  put({ spot, chosen: true });
  if (!keep) return;
  const recent = [spot, ...now.recent.filter(r => r.name !== spot.name)].slice(0, 5);
  put({ recent });
  save(KEY, spot);
  save(RECENT, recent);
};
export const placeState = () => now;
export const usePlaceState = () =>
  useSyncExternalStore(
    f => {
      subs.add(f);
      return () => {
        subs.delete(f);
      };
    },
    () => now,
  );
export const usePlace = () => [usePlaceState().spot, setPlace] as const;
export const placeName = (p: Spot) => (TOWNS.some(x => x[0] === p.name) ? t(p.name) : p.name);

/** The place picker of every page: any town, village, street, PIN code or coordinates in Tamil Nadu. */
export function PlaceBar() {
  const lang = useLang(),
    { spot: place, chosen, recent } = usePlaceState(),
    where = addressText(useAddress(place), lang),
    town = TOWNS.find(x => x[1] === place.lat && x[2] === place.lng)?.[0],
    [edit, setEdit] = useState(false),
    pick = (x: Spot, keep = true) => {
      setPlace(x, keep);
      setEdit(false);
    },
    asks = edit || !chosen, // the form is open until a place is chosen, then only on request
    others = recent.filter(r => r.name !== place.name).slice(0, 4);
  return (
    <section aria-label={t('Place')} className="panel space-y-3 p-4">
      <p className="flex flex-wrap items-baseline gap-x-2 text-sm" data-testid="place-now">
        <MapPin size={17} aria-hidden className="self-center text-brand" />
        <b className="text-lg">{town ? t(town) : place.name || where || t('Chosen point')}</b>
        {where && where !== place.name && <span className="text-text-muted">{where}</span>}
        {!chosen && (
          <span className="border border-warning/60 px-1.5 text-xs font-semibold text-warning">
            {t('Example place. Choose yours below.')}
          </span>
        )}
        {chosen && (
          <button className={`${btn} ml-auto`} aria-expanded={edit} onClick={() => setEdit(!edit)}>
            {t('Change place')}
          </button>
        )}
      </p>
      {asks && (
        <div className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_16rem_auto]">
          <PlaceSearch
            near={place}
            label={t('Search a town, village, street or PIN code in Tamil Nadu')}
            onPick={x => pick({ lat: x.lat, lng: x.lng, name: x.label })}
          />
          <label className="text-sm">
            {t('Or a district')}
            <select
              className={field}
              value={town ?? ''}
              onChange={e => {
                const x = TOWNS.find(q => q[0] === e.target.value);
                if (x) pick({ lat: x[1], lng: x[2], name: x[0] });
              }}
            >
              {!town && <option value="">{t('Choose…')}</option>}
              {TOWNS.map(([n]) => (
                <option key={n} value={n}>
                  {DISTRICT[n] ? `${t(DISTRICT[n])} (${t(n)})` : t(n)}
                </option>
              ))}
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <HereButton onHere={p => pick({ lat: p.lat, lng: p.lng, name: t('Your position') }, false)} />
          </div>
        </div>
      )}
      {asks && others.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
          {t('Recent:')}
          {others.map(r => (
            <button key={r.name} className={btn} onClick={() => pick(r)}>
              {placeName(r)}
            </button>
          ))}
        </p>
      )}
    </section>
  );
}

/** Pages that calculate with stored ground heights work only inside the area those heights cover, and say so. */
export function StudyPlace({
  at,
  onPick,
  examples,
  label = t('Place'),
}: {
  at: { lat: number; lng: number };
  onPick: (p: { lat: number; lng: number }) => void;
  examples: { name: string; lat: number; lng: number }[];
  label?: string;
}) {
  const [out, setOut] = useState(''),
    lang = useLang(),
    where = addressText(useAddress(at), lang);
  return (
    <div className="space-y-2 text-sm" data-testid="study-place">
      <p>
        {label}: <b>{where || `${at.lat.toFixed(4)}, ${at.lng.toFixed(4)}`}</b>
      </p>
      <PlaceSearch
        near={at}
        label={t('Search a place in the Chennai area')}
        onPick={x => {
          const inside = x.lat >= STUDY.s && x.lat <= STUDY.n && x.lng >= STUDY.w && x.lng <= STUDY.e;
          setOut(inside ? '' : x.label);
          if (inside) onPick({ lat: x.lat, lng: x.lng });
        }}
      />
      {out && (
        <p role="alert" className="border border-warning/60 bg-warning/10 p-2">
          {t('{0} is outside the area this model covers, so nothing was changed.', [out])}
        </p>
      )}
      <p className="flex flex-wrap items-center gap-2 text-xs text-text-muted">
        {t('Examples:')}
        {examples.map(p => (
          <button
            key={p.name}
            type="button"
            className={btn}
            onClick={() => {
              setOut('');
              onPick({ lat: p.lat, lng: p.lng });
            }}
          >
            {t(p.name)}
          </button>
        ))}
      </p>
      <p className="text-xs text-text-muted">
        {t(
          'This model covers Chennai and its surroundings only, because detailed ground heights are stored for that area alone.',
        )}
      </p>
    </div>
  );
}
