import { useState } from 'react';
import L from 'leaflet';
import { ArrowUp, CornerUpLeft, CornerUpRight, ExternalLink, MapPin, Navigation, Timer } from 'lucide-react';
import { t } from '../lib/i18n';
import { api } from '../lib/api';
import { isDark } from '../lib/prefs';
import { EDGE } from '../lib/localMap';
import { useAuth } from '../lib/auth';
import { PlaceSearch } from './PlaceFinder';
import { placeName, placeState } from './Place';
import { useGet } from '../lib/useApi';
import { emergencyLikely, nameless, type PlaceHit } from '../shared/places';
import { km } from '../shared/weather';
import { btn, field, primary, useAction } from './ui';

export interface Pt {
  lat: number;
  lng: number;
  label: string;
}
interface Step {
  turn: 'start' | 'on' | 'left' | 'right';
  road: string | null;
  c: string;
  km: number;
}
interface Option {
  kind: 'quickest' | 'higher' | 'other';
  distanceKm: number;
  durationMin: number;
  geometry: { coordinates: [number, number][] };
  lowKm: number;
  radar2015Km: number | null;
  lowestGroundM: number | null;
  steps: Step[];
  crossesKnownHazard: boolean;
}
interface Reply {
  warning: string;
  distanceKm: number;
  durationMin: number;
  geometry: Option['geometry'];
  hazardInformation: { status: string };
  classification: string;
  startGapM?: number;
  endGapM?: number;
  roadsHeld?: 'all_streets' | 'main_roads_only';
  options?: Option[];
}
/** An area that roads reach in ten minutes. `safe` is always false. */
interface Reach {
  crossesKnownHazard: boolean;
  data: GeoJSON.FeatureCollection<GeoJSON.Polygon | GeoJSON.MultiPolygon>;
}
const MINUTES = 10;
/** Ray casting; the engine's rings are small and never cross the date line. */
const inRing = (r: GeoJSON.Position[], x: number, y: number) =>
  r.reduce((on, [a, b], i) => {
    const [c, d] = r[(i || r.length) - 1];
    return b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a ? !on : on;
  }, false);
const inside = (g: Reach['data'], lat: number, lng: number) =>
  g.features.some(f =>
    (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).some(
      ([outer, ...holes]) => inRing(outer, lng, lat) && !holes.some(h => inRing(h, lng, lat)),
    ),
  );
export interface Destination extends Pt {
  id: string;
  group: 'verified' | 'mapped';
}
type Aim = 'from' | 'to' | 'avoid';
const KIND = {
  quickest: 'Quickest way',
  higher: 'Keeps to higher ground',
  other: 'Another way round',
} as const;
const STEP = {
  start: 'Start on {0}',
  on: 'Continue on {0}',
  left: 'Turn left onto {0}',
  right: 'Turn right onto {0}',
} as const;
const CLASS = {
  motorway: 'an unnamed expressway',
  trunk: 'an unnamed trunk road',
  primary: 'an unnamed main road',
  secondary: 'an unnamed road',
  tertiary: 'an unnamed smaller road',
  street: 'an unnamed street',
} as const;
const ICON = { start: Navigation, on: ArrowUp, left: CornerUpLeft, right: CornerUpRight };

