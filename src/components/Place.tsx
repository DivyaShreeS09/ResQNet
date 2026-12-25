import { useState } from 'react';
import { t, useLang } from '../lib/i18n';
import { TOWNS } from '../shared/places';
import { addressText, HereButton, PlaceSearch, useAddress } from './PlaceFinder';
import { field } from './ui';

export interface Spot {
  lat: number;
  lng: number;
  name: string;
}
const KEY = 'resqnet-place';
const first = (): Spot => {
  const q = (new URLSearchParams(location.search).get('at') ?? '').split(',').map(Number);
  if (q[0] && q[1]) return { lat: q[0], lng: q[1], name: '' };
  try {
    const x = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (x?.lat && x?.lng) return x;
  } catch {
    /* start with Chennai */
  }
  return { lat: TOWNS[0][1], lng: TOWNS[0][2], name: TOWNS[0][0] };
};
/** The place a person is asking about. A chosen town or search result is remembered on this device; a measured position is not. */
export function usePlace() {
  const [p, set] = useState<Spot>(first);
  return [
    p,
    (x: Spot, keep = true) => {
      set(x);
      if (keep)
        try {
          localStorage.setItem(KEY, JSON.stringify(x));
        } catch {
          /* applies until reload */
        }
    },
  ] as const;
}
export function PlaceBar({ place, onChange }: { place: Spot; onChange: (p: Spot, keep?: boolean) => void }) {
  const lang = useLang(),
    where = addressText(useAddress(place), lang),
    town = TOWNS.find(x => x[1] === place.lat && x[2] === place.lng)?.[0];
  return (
    <section
      aria-label={t('Place')}
      className="panel grid items-end gap-4 p-4 md:grid-cols-[14rem_minmax(0,1fr)_auto]"
    >
      <label className="text-sm">
        {t('District town')}
        <select
          className={field}
          value={town ?? ''}
          onChange={e => {
            const x = TOWNS.find(q => q[0] === e.target.value);
            if (x) onChange({ lat: x[1], lng: x[2], name: x[0] });
          }}
        >
          {!town && <option value="">{place.name || t('Chosen point')}</option>}
          {TOWNS.map(([n]) => (
            <option key={n} value={n}>
              {t(n)}
            </option>
          ))}
        </select>
      </label>
      <div className="relative">
        <PlaceSearch
          near={place}
          label={t('Or search for a street, area or village')}
          onPick={x => onChange({ lat: x.lat, lng: x.lng, name: x.label })}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <HereButton onHere={p => onChange({ lat: p.lat, lng: p.lng, name: t('Your position') }, false)} />
      </div>
      <p className="text-sm md:col-span-3" data-testid="place-now">
        <b className="text-lg">{town ? t(town) : place.name || where || t('Chosen point')}</b>
        {where && where !== place.name && <span className="text-text-muted"> · {where}</span>}
      </p>
    </section>
  );
}
