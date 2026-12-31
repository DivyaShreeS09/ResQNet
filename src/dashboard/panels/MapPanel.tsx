import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Crosshair, Layers, Maximize2, Minimize2, Navigation, Ruler } from 'lucide-react';
import { nice, t, useLang, when } from '../../lib/i18n';
import L from 'leaflet';
import { api, apiBlobUrl, ApiError } from '../../lib/api';
import {
  addLocalLayers,
  EDGE,
  incidentMarker,
  mark,
  removeMap,
  setMapStyle,
  streetInfo,
  type LocalLayers,
  type MapStyle,
} from '../../lib/localMap';
import {
  addressText,
  HereButton,
  Nearby,
  PlaceSearch,
  reportAt,
  useAddress,
} from '../../components/PlaceFinder';
import {
  emergencyLikely,
  NEARBY,
  type NearbyKind,
  type PlaceHit,
  MAPPED,
  PLACE_KINDS,
} from '../../shared/places';
import { useListing } from '../../lib/useApi';
import { useAuth } from '../../lib/auth';
import { go } from '../../lib/router';
import { heightAt, loadTerrain, OFFLINE_LAYERS, type Terrain } from '../../lib/terrain';

import { useDark } from '../../lib/prefs';
import { btn, Fold, Hypothetical, useAction } from '../../components/ui';
import { placeState } from '../../components/Place';
import { drawRoute, RouteCard, useRoutePlan, type Destination } from '../../components/RoutePlanner';
import { STUDIO_START, type StudioResult } from '../../shared/simulation';
import type { Incident } from './IncidentsPanel';
import { DataGate, SourceLine, StateBadge } from '../../components/Provenance';

interface Pub {
  id: string;
  hazardType: string;
  summary: string | null;
  lat: number;
  lng: number;
  createdAt: string;
}
interface Alert {
  id: string;
  identifier: string;
  sender: string;
  sentAt: string;
  event: string | null;
  severity: string | null;
  urgency: string | null;
  certainty: string | null;
  effectiveAt: string | null;
  expiresAt: string | null;
  headline: string | null;
  description: string | null;
  instruction: string | null;
  language: string | null;
  areaDesc: string | null;
  polygon: GeoJSON.Geometry | null;
  sourceUrl: string | null;
}
interface AreaFC {
  availability: string;
  reason?: string;
  features: GeoJSON.Feature[];
  displaySimplification: unknown;
}
interface Fac {
  id: string;
  kind: string;
  name: string;
  lat: number | null;
  lng: number | null;
  verification: string;
  capacityAvailable: number | null;
  capacityAsOf: string | null;
  operationalStatus: string | null;
}

interface Station {
  id: string;
  name: string;
  quantity: string;
  river: string | null;
  lat: number;
  lon: number;
  lastLocal: string;
}
type Layer =
  | 'risk'
  | 'reports'
  | 'shelters'
  | 'fleet'
  | 'radar2015'
  | 'heat'
  | 'photo'
  | 'terrain'
  | 'districts'
  | 'rail'
  | 'footprints'
  | 'incidents'
  | 'stations'
  | 'rainmodel'
  | 'windmodel'
  | 'heat7'
  | 'satday'
  | keyof typeof PLACE_KINDS;
interface Chosen {
  lat: number;
  lng: number;
  label?: string;
  nameTa?: string | null;
  kind?: string;
}
const yesterday = () => new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  L.latLng(a).distanceTo(L.latLng(b)) / 1000;
const text = (x: string) => {
  const e = document.createElement('span');
  e.textContent = x;
  return e;
};

