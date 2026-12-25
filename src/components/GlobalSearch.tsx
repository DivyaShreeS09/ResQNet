import { useMemo, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../lib/api';
import { nice, t } from '../lib/i18n';
import { go } from '../lib/router';

type Hit = { label: string; kind: string; to: string };
let places: Promise<Hit[]> | null = null;
/** Mapped places are fetched once, when somebody first uses the search. */
const loadPlaces = () =>
  (places ??= api<GeoJSON.FeatureCollection<GeoJSON.Point>>('/basemap/osm-infrastructure', {
    auth: false,
  }).then(
    g =>
      g.features
        .filter(f => f.properties!.n)
        .map(f => ({
          label: f.properties!.n as string,
          kind: f.properties!.k as string,
          to: `/app/map?at=${f.geometry.coordinates[1]},${f.geometry.coordinates[0]}`,
        })),
    () => {
      places = null;
      return [];
    },
  ));
/** Finds pages, incidents the person may read, and mapped places. */
export default function GlobalSearch({ pages, incidents }: { pages: Hit[]; incidents: Hit[] }) {
  const [q, setQ] = useState(''),
    [open, setOpen] = useState(false),
    [near, setNear] = useState<Hit[]>([]);
  const box = useRef<HTMLDivElement>(null);
  const w = q.trim().toLowerCase();
  const hits = useMemo(
    () =>
      w.length < 2
        ? []
        : [...pages, ...incidents, ...near].filter(h => h.label.toLowerCase().includes(w)).slice(0, 8),
    [w, pages, incidents, near],
  );
  const pick = (h: Hit) => {
    setQ('');
    setOpen(false);
    go(h.to);
  };
  return (
    <div
      ref={box}
      role="search"
      className="relative w-full sm:w-72 xl:w-80"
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
        onFocus={() => {
          setOpen(true);
          void loadPlaces().then(setNear);
        }}
        onChange={e => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={e => {
          if (e.key === 'Enter' && hits[0]) pick(hits[0]);
        }}
      />
      {open && w.length > 1 && (
        <div className="absolute inset-x-0 top-11 z-[1200] border border-op-border bg-surface p-1.5 shadow-xl">
          {hits.length ? (
            <ul>
              {hits.map((h, i) => (
                <li key={i}>
                  <button
                    className="flex w-full items-center gap-3 rounded px-2.5 py-2 text-left text-sm hover:bg-surface-2"
                    onClick={() => pick(h)}
                  >
                    <span className="grow truncate">{h.label}</span>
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
