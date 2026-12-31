import { useEffect, useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../lib/api';
import { nice, t, useLang } from '../lib/i18n';
import type { PlaceHit } from '../shared/places';
import { placeState, setPlace, type Spot } from './Place';
import { farFrom } from './PlaceFinder';
import { go } from '../lib/router';
import { HelpFor } from './EmergencyHelp';
import { emergencyInSearch, mayNeedTalk } from '../shared/emergency';

type Hit = { label: string; kind: string; to: string; place?: Spot };
/** Finds pages, incidents the person may read, and any mapped place in Tamil Nadu, in English or Tamil. */
export default function GlobalSearch({ pages, incidents }: { pages: Hit[]; incidents: Hit[] }) {
  const [q, setQ] = useState(''),
    [open, setOpen] = useState(false),
    [near, setNear] = useState<Hit[]>([]),
    lang = useLang();
  const box = useRef<HTMLDivElement>(null);
  const w = q.trim().toLowerCase();
  const hits = useMemo(
    () =>
      w.length < 2
        ? []
        : [
            ...[...pages, ...incidents].filter(h => h.label.toLowerCase().includes(w)).slice(0, 5),
            ...near, // the server already matched these, also by Tamil name, PIN code or closest spelling
          ].slice(0, 10),
    [w, pages, incidents, near],
  );
  useEffect(() => {
    setNear([]);
    if (w.length < 2) return;
    const ctl = new AbortController(),
      wait = setTimeout(() => {
        const { lat, lng } = placeState().spot;
        api<{ data: PlaceHit[] }>(
          `/places/search?q=${encodeURIComponent(w)}&lat=${lat.toFixed(3)}&lng=${lng.toFixed(3)}`,
          { auth: false, signal: ctl.signal },
        ).then(
          r =>
            setNear(
              r.data.map(h => {
                const label = (lang === 'ta' && h.nameTa) || h.name;
                return {
                  label: [label, h.area, farFrom(h)].filter(Boolean).join(', '),
                  kind: h.kind === 'locality' && h.detail ? h.detail : h.kind,
                  to: `/app/maps/map?at=${h.lat},${h.lng}`,
                  place: { lat: h.lat, lng: h.lng, name: label },
                };
              }),
            ),
          () => {},
        );
      }, 220);
    return () => {
      clearTimeout(wait);
      ctl.abort();
    };
  }, [w, lang]);
  const pick = (h: Hit) => {
    setQ('');
    setOpen(false);
    if (h.place) setPlace(h.place);
    go(h.to);
  };
  return (
    <div
      ref={box}
      role="search"
      className="relative min-w-0 grow basis-32 sm:w-72 sm:grow-0 sm:basis-auto xl:w-80"
      onBlur={e => {
        if (!box.current?.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={e => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      <Search
        size={15}
        aria-hidden
        className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-muted"
      />
      <input
        type="search"
        value={q}
        aria-label={t('Search pages, incidents and places')}
        placeholder={t('Search location, incident, page…')}
        className="w-full pl-8! text-[13px]"
        onFocus={() => setOpen(true)}
        onChange={e => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && hits[0]) pick(hits[0]);
        }}
      />
      {open && w.length > 1 && (
        <div className="absolute inset-x-0 top-11 z-[1200] max-sm:right-auto max-sm:w-[calc(100vw-2rem)] border border-op-border bg-surface p-1.5 shadow-xl">
          <HelpFor message={q} need={emergencyInSearch(q) ? 'alarm' : mayNeedTalk(q) ? 'talk' : 'none'} />
          {hits.length ? (
            <ul>
              {hits.map((h, i) => (
                <li key={i}>
                  <button
                    className="flex w-full items-center gap-3 rounded px-2.5 py-2 text-left text-sm hover:bg-surface-2"
                    onClick={() => pick(h)}
                  >
                    <span className="grow">{h.label}</span>
                    <span className="shrink-0 text-xs text-text-muted">{nice(h.kind)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p role="status" className="px-2.5 py-2 text-sm text-text-muted">
              {t('Nothing found.')}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