/** Citizen reports are shown only after a person verified them, on a 1 km grid. Mapped places and outlines are volunteer data and are labelled so. */
export default function MapPanel() {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const shapes = useRef<L.LayerGroup | null>(null);
  const reports = useListing<Pub>('/reports/public');
  const facs = useListing<Fac>('/facilities');
  const alerts = useListing<Alert>('/alerts/active');
  const [bounds, setBounds] = useState<{ loading: boolean; error: string | null; value: AreaFC | null }>({
    loading: true,
    error: null,
    value: null,
  });
  useEffect(() => {
    let live = true;
    api<AreaFC>('/areas/geojson?level=district&simplify=0.002', { auth: false }).then(
      v => live && setBounds({ loading: false, error: null, value: v }),
      e => live && setBounds({ loading: false, error: (e as Error).message, value: null }),
    );
    return () => {
      live = false;
    };
  }, []);
  const site = useDark(),
    lang = useLang();
  const [style, setStyle] = useState<MapStyle>('auto');
  const dark = style === 'auto' ? site : style === 'dark';
  const { may, config } = useAuth();
  const intel = may('intel.read'),
    drills = may('simulation.access') && Boolean(config?.features.simulation);
  const incidents = useListing<Incident>(may('incidents.read') ? '/incidents' : null);
  const stations = useListing<Station>(
    may('hydrology.validation.read') ? '/validation/hydrology/stations' : null,
  );
  const at = (new URLSearchParams(window.location.search).get('at') ?? '').split(',').map(Number);
  const start = at[0] && at[1] ? { lat: at[0], lng: at[1] } : null;
  const [on, setOn] = useState<Set<Layer>>(
    () => new Set<Layer>(['incidents', 'risk', 'reports', 'shelters']),
  );
  const extra = useRef(new Map<Layer, L.Layer>());
  const pin = useRef<L.CircleMarker | null>(null);
  const [layerNote, setLayerNote] = useState<string | null>(null);
  const [places, setPlaces] = useState<GeoJSON.Feature<GeoJSON.Point>[]>([]);
  const [terrain, setTerrain] = useState<Terrain | null>(null);
  const [spot, setSpot] = useState<Chosen | null>(start);
  const near = useRef<L.LayerGroup | null>(null),
    me = useRef<L.LayerGroup | null>(null),
    frame = useRef<HTMLDivElement>(null),
    [full, setFull] = useState(false);
  const [local, setLocal] = useState(false);
  const [pic, setPic] = useState<LocalLayers | null>(null),
    picRef = useRef(pic);
  picRef.current = pic;
  const [photo, setPhoto] = useState(true);
  useEffect(() => {
    pic?.show(photo);
  }, [pic, photo]);
  const [wide] = useState(() => matchMedia('(min-width: 640px)').matches); // layers start closed on a phone, so the map is on the first screen
  const plan = useRoutePlan(),
    planRef = useRef(plan);
  planRef.current = plan;
  const routes = useRef<L.LayerGroup | null>(null);
  const mine = placeState(),
    home: [number, number] = mine.chosen ? [mine.spot.lat, mine.spot.lng] : [13.0827, 80.2707];
  const [here, setHere] = useState({ lat: home[0], lng: home[1] });
  const [ruler, setRuler] = useState<{ lat: number; lng: number }[] | null>(null),
    rulerRef = useRef(ruler);
  rulerRef.current = ruler;
  const [minute, setMinute] = useState(0);
  const [studio, setStudio] = useState<StudioResult | null>(null);
  const sim = useAction();
  const when0 = (m: number) => {
    setMinute(m);
    if (m && !studio)
      void sim.run(async () =>
        setStudio(
          (
            await api<{ result: StudioResult }>('/simulation/run', {
              method: 'POST',
              body: { kind: 'studio', params: STUDIO_START },
            })
          ).result,
        ),
      );
  };
  useEffect(() => {
    setMapStyle(style);
    return () => setMapStyle('auto');
  }, [style]);
  useEffect(() => {
    el.current?.classList.toggle('cursor-crosshair!', Boolean(plan.aim || ruler));
  }, [plan.aim, ruler]); // not through className: React would wipe the classes Leaflet adds

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, {
      center: start ? [start.lat, start.lng] : home,
      zoom: start ? 16 : 11,
      maxZoom: 19,
      preferCanvas: true,
      zoomControl: false,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(map.current);
    L.control.scale({ position: 'bottomleft', imperial: false }).addTo(map.current); // view only; not data
    const m = map.current; // online tiles are used only when this server has no map layers of its own
    addLocalLayers(m, true).then(
      p => {
        if (map.current === m) {
          setPic(p);
          setLocal(true);
        }
      },
      e => {
        // Only when the server answered that it has no layers. A lost connection must not send the viewed area elsewhere.
        if (map.current === m && e instanceof ApiError && e.status > 0)
          L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 19,
            attribution: '© OpenStreetMap contributors',
          }).addTo(m);
      },
    );
    const shade = m.createPane('shade');
    shade.style.zIndex = '340';
    m.createPane('dayphoto').style.zIndex = '346'; // over the land, under the lines
    m.on('click', e => {
      const { lat, lng } = e.latlng;
      if (rulerRef.current) setRuler([...rulerRef.current, { lat, lng }]);
      else if (!planRef.current.place(lat, lng)) {
        const f = picRef.current?.streets?.pick(e.latlng);
        setSpot(f ? { lat: f.lat, lng: f.lng, label: f.name, nameTa: f.nameTa, kind: f.kind } : { lat, lng });
      }
    });
    m.on('mousemove', e => setHere(e.latlng));
    m.on('move', () => setHere(m.getCenter()));
    routes.current = L.layerGroup().addTo(m);
    near.current = L.layerGroup().addTo(m);
    me.current = L.layerGroup().addTo(m);
    api<GeoJSON.FeatureCollection<GeoJSON.Point>>('/basemap/osm-infrastructure', { auth: false }).then(
      g => map.current === m && setPlaces(g.features),
      () => {},
    );
    loadTerrain().then(
      x => map.current === m && setTerrain(x),
      () => {},
    );
    shapes.current = L.layerGroup().addTo(map.current);
    layer.current = L.layerGroup().addTo(map.current);
    return () => {
      if (map.current) removeMap(map.current);
      map.current = null;
      extra.current.clear();
      pin.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // the chosen point
    const m = map.current;
    if (!m) return;
    pin.current?.remove();
    pin.current = spot
      ? L.circleMarker(spot, {
          radius: 10,
          color: dark ? '#fff' : EDGE,
          weight: 3,
          fillOpacity: 0,
          interactive: false,
        }).addTo(m)
      : null;
  }, [spot, dark]);
  useEffect(() => {
    // route, ruler and scenario squares
    const g = routes.current;
    if (!g) return;
    g.clearLayers();
    const step = minute ? studio?.steps.find(s => s.min === minute) : null,
      half = (studio?.tileDeg ?? 0) / 2;
    step?.tiles.forEach(x =>
      L.rectangle(
        [
          [x.lat - half, x.lng - half],
          [x.lat + half, x.lng + half],
        ],
        { stroke: false, fillColor: mark(), fillOpacity: 0.12 + 0.6 * x.share },
      )
        .bindTooltip(text(t('Exercise: modelled water on {0}% of this square', [Math.round(100 * x.share)])))
        .addTo(g),
    );
    drawRoute(g, plan, dark, Boolean(plan.aim || ruler));
    if (ruler?.length) {
      L.polyline(ruler, { color: '#d9a24a', weight: 3, dashArray: '6 6' }).addTo(g);
      ruler.forEach(p =>
        L.circleMarker(p, {
          radius: 4,
          color: EDGE,
          weight: 1,
          fillColor: '#d9a24a',
          fillOpacity: 1,
          interactive: false,
        }).addTo(g),
      );
    }
  }, [
    plan.from,
    plan.to,
    plan.avoid,
    plan.aim,
    plan.reply,
    plan.reach,
    plan.chosen,
    ruler,
    minute,
    studio,
    dark,
    lang,
  ]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (map.current && plan.reach)
      map.current.fitBounds(L.geoJSON(plan.reach.data).getBounds(), {
        padding: [30, 30],
        paddingTopLeft: matchMedia('(min-width: 1280px)').matches ? [440, 30] : [30, 30],
      });
  }, [plan.reach]);
  useEffect(() => {
    const m = map.current,
      o = plan.options[0];
    if (m && o)
      m.fitBounds(L.latLngBounds(o.geometry.coordinates.map(([x, y]) => [y, x] as [number, number])), {
        maxZoom: 15,
        padding: [60, 60],
        paddingTopLeft: matchMedia('(min-width: 1280px)').matches ? [440, 60] : [40, 40],
      });
  }, [plan.reply]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    // optional layers are fetched when first switched on
    const m = map.current;
    if (!m) return;
    const have = extra.current;
    for (const [k, l] of have) {
      l.remove();
      have.delete(k);
    }
    const put = (k: Layer, l: L.Layer) => {
      have.set(k, l);
      l.addTo(m);
      if (l instanceof L.GeoJSON) l.bringToBack();
    };
    let live = true;
    const urls: string[] = [];
    setLayerNote(null);
    const missing = () =>
      live && setLayerNote(t('A layer could not be loaded. It may not be installed on this server.'));
    const picture = (k: Layer, name: string, box: L.LatLngBoundsExpression, credit: string) =>
      apiBlobUrl(`/intel/science-image/${name}`).then(u => {
        urls.push(u);
        if (live) put(k, L.imageOverlay(u, box, { opacity: 0.85, attribution: credit }));
      });
    if (on.has('radar2015'))
      void api('/intel/science/s1-flood-2015')
        .then(r => {
          const s = r.result.scenes.find((x: any) => x.overlay);
          return (
            live && picture('radar2015', s.overlay, s.overlayBounds, 'Modified Copernicus Sentinel data 2015')
          );
        })
        .catch(missing);
    if (on.has('photo'))
      void api('/intel/science/s2-reservoirs-2019')
        .then(r => {
          const s = r.result.scenes.at(-1);
          return live && picture('photo', s.falseColour, s.bounds, 'Modified Copernicus Sentinel data 2019');
        })
        .catch(missing);
    if (on.has('heat'))
      void api('/intel/records?kind=fire_detection&limit=1000')
        .then(
          r =>
            live &&
            put(
              'heat',
              L.layerGroup(
                r.data.map((x: any) =>
                  L.circleMarker([x.lat, x.lon], {
                    radius: 5,
                    color: EDGE,
                    weight: 1,
                    fillColor: '#eb6834',
                    fillOpacity: 0.9,
                  }).bindTooltip(
                    text(
                      t('Heat seen by satellite on {0}. May be crop burning or industry.', [x.observedOn]),
                    ),
                  ),
                ),
              ),
            ),
        )
        .catch(missing);
    const open = <T,>(path: string) =>
      api<{ availability: string; data: T; fetchedAt: string }>(`/open/${path}`, { auth: false }).then(r => {
        if (r.availability !== 'available') throw new Error('unavailable');
        return r;
      });
    for (const [k, unit] of [
      ['rainmodel', 'mm'],
      ['windmodel', 'km/h'],
    ] as const)
      if (on.has(k))
        void open<
          {
            name: string;
            lat: number;
            lng: number;
            days: { rainMm: number | null; gustKmh: number | null }[];
          }[]
        >('weather/state')
          .then(
            r =>
              live &&
              put(
                k,
                L.layerGroup(
                  r.data.map(x => {
                    const v = Math.round(
                      k === 'rainmodel'
                        ? x.days.reduce((a, d) => a + (d.rainMm ?? 0), 0)
                        : Math.max(...x.days.map(d => d.gustKmh ?? 0)),
                    );
                    return L.marker([x.lat, x.lng], {
                      keyboard: false,
                      alt: `${t(x.name)}: ${v} ${unit}`,
                      icon: L.divIcon({ className: 'value-pin', html: String(v), iconSize: [34, 24] }),
                    }).bindTooltip(
                      text(
                        t(
                          k === 'rainmodel'
                            ? '{0}: {1} mm of rain in 3 days, by a weather model'
                            : '{0}: gusts up to {1} km/h in 3 days, by a weather model',
                          [t(x.name), v],
                        ),
                      ),
                    );
                  }),
                ),
              ),
          )
          .catch(missing);
    if (on.has('heat7'))
      void open<{ lat: number; lng: number; at: string; satellite: string }[]>('fires')
        .then(
          r =>
            live &&
            put(
              'heat7',
              L.layerGroup(
                r.data.map(x =>
                  L.circleMarker([x.lat, x.lng], {
                    radius: 5,
                    color: EDGE,
                    weight: 1,
                    fillColor: '#ff7a1a',
                    fillOpacity: 0.95,
                  }).bindTooltip(
                    text(t('Heat seen by satellite on {0}. May be crop burning or industry.', [when(x.at)])),
                  ),
                ),
              ),
            ),
        )
        .catch(missing);
    if (on.has('satday'))
      put(
        'satday',
        L.tileLayer(
          `${window.location.origin}/api/open/satellite/tile/truecolour/${yesterday()}/{z}/{x}/{y}`,
          {
            maxNativeZoom: 9,
            maxZoom: 19,
            opacity: 0.75,
            pane: 'dayphoto',
            bounds: [
              [6, 72],
              [16, 90],
            ],
            attribution: 'NASA EOSDIS GIBS',
          },
        ),
      );
    const lines = (k: Layer, file: string, style: L.PathOptions, tip?: (p: any) => string) =>
      void api<GeoJSON.FeatureCollection>(`/basemap/${file}`, { auth: false }).then(
        g =>
          live &&
          put(
            k,
            L.geoJSON(g, {
              style,
              pointToLayer: (f, ll) =>
                L.marker(ll, {
                  interactive: false,
                  keyboard: false,
                  icon: L.divIcon({ className: 'map-label', html: esc(f.properties.n) }),
                }),
              onEachFeature: (f, l) => {
                if (tip && f.geometry.type !== 'Point') l.bindTooltip(text(tip(f.properties)));
              },
            }),
          ),
        missing,
      );
    if (on.has('terrain')) {
      if (terrain)
        put(
          'terrain',
          L.imageOverlay('/api/basemap/terrain-hillshade.png', terrain.hillshadeBounds, {
            pane: 'shade',
            opacity: 0.6,
            attribution: 'Terrain: Copernicus DEM GLO-30 © DLR, Airbus; EU and ESA',
          }),
        );
    }
    if (on.has('districts'))
      lines(
        'districts',
        'osm-districts',
        { color: dark ? '#e7b152' : '#855000', weight: 1.5, dashArray: '5 4' },
        p => t('{0}: volunteer-drawn outline, not a verified boundary', [p.d.join(' / ')]),
      );
    if (on.has('rail'))
      lines(
        'rail',
        'osm-rail',
        { color: dark ? '#c9ced6' : '#33475b', weight: 1.5, dashArray: '2 4' },
        p => `${t('Railway')}${p.n ? `: ${p.n}` : ''}`,
      );
    if (on.has('footprints'))
      lines(
        'footprints',
        'osm-footprints',
        { color: dark ? '#e7ebef' : '#33475b', weight: 1, fillOpacity: 0.35 },
        p => `${nice(p.k)}: ${p.n ?? t('unnamed')}`,
      );
    for (const k of Object.keys(PLACE_KINDS))
      if (on.has(k))
        put(
          k,
          L.layerGroup(
            places
              .filter(p => p.properties!.k === k)
              .map(p =>
                L.circleMarker([p.geometry.coordinates[1], p.geometry.coordinates[0]], {
                  radius: 5,
                  color: EDGE,
                  weight: 1,
                  fillColor: PLACE_KINDS[k].colour,
                  fillOpacity: 1,
                }).bindTooltip(text(`${nice(k)}: ${p.properties!.n ?? t('unnamed')}. ${t(MAPPED)}`)),
              ),
          ),
        );
    if (on.has('stations'))
      put(
        'stations',
        L.layerGroup(
          (stations.value?.data ?? []).map(s =>
            L.circleMarker([s.lat, s.lon], {
              radius: 6,
              color: s.quantity === 'river_water_level_m' ? (dark ? '#e0702f' : '#c2571a') : mark(),
              weight: 2,
              fillOpacity: 0.35,
            }).bindTooltip(
              text(
                t('{0} ({1}{2}). Newest reading held: {3}. Not live, not approved.', [
                  s.name,
                  s.quantity === 'river_water_level_m' ? t('river level') : t('rain'),
                  s.river ? `, ${s.river}` : '',
                  s.lastLocal?.slice(0, 16),
                ]),
              ),
            ),
          ),
        ),
      );
    if (on.has('incidents'))
      put(
        'incidents',
        L.layerGroup(
          (incidents.value?.data ?? [])
            .filter(i => i.lat != null && i.status !== 'closed')
            .map(i => incidentMarker(i, () => go(`/app/respond/incidents?id=${i.id}`))),
        ),
      );
    if (on.has('fleet'))
      put(
        'fleet',
        L.layerGroup(
          (incidents.value?.data ?? [])
            .filter(i => i.lat != null && i.activeAllocations > 0)
            .map(i =>
              L.circleMarker([i.lat!, i.lng!], {
                radius: 16,
                color: mark(),
                weight: 3,
                fillOpacity: 0.15,
              }).bindTooltip(
                text(t('{0} stock records set aside for #{1}', [i.activeAllocations, i.number])),
              ),
            ),
        ),
      );
    return () => {
      live = false;
      urls.forEach(u => URL.revokeObjectURL(u));
    };
  }, [on, places, terrain, incidents.value, stations.value, dark, lang]);
  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    if (on.has('reports'))
      reports.value?.data.forEach(r =>
        L.circleMarker([r.lat, r.lng], {
          radius: 8,
          color: EDGE,
          weight: 1.5,
          fillColor: '#e0a63c',
          fillOpacity: 1,
        })
          .bindPopup(
            `<b>${esc(nice(r.hazardType))}</b> (${esc(t('human-verified report, approximate location'))})<br>${esc(r.summary ?? '')}<br><small>${when(r.createdAt)}</small>`,
          )
          .addTo(g),
      );
    if (on.has('shelters'))
      facs.value?.data.forEach(f => {
        if (f.lat != null && f.lng != null)
          L.marker([f.lat, f.lng], { title: f.name })
            .bindPopup(`<b>${esc(f.name)}</b> (${esc(nice(f.kind))})<br>${esc(nice(f.verification))}`)
            .addTo(g);
      });
  }, [reports.value, facs.value, on, lang]);
  useEffect(() => {
    // official alert polygons (as published) and verified boundaries (display-simplified, labelled)
    const g = shapes.current;
    if (!g) return;
    g.clearLayers();
    bounds.value?.features.forEach(f =>
      L.geoJSON(f, { style: { color: '#6b7a8d', weight: 1, fill: false } })
        .bindPopup(
          `<b>${esc(String((f.properties as any)?.name))}</b><br>${esc(t('Boundary source: {0}. Version: {1}.', [(f.properties as any)?.source, (f.properties as any)?.boundaryVersion ?? t('not stated')]))}<br><small>${esc(t('Shape simplified for display only.'))}</small>`,
        )
        .addTo(g),
    );
    if (on.has('risk'))
      alerts.value?.data.forEach(a => {
        if (a.polygon)
          L.geoJSON(a.polygon, { style: { color: '#d4543a', weight: 2, fillOpacity: 0.08 } })
            .bindPopup(
              `<b>${esc(a.event ?? t('Official alert'))}</b> (${esc(t('relayed, not verified by ResQNet'))})<br>${esc(t('Issued by {0}. Expires {1}.', [a.sender, a.expiresAt ? when(a.expiresAt) : t('unknown')]))}`,
            )
            .addTo(g);
      });
    g.eachLayer(l => (l as L.GeoJSON).bringToBack()); // areas can arrive after the markers; they must not cover them and take their clicks
  }, [bounds.value, alerts.value, on, lang]);

  const destinations = useMemo<Destination[]>(
    () =>
      (facs.value?.data ?? [])
        .filter(f => f.lat != null && ['shelter', 'hospital'].includes(f.kind))
        .map(f => ({ id: f.id, label: f.name, lat: f.lat!, lng: f.lng!, group: 'verified' as const })),
    [facs.value],
  );
  const direct = (f: Fac) => {
    plan.setTo({ lat: f.lat!, lng: f.lng!, label: f.name });
    const d = document.getElementById('route-card') as HTMLDetailsElement;
    d.open = true;
    d.scrollIntoView({ block: 'center' });
    d.querySelector('summary')?.focus();
  };
  const toggle = (k: Layer) =>
    setOn(o => {
      const n = new Set(o);
      if (!n.delete(k)) n.add(k);
      return n;
    });
  const show = (h: { label: string; lat: number; lng: number; hit?: PlaceHit }) => {
    near.current?.clearLayers();
    setSpot({
      lat: h.lat,
      lng: h.lng,
      label: h.label,
      nameTa: h.hit?.nameTa,
      kind: h.hit?.detail && h.hit.detail !== 'yes' ? h.hit.detail : h.hit?.kind,
    });
    map.current?.setView([h.lat, h.lng], h.hit?.kind === 'locality' ? 15 : 17);
  };
  const list = (rows: PlaceHit[], k: NearbyKind) => {
    near.current?.clearLayers();
    rows.forEach((h, i) =>
      L.marker([h.lat, h.lng], {
        alt: `${i + 1}. ${h.name}`,
        icon: L.divIcon({ className: 'near-pin', html: String(i + 1), iconSize: [24, 24] }),
      })
        .bindTooltip(text(h.name))
        .on('click', e => {
          L.DomEvent.stopPropagation(e);
          show({ label: h.name, lat: h.lat, lng: h.lng, hit: h });
        })
        .addTo(near.current!)
        .getElement()
        ?.style.setProperty('--pin', NEARBY[k].colour),
    );
  };
  const here1 = (p: { lat: number; lng: number; accuracy: number }) => {
    me.current?.clearLayers();
    L.circle(p, {
      radius: Math.min(p.accuracy, 3000),
      color: mark(),
      weight: 1,
      fillOpacity: 0.12,
      interactive: false,
    }).addTo(me.current!);
    L.circleMarker(p, {
      radius: 7,
      color: '#fff',
      weight: 3,
      fillColor: '#1f7fd1',
      fillOpacity: 1,
      interactive: false,
    }).addTo(me.current!);
    setSpot({ lat: p.lat, lng: p.lng, label: t('Your position') });
    map.current?.setView(p, 16);
    plan.setFrom({ lat: p.lat, lng: p.lng, label: t('My location') });
  };
  useEffect(() => {
    const f = () => {
      setFull(document.fullscreenElement === frame.current);
      setTimeout(() => map.current?.invalidateSize(), 60);
    };
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);
  const live = config?.features.openData !== false;
  const LAYERS: [Layer, string, boolean][] = [
    [
      'incidents',
      `${t('Open incidents')}${incidents.value ? ` (${incidents.value.data.filter(i => i.status !== 'closed').length})` : ''}`,
      may('incidents.read'),
    ],
    ['stations', t('River and rain gauges'), may('hydrology.validation.read')],
    ['rainmodel', t('Rain in the next 3 days (weather model)'), live],
    ['windmodel', t('Strongest gust in 3 days (weather model)'), live],
    ['heat7', t('Heat seen from space, last 7 days'), live],
    ['satday', t('Satellite picture of {0}', [yesterday()]), live],
    ...Object.keys(PLACE_KINDS).map((k): [Layer, string, boolean] => [k, t(PLACE_KINDS[k].label), true]),
    ['footprints', t('Public building outlines'), true],
    ['rail', t('Railways'), true],
    ['terrain', t('Terrain shading'), true],
    ['districts', t('District outlines (unverified)'), true],
  ];
  const chip = (k: Layer, label: string) => (
    <button
      key={k}
      aria-pressed={on.has(k)}
      onClick={() => toggle(k)}
      className={`min-h-8 border px-2.5 text-xs font-medium ${on.has(k) ? 'border-brand bg-brand text-ink' : 'border-op-border text-text-muted hover:border-brand hover:text-text'}`}
    >
      {label}
    </button>
  );
  const CHIPS: [Layer, string, boolean][] = [
    ['risk', t('Risk zones'), true],
    ['stations', t('Sensors'), may('hydrology.validation.read')],
    ['fleet', t('Fleet units'), may('incidents.read')],
    ['shelters', t('Shelters'), true],
    ['hospital', t('Hospitals'), true],
    ['reports', t('Citizen reports'), true],
    ['radar2015', t('Satellite radar (2015)'), intel],
    ['heat', t('VIIRS heat detections'), intel],
  ];
  const seg = (x: boolean) =>
    `min-h-8 rounded-md px-2.5 text-xs font-medium ${x ? 'bg-brand text-ink' : 'text-text-muted hover:text-text'}`;
  const length = ruler ? ruler.slice(1).reduce((a, p, i) => a + km(ruler[i], p), 0) : 0;
  const card = 'border border-op-border bg-surface/95 p-3 xl:shadow-xl';
  const official = (
    <section aria-labelledby="mp-a">
      <h2 id="mp-a" className="mb-1 text-sm font-semibold">
        {t('Official alerts relayed from ingested sources')}
      </h2>
      <DataGate label={t('Official alerts')} state={alerts}>
        {rows => (
          <>
            <p className="mb-1 text-xs text-text-muted">
              {t((alerts.value as unknown as { notice?: string })?.notice ?? '')}
            </p>
            <ul className="space-y-2 text-sm">
              {rows.map(a => (
                <li key={a.id} className="border border-warning/40 p-2">
                  <b>{a.event ?? t('Alert')}</b>{' '}
                  {a.severity ? <>{t('· severity {0}', [a.severity])}</> : null}{' '}
                  {a.urgency ? <>{t('· urgency {0}', [a.urgency])}</> : null}{' '}
                  {a.certainty ? <>{t('· certainty {0}', [a.certainty])}</> : null}
                  <br />
                  {a.headline && <span className="font-medium">{a.headline}</span>}
                  {a.description && <p className="whitespace-pre-line">{a.description}</p>}
                  {a.instruction && (
                    <p className="whitespace-pre-line">
                      <b>{t('Instruction as published:')}</b> {a.instruction}
                    </p>
                  )}
                  <p className="text-xs text-text-muted">
                    {t(
                      'Area: {0} · language {1} (original text) · issued by {2} · sent {3} · valid until {4}',
                      [
                        a.areaDesc ?? t('not stated'),
                        a.language ?? t('not stated'),
                        a.sender,
                        when(a.sentAt),
                        a.expiresAt ? when(a.expiresAt) : t('not stated'),
                      ],
                    )}
                  </p>
                </li>
              ))}
            </ul>
          </>
        )}
      </DataGate>
      <p className="mt-1 text-xs text-text-muted">
        {t(
          (alerts.value as unknown as { caveat?: string })?.caveat ??
            'No alert source is enabled yet. Absence of alerts here does NOT mean there is no hazard; check official channels and call 112 in an emergency.',
        )}
      </p>
    </section>
  );
  return (
    <div className="space-y-6">
      <div ref={frame} className="map-frame border-b border-op-border bg-bg">
        <div
          role="toolbar"
          aria-label={t('Map tools')}
          className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-op-border bg-surface px-3 py-2"
        >
          <div
            role="group"
            aria-label={t('Map style')}
            className="flex items-center gap-1 max-sm:w-full max-sm:overflow-x-auto max-sm:*:shrink-0 sm:flex-wrap"
          >
            <span aria-hidden className="mr-1 text-xs text-text-muted">
              {t('Map style')}
            </span>
            {(
              [
                ['auto', t('Auto')],
                ['dark', t('Dark')],
                ['light', t('Streets')],
              ] as [MapStyle, string][]
            ).map(([k, l]) => (
              <button
                key={k}
                aria-pressed={style === k}
                className={seg(style === k)}
                onClick={() => setStyle(k)}
              >
                {l}
              </button>
            ))}
            <button
              aria-pressed={on.has('terrain')}
              className={seg(on.has('terrain'))}
              onClick={() => toggle('terrain')}
            >
              {t('Terrain')}
            </button>
            {pic?.date && (
              <button aria-pressed={photo} className={seg(photo)} onClick={() => setPhoto(!photo)}>
                {t('Satellite photo of Chennai ({0})', [pic.date])}
              </button>
            )}
            {intel && (
              <button
                aria-pressed={on.has('photo')}
                className={seg(on.has('photo'))}
                onClick={() => {
                  toggle('photo');
                  if (!on.has('photo')) map.current?.setView([13.09, 80.05], 11);
                }}
              >
                {t('Satellite (2019, west side)')}
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button className={btn} onClick={() => map.current?.setView(home, 13)}>
              <Crosshair size={13} aria-hidden className="inline" /> {t('Centre')}
            </button>
            <button className={btn} onClick={() => map.current?.setView([10.9, 78.4], 7)}>
              {t('All Tamil Nadu')}
            </button>
            <HereButton onHere={here1} />
            {document.fullscreenEnabled && (
              <button
                className={btn}
                aria-pressed={full}
                onClick={() => void (full ? document.exitFullscreen() : frame.current?.requestFullscreen())}
              >
                {full ? (
                  <Minimize2 size={13} aria-hidden className="inline" />
                ) : (
                  <Maximize2 size={13} aria-hidden className="inline" />
                )}{' '}
                {full ? t('Leave full screen') : t('Full screen')}
              </button>
            )}
            <button
              aria-pressed={Boolean(ruler)}
              className={`${btn} ${ruler ? 'border-warning! text-warning' : ''}`}
              onClick={() => setRuler(ruler ? null : [])}
            >
              <Ruler size={13} aria-hidden className="inline" /> {t('Ruler')}
            </button>
          </div>
          <div
            role="group"
            aria-label={t('Quick layers')}
            className="flex items-center gap-1.5 max-sm:w-full max-sm:overflow-x-auto max-sm:*:shrink-0 sm:flex-wrap"
          >
            <span aria-hidden className="flex items-center gap-1 text-xs text-text-muted">
              <Layers size={13} />
              {t('Layers')}
            </span>
            {CHIPS.filter(x => x[2]).map(([k, l]) => chip(k, l))}
          </div>
        </div>
        <div className="relative isolate">
          <div
            ref={el}
            className={`h-[60vh] min-h-80 w-full xl:h-[calc(100vh-11rem)] xl:min-h-[40rem]`}
            style={style === 'auto' ? undefined : { colorScheme: style }}
            role="application"
            aria-label={t('Map of human-verified reports and verified facilities')}
          />
          <div className="space-y-3 p-3 xl:pointer-events-none xl:absolute xl:inset-y-0 xl:left-0 xl:z-[1000] xl:w-[25rem] xl:overflow-y-auto xl:*:pointer-events-auto">
            {ruler && (
              <p role="status" className={`${card} text-sm`}>
                {ruler.length < 2
                  ? t('Ruler: select two or more points on the map.')
                  : t('Straight-line length: {0} km', [length.toFixed(2)])}{' '}
                {ruler.length > 0 && (
                  <button className="underline" onClick={() => setRuler([])}>
                    {t('Start again')}
                  </button>
                )}
              </p>
            )}
            {drills && (
              <div className={card}>
                <div
                  role="group"
                  aria-label={t('Scenario timeline')}
                  className="flex flex-wrap items-center gap-1"
                >
                  <Clock size={14} aria-hidden className="text-brand" />
                  <span aria-hidden className="mr-1 text-xs text-text-muted">
                    {t('Timeline')}
                  </span>
                  {(
                    [
                      [0, t('Now')],
                      [30, '+30m'],
                      [60, '+1h'],
                      [120, '+2h'],
                    ] as [number, string][]
                  ).map(([m, l]) => (
                    <button
                      key={m}
                      aria-pressed={minute === m}
                      className={seg(minute === m)}
                      onClick={() => when0(m)}
                    >
                      {l}
                    </button>
                  ))}
                </div>
                {minute > 0 && (
                  <div className="mt-2 space-y-2">
                    {sim.busy && (
                      <p role="status" className="text-sm">
                        {t('Running the scenario…')}
                      </p>
                    )}
                    {sim.note}
                    {studio && (
                      <>
                        <Hypothetical>
                          {t(
                            'Water that would collect in the starting scenario of the simulation page. It is not a forecast.',
                          )}
                        </Hypothetical>
                        <p className="text-sm">
                          {t(
                            '{0} mm/h of rain, {1} m³/s released: modelled water on {2} km² after {3} minutes.',
                            [
                              STUDIO_START.rainMmHr,
                              STUDIO_START.releaseM3s,
                              studio.steps.find(s => s.min === minute)?.km2 ?? 0,
                              minute,
                            ],
                          )}
                        </p>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
            <details id="route-card" open={wide} className={card}>
              <summary className="cursor-pointer font-bold">
                <Navigation size={15} aria-hidden className="mr-1 inline text-brand" />
                {t('Route planner')}
              </summary>
              <div className="mt-3">
                <RouteCard plan={plan} destinations={destinations} />
              </div>
            </details>
          </div>
          <div className="space-y-3 p-3 xl:pointer-events-none xl:absolute xl:right-0 xl:top-0 xl:z-[1000] xl:max-h-[calc(100%-9rem)] xl:w-[19rem] xl:overflow-y-auto xl:*:pointer-events-auto">
            <div className={card}>
              <PlaceSearch
                near={here}
                onPick={show}
                extra={[
                  ...(stations.value?.data ?? []).map(s => ({
                    label: s.name,
                    detail: t('gauge'),
                    lat: s.lat,
                    lng: s.lon,
                  })),
                  ...places
                    .filter(p => p.properties!.n)
                    .map(p => ({
                      label: p.properties!.n as string,
                      detail: nice(p.properties!.k),
                      lat: p.geometry.coordinates[1],
                      lng: p.geometry.coordinates[0],
                    })),
                ]}
              />
            </div>
            {spot ? (
              <Spot
                key={`${spot.lat},${spot.lng}`}
                spot={spot}
                places={places}
                terrain={terrain}
                onList={list}
                onGo={h => {
                  map.current?.setView([h.lat, h.lng], 17);
                }}
                onClose={() => {
                  setSpot(null);
                  near.current?.clearLayers();
                }}
                onRoute={to => {
                  plan.setTo(
                    to ?? {
                      lat: spot.lat,
                      lng: spot.lng,
                      label: spot.label ?? `${spot.lat.toFixed(4)}, ${spot.lng.toFixed(4)}`,
                    },
                  );
                  const d = document.getElementById('route-card') as HTMLDetailsElement;
                  d.open = true;
                }}
              />
            ) : (
              <p className="text-sm text-text-muted xl:hidden">
                {t('Select a point on the map to see what is near it.')}
              </p>
            )}
            <details className={card}>
              <summary className="cursor-pointer font-semibold">{t('Map layers')}</summary>
              <fieldset className="mt-2 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2 xl:grid-cols-1">
                <legend className="sr-only">{t('Map layers')}</legend>
                {LAYERS.filter(x => x[2]).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-1.5">
                    <input type="checkbox" checked={on.has(k)} onChange={() => toggle(k)} />
                    {PLACE_KINDS[k] && (
                      <span
                        aria-hidden
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ background: PLACE_KINDS[k].colour }}
                      />
                    )}
                    {label}
                  </label>
                ))}
              </fieldset>
              <div className="mt-3">
                <OfflineCopy />
              </div>
            </details>
            {on.has('districts') && (
              <p role="note" className={`${card} text-sm text-warning`}>
                {t(
                  'Dashed district outlines are drawn by OpenStreetMap volunteers. They are not verified government boundaries, and reports are never assigned with them.',
                )}
              </p>
            )}
            {layerNote && (
              <p role="alert" className={`${card} text-sm`}>
                {layerNote}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-op-border bg-surface px-4 py-2 text-xs text-text-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 border-2 border-critical" />
            {t('Risk zones')}
          </span>
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#e0a63c]" />
            {t('Citizen reports')}
          </span>
          {drills && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 bg-info/60" />
              {t('Scenario water')}
            </span>
          )}
          {intel && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#eb6834]" />
              {t('VIIRS heat detections')}
            </span>
          )}
          <span className="ml-auto">
            {t('Coordinates')}:{' '}
            <b className="font-mono font-normal text-text">
              {here.lat.toFixed(4)}° N, {here.lng.toFixed(4)}° E
            </b>
          </span>
        </div>
      </div>
      <div className="space-y-6 px-4 pb-5 lg:px-6">
        <div>
          {local && (
            <p className="text-xs text-text-muted" data-testid="map-local">
              {pic?.streets
                ? t(
                    'Streets, buildings and places for all of Tamil Nadu, drawn from this server. Map data is from OpenStreetMap volunteers and is not certified by any government.',
                  )
                : t(
                    'Map drawn from layers stored on this server. Street detail covers Chennai only. Outlines are not verified government boundaries.',
                  )}
            </p>
          )}
          <p className="text-sm text-text-muted">
            {t(
              'No official live warning, river-gauge or hazard source is connected to this map. The rain and wind layers come from weather models and the pictures from satellites. An empty map does not mean there is no hazard.',
            )}
          </p>
        </div>
        {Boolean(alerts.value?.data.length) && official}
        <Fold icon={Layers} title={t('Alerts, boundaries, reports and facilities on record')}>
          <div className="space-y-6">
            {!alerts.value?.data.length && official}
            <section aria-labelledby="mp-b">
              <h2 id="mp-b" className="mb-1 text-sm font-semibold">
                {t('Administrative boundaries')}
              </h2>
              {bounds.loading ? (
                <p role="status" className="text-sm text-text-muted">
                  {t('Loading boundaries…')}
                </p>
              ) : bounds.error || !bounds.value ? (
                <p role="alert" className="text-sm">
                  <StateBadge state="unavailable" /> {t('Boundaries unavailable: {0}.', [bounds.error])}
                </p>
              ) : bounds.value.features.length === 0 ? (
                <p className="text-sm">
                  <StateBadge state="none on record" />{' '}
                  {t(
                    'No verified official district boundaries are loaded, so none are drawn and no point can be assigned to a district. This is a coverage gap.',
                  )}
                </p>
              ) : (
                <p className="text-sm">
                  {t(
                    config?.demo || config?.training
                      ? 'Practice areas shown: {0}. Their outlines are made up and are not district borders.'
                      : "Verified district boundaries shown: {0}. Source and version are in each outline's popup. Outlines are simplified for display only.",
                    [bounds.value.features.length],
                  )}
                </p>
              )}
            </section>
            <div className="grid gap-3 md:grid-cols-2">
              <section aria-labelledby="mp-r">
                <h2 id="mp-r" className="mb-1 text-sm font-semibold">
                  {t('Human-verified reports')} <StateBadge state="verified" />
                </h2>
                <DataGate label={t('Verified reports')} state={reports}>
                  {rows => (
                    <ul className="space-y-1 text-sm">
                      {rows.map(r => (
                        <li key={r.id}>
                          {nice(r.hazardType)}: {r.summary ?? t('no summary')}{' '}
                          <SourceLine
                            source={t('ResQNet citizen report, reviewed by an authorised person')}
                            observedAt={r.createdAt}
                          />
                        </li>
                      ))}
                    </ul>
                  )}
                </DataGate>
              </section>
              <section aria-labelledby="mp-f">
                <h2 id="mp-f" className="mb-1 text-sm font-semibold">
                  {t('Verified facilities')}
                </h2>
                <p className="mb-1 text-xs text-text-muted">
                  {t(
                    'A listing means the facility is registered, not that it is open or has space. Call ahead; in an emergency call 112.',
                  )}
                </p>
                <DataGate label={t('Facilities')} state={facs}>
                  {rows => (
                    <ul className="space-y-1 text-sm">
                      {rows.map(f => (
                        <li key={f.id}>
                          {f.name} ({nice(f.kind)}){' '}
                          <StateBadge state={f.verification === 'verified' ? 'verified' : 'unverified'} />
                          {f.capacityAvailable != null ? (
                            <>
                              {' '}
                              {t('· reported capacity {0} as of {1}', [
                                f.capacityAvailable,
                                f.capacityAsOf ? when(f.capacityAsOf) : t('unknown time'),
                              ])}
                            </>
                          ) : (
                            <> {t('· availability unknown')}</>
                          )}{' '}
                          {t('· status {0}', [nice(f.operationalStatus ?? 'unknown')])}
                          {f.lat != null && (
                            <button className="ml-2 underline" onClick={() => direct(f)}>
                              {t('Directions')}
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </DataGate>
              </section>
            </div>
          </div>
        </Fold>
      </div>
    </div>
  );
}
/** What lies at and around a chosen point: its name or address, ground height and services near it. */
function Spot({
  spot,
  terrain,
  places,
  onClose,
  onRoute,
  onGo,
  onList,
}: {
  onRoute: (to?: { lat: number; lng: number; label: string }) => void;
  spot: Chosen;
  places: GeoJSON.Feature<GeoJSON.Point>[];
  terrain: Terrain | null;
  onClose: () => void;
  onGo: (h: PlaceHit) => void;
  onList: (h: PlaceHit[], k: NearbyKind) => void;
}) {
  const h = terrain && heightAt(terrain, spot.lat, spot.lng),
    lang = useLang(),
    address = addressText(useAddress(spot), lang),
    [near, setNear] = useState(false);
  const first = ['hospital', 'fire_station', 'police'].flatMap(k => {
    const b = places
      .filter(p => p.properties!.k === k && (k !== 'hospital' || emergencyLikely(p.properties!.n)))
      .map(p => ({
        n: p.properties!.n as string | null,
        d: km(spot, { lat: p.geometry.coordinates[1], lng: p.geometry.coordinates[0] }),
      }))
      .sort((a, z) => a.d - z.d)[0];
    return b && b.d < 50 ? [`${nice(k)}: ${b.n ?? t('unnamed')}, ${b.d.toFixed(1)} km`] : [];
  });
  return (
    <section
      aria-label={t('Selected point')}
      data-testid="map-spot"
      className="border border-brand bg-surface/95 p-3 text-sm"
    >
      <p>
        <b className="wrap-anywhere">{(lang === 'ta' && spot.nameTa) || spot.label || t('Selected point')}</b>
        {spot.kind && <span className="text-text-muted"> · {nice(spot.kind)}</span>}
      </p>
      {spot.nameTa && lang !== 'ta' && <p lang="ta">{spot.nameTa}</p>}
      {address && <p data-testid="map-address">{address}</p>}
      <p className="text-xs text-text-muted">
        <span className="font-mono">
          {spot.lat.toFixed(5)}, {spot.lng.toFixed(5)}
        </span>
        {h != null ? t(' · about {0} m above sea level (includes roofs and trees)', [h.toFixed(0)]) : ''}
      </p>
      {first.length > 0 && (
        <p className="mt-1 text-xs">
          {t('Nearest mapped, in a straight line: {0}.', [first.join('; ')])}{' '}
          <span className="text-text-muted">{t(MAPPED)}</span>
        </p>
      )}
      <div className="mt-2 flex flex-wrap gap-2">
        <button className={btn} onClick={() => reportAt(spot)}>
          {t('Report an incident here')}
        </button>
        <button className={btn} onClick={() => onRoute()}>
          {t('Route here')}
        </button>
        <button className={btn} aria-expanded={near} onClick={() => setNear(!near)}>
          {t('What is near')}
        </button>
        <button
          className={btn}
          onClick={() => go(`/app/hazards/weather?at=${spot.lat.toFixed(3)},${spot.lng.toFixed(3)}`)}
        >
          {t('Weather here')}
        </button>
        <button className={btn} onClick={onClose}>
          {t('Clear')}
        </button>
      </div>
      {near && (
        <div className="mt-3 border-t border-op-border pt-3">
          <Nearby
            at={spot}
            onList={onList}
            onShow={onGo}
            onRoute={x => onRoute({ lat: x.lat, lng: x.lng, label: x.name })}
          />
        </div>
      )}
    </section>
  );
}
const TILE_AREAS = [
  { key: 'city', name: 'Chennai with all streets', box: [80.05, 12.82, 80.34, 13.24], top: 14 },
  { key: 'state', name: 'Tamil Nadu, towns and main roads', box: [76.1, 7.9, 80.5, 13.7], top: 10 },
] as const;
const tileOf = (lng: number, lat: number, z: number): [number, number] => [
  Math.floor(((lng + 180) / 360) * 2 ** z),
  Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z),
];
const tileList = ([w, s, e, n]: readonly number[], top: number) => {
  const out: string[] = [];
  for (let z = 5; z <= top; z++) {
    const [x0, y0] = tileOf(w, n, z),
      [x1, y1] = tileOf(e, s, z);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.push(`tiles/${z}/${x}/${y}`);
  }
  return out;
};
/** Fetches map pieces through the service worker, which keeps them for use without a connection. */
export function OfflineCopy() {
  const [st, setSt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false),
    [streets, setStreets] = useState(false);
  useEffect(() => {
    void streetInfo().then(i => setStreets(Boolean(i)));
  }, []);
  if (!('serviceWorker' in navigator)) return null;
  async function save(files: readonly string[]) {
    setBusy(true);
    let ok = 0,
      done = 0;
    if (!navigator.serviceWorker.controller)
      await Promise.race([
        new Promise(r => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true })),
        new Promise(r => setTimeout(r, 15_000)),
      ]);
    if (!navigator.serviceWorker.controller) {
      setSt(t('Reload this page once, then try again.'));
      setBusy(false);
      return;
    }
    const left = [...files],
      one = async () => {
        for (let l = left.shift(); l; l = left.shift()) {
          try {
            const r = await fetch(`/api/basemap/${l}`);
            if (r.ok) {
              await r.arrayBuffer();
              ok++;
            }
          } catch {
            /* counted below */
          }
          if (++done % 10 === 0 || done === files.length)
            setSt(t('Saving {0} of {1}…', [done, files.length]));
        }
      };
    await Promise.all(Array.from({ length: 6 }, one));
    await Promise.all([
      import('./TwinPanel').catch(() => {}),
      import('./ReadyPanel').catch(() => {}),
      import('./City3D').catch(() => {}),
      import('../../lib/streetMap').catch(() => {}),
    ]);
    const own = [
      ...new Set(
        performance
          .getEntriesByType('resource')
          .map(x => new URL(x.name))
          .filter(u => u.origin === location.origin && /^\/(assets|brand)\//.test(u.pathname))
          .map(u => u.pathname),
      ),
    ];
    await Promise.all(
      own.map(u =>
        fetch(u).then(
          r => r.arrayBuffer(),
          () => null,
        ),
      ),
    ); // files that came before the worker did
    setSt(
      ok === files.length
        ? t('Saved. The map and 3D view open without a connection on this device.')
        : t('{0} of {1} layers saved. The rest are not available from this server.', [ok, files.length]),
    );
    setBusy(false);
  }
  return (
    <div className="space-y-2 text-sm">
      <p className="font-semibold">{t('Keep a map on this device')}</p>
      <div className="flex flex-wrap gap-2">
        <button disabled={busy} className={btn} onClick={() => void save(OFFLINE_LAYERS)}>
          {t('Save map for offline use (about 4 MB)')}
        </button>
        {streets &&
          TILE_AREAS.map(a => (
            <button
              key={a.key}
              disabled={busy}
              className={btn}
              onClick={() => void save([...OFFLINE_LAYERS, 'tiles/info', ...tileList(a.box, a.top)])}
            >
              {t(a.name)}
            </button>
          ))}
      </div>
      {st && <p role="status">{st}</p>}
    </div>
  );
}
const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