/** The place chosen elsewhere is the first start. The example place is not: nobody asked for a route from there. */
const start = (): Pt | null => {
  const { spot, chosen } = placeState();
  return chosen ? { lat: spot.lat, lng: spot.lng, label: placeName(spot) || t('Chosen point') } : null;
};
/** The state of one route request, shared by the card and the map it is drawn on. */
export function useRoutePlan() {
  const [from, setFrom] = useState<Pt | null>(() => start()),
    [to, setTo] = useState<Pt | null>(null),
    [avoid, setAvoid] = useState<Pt[]>([]),
    [aim, setAim] = useState<Aim | null>(null),
    [reply, setReply] = useState<Reply | null>(null),
    [chosen, setChosen] = useState(0),
    [reach, setReach] = useState<Reach | null>(null);
  const a = useAction(),
    far = useAction();
  const [travel, setTravel0] = useState<'auto' | 'motor_scooter' | 'pedestrian'>('auto');
  const change = (f: () => void) => {
    f();
    setReply(null);
    setChosen(0);
  };
  /** Uses a click on the map when the person asked to place something. */
  const place = (lat: number, lng: number) => {
    if (!aim) return false;
    const p = { lat, lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` };
    if (aim === 'from') setReach(null);
    change(() =>
      aim === 'from' ? setFrom(p) : aim === 'to' ? setTo(p) : setAvoid(x => [...x, p].slice(-10)),
    );
    setAim(null);
    return true;
  };
  const run = () =>
    from &&
    to &&
    a.run(async () => {
      setReply(null);
      setChosen(0);
      setReply(
        await api<Reply>('/routing/route', {
          method: 'POST',
          auth: false,
          body: {
            origin: { lat: from.lat, lng: from.lng },
            destination: { lat: to.lat, lng: to.lng },
            avoid: avoid.map(p => ({ lat: p.lat, lng: p.lng, radiusM: 300 })),
            travel,
          },
        }),
      );
    });
  const findReach = () =>
    from &&
    far.run(async () => {
      setReach(null);
      setReach(
        await api<Reach>('/routing/reach', {
          method: 'POST',
          auth: false,
          body: { at: { lat: from.lat, lng: from.lng }, minutes: [MINUTES], travel },
        }),
      );
    });
  const options: Option[] = !reply
    ? []
    : (reply.options ?? [
        {
          kind: 'quickest',
          distanceKm: reply.distanceKm,
          durationMin: reply.durationMin,
          geometry: reply.geometry,
          lowKm: 0,
          radar2015Km: null,
          lowestGroundM: null,
          steps: [],
          crossesKnownHazard: reply.classification === 'intersects_known_hazard',
        },
      ]);
  return {
    reach,
    findReach,
    clearReach: () => setReach(null),
    reachBusy: far.busy,
    reachNote: far.note,
    from,
    to,
    avoid,
    aim,
    reply,
    chosen,
    options,
    busy: a.busy,
    note: a.note,
    place,
    run,
    setAim,
    choose: setChosen,
    travel,
    setTravel: (x: typeof travel) =>
      change(() => {
        setTravel0(x);
        setReach(null);
      }),
    setFrom: (p: Pt | null) =>
      change(() => {
        setFrom(p);
        setReach(null);
      }),
    setTo: (p: Pt | null) => change(() => setTo(p)),
    clearAvoid: () => change(() => setAvoid([])),
  };
}
export type RoutePlan = ReturnType<typeof useRoutePlan>;

/** The chosen way on top of the others, as the original layered line. */
export function drawRoute(g: L.LayerGroup, p: RoutePlan, dark = isDark(), picking = Boolean(p.aim)) {
  // while a place is being picked or measured, a click on another way belongs to the map
  const line = (o: Option) => o.geometry.coordinates.map(([x, y]) => [y, x] as [number, number]),
    brand = dark ? '#4ea1d3' : '#17638f';
  const tip = (x: string) => {
    const e = document.createElement('span');
    e.textContent = x;
    return e;
  };
  if (p.reach)
    L.geoJSON(p.reach.data, {
      interactive: false,
      style: { color: brand, weight: 2, dashArray: '6 5', fillColor: brand, fillOpacity: 0.12 },
    }).addTo(g); // dashed and see-through: an estimate, not a boundary
  p.options.forEach((o, i) => {
    if (i !== p.chosen)
      L.polyline(line(o), { color: dark ? '#8995a1' : '#4a5a69', weight: 4, dashArray: '2 8' })
        .bindTooltip(tip(t(KIND[o.kind])))
        .on('click', e => {
          if (picking) return;
          L.DomEvent.stopPropagation(e);
          p.choose(i);
        })
        .addTo(g);
  });
  const o = p.options[p.chosen];
  if (o) {
    L.polyline(line(o), { color: EDGE, weight: 9, opacity: 0.8 }).addTo(g);
    L.polyline(line(o), { color: brand, weight: 5 }).addTo(g);
    L.polyline(line(o), { color: '#fff', weight: 1.5, dashArray: '8 12' }).addTo(g);
  }
  p.avoid.forEach(x =>
    L.circle([x.lat, x.lng], {
      radius: 300,
      color: dark ? '#ea7676' : '#a82a2a',
      weight: 2,
      dashArray: '4 4',
      fillOpacity: 0.2,
    })
      .bindTooltip(tip(t('You asked to avoid this circle')))
      .addTo(g),
  );
  for (const [x, letter] of [
    [p.from, 'A'],
    [p.to, 'B'],
  ] as const)
    if (x)
      L.marker([x.lat, x.lng], {
        alt: `${letter}: ${x.label}`,
        keyboard: false,
        icon: L.divIcon({ className: 'route-pin', html: letter, iconSize: [24, 24] }),
      }).addTo(g);
}

/** The route planner, on real roads. It never calls a route safe. */
export function RouteCard({
  plan: p,
  destinations: checked,
}: {
  plan: RoutePlan;
  destinations: Destination[];
}) {
  const o = p.options[p.chosen];
  // Hospitals near the start, anywhere in the state; places the map marks as special care only are left out.
  const around = useGet<{ data: PlaceHit[] }>(
      p.from
        ? `/places/nearby?lat=${p.from.lat.toFixed(4)}&lng=${p.from.lng.toFixed(4)}&kind=hospital&km=50&limit=20`
        : null,
    ),
    // A server without the statewide place index still holds the mapped hospitals of the Chennai area.
    stored = useGet<GeoJSON.FeatureCollection<GeoJSON.Point>>(
      p.from && !around.loading && !around.value?.data.length ? '/basemap/osm-infrastructure' : null,
    ),
    destinations: Destination[] = [
      ...checked,
      ...(stored.value?.features ?? [])
        .filter(f => f.properties!.k === 'hospital' && f.properties!.n && emergencyLikely(f.properties!.n))
        .map((f, i) => ({
          id: `stored-${i}`,
          label: f.properties!.n as string,
          lat: f.geometry.coordinates[1],
          lng: f.geometry.coordinates[0],
          group: 'mapped' as const,
        }))
        .filter(d => L.latLng(p.from!).distanceTo(d) < 50_000),
      ...(around.value?.data ?? [])
        .filter(h => h.care !== 'special' && emergencyLikely(h.name))
        .map(h => ({
          id: h.id,
          label: nameless(h.name)
            ? `${t('Hospital without a name on the map')}, ${((h.metres ?? 0) / 1000).toFixed(1)} km`
            : h.name,
          lat: h.lat,
          lng: h.lng,
          group: 'mapped' as const,
        })),
    ];
  const near = p.from
    ? [...destinations].sort((a, b) => L.latLng(p.from!).distanceTo(a) - L.latLng(p.from!).distanceTo(b))
    : destinations;
  const groups = (['verified', 'mapped'] as const).map(
    g => [g, near.filter(d => d.group === g).slice(0, 12)] as const,
  );
  const dest = destinations.find(d => d.lat === p.to?.lat && d.lng === p.to?.lng)?.id;
  const { config } = useAuth(),
    near10 = p.reach ? destinations.filter(d => inside(p.reach!.data, d.lat, d.lng)) : [];
  const pin = (k: Aim, label: string) => (
    <button
      type="button"
      aria-pressed={p.aim === k}
      className={`${btn} ${p.aim === k ? 'border-brand! bg-brand/15!' : ''}`}
      onClick={() => p.setAim(p.aim === k ? null : k)}
    >
      <MapPin size={13} aria-hidden className="inline" /> {label}
    </button>
  );
  return (
    <div className="space-y-3 text-sm" data-testid="route-engine">
      <p>
        <span className="micro block text-text-muted">{t('1. Start')}</span>
        <b data-testid="route-from">{p.from ? p.from.label : t('Not chosen yet')}</b>
      </p>
      <PlaceSearch
        near={p.from ?? placeState().spot}
        label={t('Search the start')}
        onPick={x => p.setFrom({ lat: x.lat, lng: x.lng, label: x.label })}
      />
      <p className="flex flex-wrap gap-2">
        {pin('from', t('Pick start on map'))}
        <button
          type="button"
          className={btn}
          onClick={() =>
            navigator.geolocation?.getCurrentPosition(g =>
              p.setFrom({ lat: g.coords.latitude, lng: g.coords.longitude, label: t('My location') }),
            )
          }
        >
          {t('Use my location')}
        </button>
      </p>
      <label className="block">
        <span className="micro text-text-muted">{t('2. Destination')}</span>
        <select
          className={field}
          value={dest ?? (p.to ? 'pin' : '')}
          onChange={e => {
            const x = destinations.find(d => d.id === e.target.value);
            if (x) p.setTo(x);
          }}
        >
          <option value="" disabled>
            {p.from ? t('Choose…') : t('Choose the start first')}
          </option>
          {p.to && !dest && <option value="pin">{p.to.label}</option>}
          {groups.map(
            ([g, list]) =>
              list.length > 0 && (
                <optgroup
                  key={g}
                  label={
                    g === 'verified'
                      ? t('Verified relief centres and hospitals')
                      : t('Nearest hospitals on the volunteer map')
                  }
                >
                  {list.map(d => (
                    <option key={d.id} value={d.id}>
                      {d.label}
                    </option>
                  ))}
                </optgroup>
              ),
          )}
        </select>
      </label>
      <p className="flex flex-wrap gap-2">
        {pin('to', t('Pick destination on map'))}
        {pin('avoid', t('Avoid a place'))}
        {p.avoid.length > 0 && (
          <button type="button" className={btn} onClick={p.clearAvoid}>
            {t('Clear {0} avoided', [p.avoid.length])}
          </button>
        )}
      </p>
      <PlaceSearch
        near={p.from ?? placeState().spot}
        label={t('Or search for a destination')}
        onPick={x => p.setTo({ lat: x.lat, lng: x.lng, label: x.label })}
      />
      <div role="radiogroup" aria-label={t('How you travel')} className="flex flex-wrap gap-1.5">
        {(
          [
            ['auto', t('Car')],
            ['motor_scooter', t('Two-wheeler')],
            ['pedestrian', t('On foot')],
          ] as const
        ).map(([k, l]) => (
          <label
            key={k}
            className={`flex min-h-8 cursor-pointer items-center gap-1.5 border px-2 text-xs ${p.travel === k ? 'border-brand bg-brand/10' : 'border-op-border'}`}
          >
            <input type="radio" name="travel" checked={p.travel === k} onChange={() => p.setTravel(k)} />
            {l}
          </label>
        ))}
      </div>
      {p.aim && (
        <p role="status" className="font-semibold text-brand">
          {t('Now select the place on the map.')}
        </p>
      )}
      <button
        type="button"
        disabled={p.busy || !p.from || !p.to}
        className={`${primary} w-full`}
        onClick={() => void p.run()}
      >
        <Navigation size={14} aria-hidden className="inline" />{' '}
        {p.busy ? t('Finding ways…') : t('Find routes')}
      </button>
      {p.note}
      {config?.features.reach ? (
        <button
          type="button"
          disabled={p.reachBusy || !p.from}
          className={`${btn} w-full`}
          onClick={() => void p.findReach()}
        >
          <Timer size={14} aria-hidden className="inline" />{' '}
          {p.reachBusy ? t('Working out the area…') : t('Show where {0} minutes can take you', [MINUTES])}
        </button>
      ) : (
        config && (
          <p className="text-xs text-text-muted">
            {t('The 10-minute area needs the street routing engine. It is not installed on this server.')}
          </p>
        )
      )}
      {p.reachNote}
      {p.reach && (
        <section
          aria-label={t('10-minute area')}
          className="space-y-2 border border-dashed border-op-border p-3"
          data-testid="reach-result"
        >
          <p
            role="note"
            className={`border-l-4 pl-2 font-semibold ${p.reach.crossesKnownHazard ? 'border-critical' : 'border-warning'}`}
          >
            {p.reach.crossesKnownHazard
              ? t('Part of this area lies in a known hazard boundary. Do not go there.')
              : t('An estimate, not a safe area. Flooding, closed roads and traffic are not known.')}
          </p>
          <p>
            {t(
              'The dashed area is what the mapped roads would reach in {0} minutes if every road were open and empty.',
              [MINUTES],
            )}
          </p>
          <p>
            {near10.length
              ? t(
                  'Hospitals and relief centres from the list above inside it: {0}. Nobody has confirmed that they are open or can be reached now.',
                  [near10.length],
                )
              : t(
                  'No hospital or relief centre from the list above lies inside it. Others may exist that are not on record.',
                )}
          </p>
          {near10.length > 0 && (
            <ul className="list-disc pl-5 text-xs">
              {near10.slice(0, 5).map(d => (
                <li key={d.id}>{d.label}</li>
              ))}
            </ul>
          )}
          <p className="text-xs text-text-muted">{t('Roads © OpenStreetMap contributors.')}</p>
          <button type="button" className={btn} onClick={p.clearReach}>
            {t('Remove the area')}
          </button>
        </section>
      )}
      {o && p.reply && (
        <div className="space-y-3 border border-op-border p-3" data-testid="route-result">
          <p
            role="note"
            className={`border-l-4 pl-2 font-semibold ${o.crossesKnownHazard ? 'border-critical' : 'border-warning'}`}
          >
            {o.crossesKnownHazard
              ? t('This route crosses a known hazard boundary. Do not use it.')
              : t(
                  'Not checked for flooding, closures or safety. No live information is held. In danger, call 112.',
                )}
          </p>
          <div role="radiogroup" aria-label={t('Ways found')} className="space-y-1.5">
            {p.options.map((x, i) => (
              <label
                key={i}
                className={`flex cursor-pointer items-center gap-2 border p-2 ${i === p.chosen ? 'border-brand bg-brand/10' : 'border-op-border'}`}
              >
                <input type="radio" name="way" checked={i === p.chosen} onChange={() => p.choose(i)} />
                <span className="grow">{t(KIND[x.kind])}</span>
                <b className="font-mono tabular-nums">
                  {x.distanceKm} km · {t('{0} min', [x.durationMin])}
                </b>
              </label>
            ))}
          </div>
          {p.from && p.to && (
            <p className="text-xs text-text-muted" data-testid="straight">
              {t('In a straight line it is {0} km.', [km(p.from, p.to).toFixed(1)])}{' '}
              {o.distanceKm > 3 * km(p.from, p.to) + 0.5 &&
                t(
                  'The road is much longer, usually because of one-way roads, dividers, railways or water in between. Walking may be far shorter, and the way back may differ.',
                )}
            </p>
          )}
          {o.lowestGroundM !== null && (
            <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 text-xs">
              <dt>{t('On low ground (below 3 m)')}</dt>
              <dd className="font-mono">{o.lowKm} km</dd>
              {o.radar2015Km !== null && (
                <>
                  <dt>{t('Through water seen by radar in November and December 2015')}</dt>
                  <dd className="font-mono">{o.radar2015Km} km</dd>
                </>
              )}
              <dt>{t('Lowest ground on the way')}</dt>
              <dd className="font-mono">{o.lowestGroundM} m</dd>
              <dt>{t('Avoided circles')}</dt>
              <dd className="font-mono">{p.avoid.length}</dd>
            </dl>
          )}
          {p.reply.roadsHeld !== 'all_streets' &&
            Math.max(p.reply.startGapM ?? 0, p.reply.endGapM ?? 0) > 150 && (
              <p className="text-xs text-warning">
                {t(
                  'The stored main roads start {0} m from your start and end {1} m from the destination. Smaller streets are not held.',
                  [p.reply.startGapM, p.reply.endGapM],
                )}
              </p>
            )}
          {o.steps.length > 0 && (
            <details>
              <summary className="cursor-pointer font-semibold">
                {t('Directions ({0})', [o.steps.length])}
              </summary>
              <ol className="mt-2 space-y-1.5">
                {o.steps.map((s, i) => {
                  const I = ICON[s.turn];
                  return (
                    <li key={i} className="flex gap-2 text-xs">
                      <I size={14} aria-hidden className="mt-0.5 shrink-0 text-brand" />
                      <span className="grow">
                        {t(STEP[s.turn], [s.road ?? t(CLASS[s.c as keyof typeof CLASS] ?? CLASS.secondary)])}
                      </span>
                      <span className="font-mono text-text-muted">{s.km} km</span>
                    </li>
                  );
                })}
              </ol>
            </details>
          )}
          <p className="text-xs text-text-muted">
            {t('Times assume free-flowing traffic. Roads © OpenStreetMap contributors.')}
          </p>
          {p.from && p.to && (
            <a
              className={`${btn} inline-flex items-center gap-1.5`}
              target="_blank"
              rel="noreferrer"
              href={`https://www.google.com/maps/dir/?api=1&origin=${p.from.lat},${p.from.lng}&destination=${p.to.lat},${p.to.lng}`}
            >
              {t('Open in Google Maps')}
              <ExternalLink size={13} aria-hidden />
              <span className="sr-only">{t('(opens in a new tab and shares both places with Google)')}</span>
            </a>
          )}
        </div>
      )}
    </div>
  );
}
