import React, { useEffect, useRef, useState } from 'react';
import { LocateFixed, Phone, Search as SearchIcon } from 'lucide-react';
import { nice, t, useLang } from '../lib/i18n';
import { api } from '../lib/api';
import { go } from '../lib/router';
import { btn, field } from './ui';
import { CARE, NEARBY, type NearbyKind, type PlaceHit } from '../shared/places';

const far = (m: number | null) =>
  m === null ? '' : m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
const kindName = (k: string, detail?: string | null) =>
  detail && !['yes', 'unnamed', 'address', 'station'].includes(detail)
    ? nice(detail)
    : k in NEARBY
      ? t(NEARBY[k as NearbyKind].label)
      : nice(k);
interface Found {
  label: string;
  detail: string;
  lat: number;
  lng: number;
  metres?: number | null;
  hit?: PlaceHit;
}

/** Tells places of one name apart. Left out for the head town itself. */
export const farFrom = ({ name, town }: Pick<PlaceHit, 'name' | 'town'>) =>
  !town || (town.name === name && town.km < 15)
    ? null
    : town.km < 3
      ? t('in or near {0}', [t(town.name)])
      : t('{0} km from {1}', [town.km, t(town.name)]);
/** One box for streets, localities, shops, hospitals, addresses and coordinates. `extra` is searched first and works without a connection. */
export function PlaceSearch({
  near,
  extra = [],
  onPick,
  label,
}: {
  near: { lat: number; lng: number };
  extra?: Found[];
  onPick: (x: Found) => void;
  label?: string;
}) {
  const [q, setQ] = useState(''),
    [hits, setHits] = useState<Found[]>([]),
    [state, setState] = useState<'idle' | 'busy' | 'done' | 'close' | 'off'>('idle'),
    [on, setOn] = useState(-1);
  const at = useRef(near);
  at.current = near;
  const lang = useLang();
  const xy = /^\s*(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q),
    w = q.trim().toLowerCase();
  const mine: Found[] = xy
    ? [{ label: t('Go to these coordinates'), detail: q, lat: +xy[1], lng: +xy[2] }]
    : w.length < 3
      ? []
      : extra.filter(x => x.label.toLowerCase().includes(w)).slice(0, 3);
  useEffect(() => {
    setOn(-1);
    if (w.length < 2 || xy) {
      setHits([]);
      setState('idle');
      return;
    }
    const ctl = new AbortController();
    setState('busy');
    const wait = setTimeout(() => {
      api<{ data: PlaceHit[]; closestSpelling: boolean }>(
        `/places/search?q=${encodeURIComponent(w)}&lat=${at.current.lat.toFixed(3)}&lng=${at.current.lng.toFixed(3)}`,
        { auth: false, signal: ctl.signal },
      ).then(
        r => {
          setHits(
            r.data.map(h => ({
              label: lang === 'ta' && h.nameTa ? h.nameTa : h.name,
              detail: [kindName(h.kind, h.detail), h.area, farFrom(h)].filter(Boolean).join(' · '),
              lat: h.lat,
              lng: h.lng,
              metres: h.metres,
              hit: h,
            })),
          );
          setState(r.closestSpelling ? 'close' : 'done');
        },
        () => {
          if (!ctl.signal.aborted) {
            setHits([]);
            setState('off');
          }
        },
      );
    }, 220);
    return () => {
      clearTimeout(wait);
      ctl.abort();
    };
  }, [w, lang]); // eslint-disable-line react-hooks/exhaustive-deps
  const all = [...mine, ...hits];
  const take = (x: Found) => {
    onPick(x);
    setQ('');
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setOn(o => (all.length ? (o + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length : -1));
    } else if (e.key === 'Enter' && all.length) {
      e.preventDefault();
      take(all[Math.max(0, on)]);
    } else if (e.key === 'Escape') setQ('');
  };
  return (
    <div className="text-sm">
      <label>
        {label ?? t('Search streets, places, hospitals or shops')}
        <span className="relative block">
          <SearchIcon
            size={15}
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted"
          />
          <input
            type="search"
            role="combobox"
            aria-expanded={all.length > 0}
            aria-controls="place-hits"
            aria-activedescendant={on >= 0 ? `ph-${on}` : undefined}
            autoComplete="off"
            className={`${field} pl-8!`}
            value={q}
            onChange={e => setQ(e.target.value)}
            onKeyDown={key}
            placeholder={t('Usman Road, Velachery, 13.05, 80.21')}
          />
        </span>
      </label>
      {all.length > 0 && (
        <>
          {state === 'close' && (
            <p role="status" className="mt-1 text-xs text-text-muted">
              {t('No exact match. Closest spellings:')}
            </p>
          )}
          <ul
            id="place-hits"
            role="listbox"
            aria-label={t('Places found')}
            className="mt-1 max-h-72 overflow-y-auto border border-op-border bg-surface"
            data-testid="map-search"
          >
            {all.map((h, i) => (
              <li key={i} id={`ph-${i}`} role="option" aria-selected={i === on}>
                <button
                  type="button"
                  tabIndex={-1}
                  className={`flex w-full items-baseline gap-2 px-3 py-1.5 text-left hover:bg-surface-2 ${i === on ? 'bg-surface-2' : ''}`}
                  onClick={() => take(h)}
                >
                  <span className="min-w-0 grow">
                    <span className="block wrap-anywhere">{h.label}</span>
                    <span className="text-xs text-text-muted">{h.detail}</span>
                  </span>
                  {h.metres != null && (
                    <span className="shrink-0 font-mono text-xs text-text-muted">{far(h.metres)}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
      {!all.length && w.length >= 2 && !xy && (
        <p role="status" className="mt-1 text-xs text-text-muted">
          {state === 'busy'
            ? t('Searching…')
            : state === 'off'
              ? t('Place search needs a connection to the ResQNet server.')
              : t('Nothing found. Try another spelling, or a nearby locality.')}
        </p>
      )}
    </div>
  );
}

export interface Reverse {
  street: { name: string; nameTa: string | null; metres: number } | null;
  address: { name: string; address: string | null } | null;
  locality: { name: string; nameTa: string | null; metres: number } | null;
  town: { name: string; nameTa: string | null; metres: number } | null;
}
export function useAddress(at: { lat: number; lng: number } | null) {
  const [r, set] = useState<Reverse | null>(null);
  useEffect(() => {
    set(null);
    if (!at) return;
    let live = true;
    api<{ data: Reverse }>(`/places/reverse?lat=${at.lat.toFixed(5)}&lng=${at.lng.toFixed(5)}`, {
      auth: false,
    }).then(
      x => live && set(x.data),
      () => {},
    );
    return () => {
      live = false;
    };
  }, [at?.lat, at?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return r;
}
export const addressText = (r: Reverse | null, lang: string) =>
  r &&
  [
    r.address?.address ??
      (r.street && r.street.metres < 120 ? (lang === 'ta' && r.street.nameTa) || r.street.name : null),
    r.locality && ((lang === 'ta' && r.locality.nameTa) || r.locality.name),
    r.town && r.town.metres < 40000 && ((lang === 'ta' && r.town.nameTa) || r.town.name),
  ]
    .filter((x, i, a) => x && a.indexOf(x) === i)
    .join(', ');

const QUICK: NearbyKind[] = [
  'hospital',
  'pharmacy',
  'police',
  'fire_station',
  'fuel',
  'shop',
  'bank',
  'water_point',
  'community',
  'bus',
  'rail',
  'food',
  'clinic',
  'school',
  'park',
];
/** Places of one kind around a point, nearest first. */
export function Nearby({
  at,
  onShow,
  onRoute,
  onList,
  start = 'hospital',
}: {
  at: { lat: number; lng: number };
  onShow?: (h: PlaceHit) => void;
  onRoute?: (h: PlaceHit) => void;
  onList?: (h: PlaceHit[], k: NearbyKind) => void;
  start?: NearbyKind;
}) {
  const [kind, setKind] = useState<NearbyKind>(start),
    [s, set] = useState<{ rows: PlaceHit[] | null; error: string | null }>({ rows: null, error: null });
  const lang = useLang();
  const tell = useRef(onList);
  tell.current = onList;
  useEffect(() => {
    let live = true;
    set({ rows: null, error: null });
    api<{ data: PlaceHit[] }>(
      `/places/nearby?lat=${at.lat.toFixed(5)}&lng=${at.lng.toFixed(5)}&kind=${kind}&km=${['police', 'fire_station', 'hospital', 'rail', 'water_point'].includes(kind) ? 25 : 8}&limit=8`,
      { auth: false },
    ).then(
      r => {
        if (live) {
          set({ rows: r.data, error: null });
          tell.current?.(r.data, kind);
        }
      },
      e => live && set({ rows: [], error: (e as Error).message }),
    );
    return () => {
      live = false;
    };
  }, [at.lat, at.lng, kind]);
  return (
    <div className="space-y-2" data-testid="nearby">
      <div role="group" aria-label={t('What are you looking for?')} className="flex flex-wrap gap-1.5">
        {QUICK.map(k => (
          <button
            key={k}
            type="button"
            aria-pressed={k === kind}
            onClick={() => setKind(k)}
            className={`flex min-h-8 items-center gap-1.5 border px-2 text-xs font-medium ${k === kind ? 'border-brand bg-brand/15 text-text' : 'border-op-border text-text-muted hover:border-brand hover:text-text'}`}
          >
            <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: NEARBY[k].colour }} />
            {t(NEARBY[k].label)}
          </button>
        ))}
      </div>
      {s.error ? (
        <p role="alert" className="text-sm">
          {s.error}
        </p>
      ) : !s.rows ? (
        <p role="status" className="text-sm">
          {t('Searching…')}
        </p>
      ) : !s.rows.length ? (
        <p className="text-sm">
          {t('No volunteer has mapped one within this distance. That does not mean there is none.')}
        </p>
      ) : (
        <ol className="divide-y divide-op-border text-sm">
          {s.rows.map(h => (
            <li key={h.id} className="flex items-start gap-2 py-2">
              <span className="min-w-0 grow">
                <b className="block font-semibold wrap-anywhere">
                  {(lang === 'ta' && h.nameTa) || t(h.name)}
                </b>
                <span className="text-xs text-text-muted">
                  {[kindName(h.kind, h.detail), h.care && t(CARE[h.care]), h.address, h.hours]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
                {h.phone && (
                  <a
                    className="mt-0.5 flex items-center gap-1 text-xs underline"
                    href={`tel:${h.phone.split(/[;,]/)[0].replace(/[^\d+]/g, '')}`}
                  >
                    <Phone size={11} aria-hidden />
                    {h.phone}
                  </a>
                )}
              </span>
              <span className="shrink-0 font-mono text-xs">{far(h.metres)}</span>
              {onShow && (
                <button type="button" className={btn} onClick={() => onShow(h)}>
                  {t('Show')}
                  <span className="sr-only"> {h.name}</span>
                </button>
              )}
              {onRoute && (
                <button type="button" className={btn} onClick={() => onRoute(h)}>
                  {t('Route')}
                  <span className="sr-only"> {h.name}</span>
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
      <p className="text-xs text-text-muted">
        {t(
          'Straight-line distance. Places © OpenStreetMap contributors, added by volunteers. Phone before you go.',
        )}
      </p>
    </div>
  );
}
/** The browser asks for permission; the position stays in this page and is only sent to this ResQNet server. */
export function HereButton({
  onHere,
  className = btn,
}: {
  onHere: (p: { lat: number; lng: number; accuracy: number }) => void;
  className?: string;
}) {
  const [s, set] = useState<string | null>(null);
  const ask = () => {
    if (!navigator.geolocation) return set(t('This device does not give its position.'));
    set(t('Finding your position…'));
    navigator.geolocation.getCurrentPosition(
      g => {
        set(null);
        onHere({ lat: g.coords.latitude, lng: g.coords.longitude, accuracy: g.coords.accuracy });
      },
      e =>
        set(
          e.code === 1
            ? t('Position not shared. Search for your street instead.')
            : t('Your position could not be found. Search for your street instead.'),
        ),
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 },
    );
  };
  return (
    <>
      <button type="button" className={className} onClick={ask}>
        <LocateFixed size={13} aria-hidden className="inline" /> {t('Use my location')}
      </button>
      {s && (
        <span role="status" className="text-xs text-text-muted">
          {s}
        </span>
      )}
    </>
  );
}
export const reportAt = (p: { lat: number; lng: number }) =>
  go(`/app/respond/report?at=${p.lat.toFixed(5)},${p.lng.toFixed(5)}`);
