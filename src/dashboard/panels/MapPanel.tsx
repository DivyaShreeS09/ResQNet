import React, { useEffect, useRef, useState } from 'react';
import { nice, t, useLang, when } from '../../lib/i18n';
import L from 'leaflet';
import { api, ApiError } from '../../lib/api';
import { addLocalLayers, EDGE, incidentMarker, mark } from '../../lib/localMap';
import { useListing } from '../../lib/useApi';
import { useAuth } from '../../lib/auth';
import { go } from '../../lib/router';
import { heightAt, loadTerrain, OFFLINE_LAYERS, type Terrain } from '../../lib/terrain';

import { useDark } from '../../lib/theme';
import { btn, field } from '../../components/ui';
import { MAPPED, PLACE_KINDS } from '../../shared/places';
import type { Incident } from './IncidentsPanel';
import { DataGate, SourceLine, StateBadge } from '../../components/Provenance';

interface Pub { id: string; hazardType: string; summary: string | null; lat: number; lng: number; createdAt: string }
interface Alert { id: string; identifier: string; sender: string; sentAt: string; event: string | null; severity: string | null; urgency: string | null; certainty: string | null; effectiveAt: string | null; expiresAt: string | null; headline: string | null; description: string | null; instruction: string | null; language: string | null; areaDesc: string | null; polygon: GeoJSON.Geometry | null; sourceUrl: string | null }
interface AreaFC { availability: string; reason?: string; features: GeoJSON.Feature[]; displaySimplification: unknown }
interface Fac { id: string; kind: string; name: string; lat: number | null; lng: number | null; verification: string; capacityAvailable: number | null; capacityAsOf: string | null; operationalStatus: string | null }

interface Station { id: string; name: string; quantity: string; river: string | null; lat: number; lon: number; lastLocal: string }
type Layer = 'terrain' | 'districts' | 'rail' | 'footprints' | 'incidents' | 'stations' | keyof typeof PLACE_KINDS;
interface Hit { label: string; detail: string; lat: number; lng: number }
const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => L.latLng(a).distanceTo(L.latLng(b)) / 1000;
const text = (x: string) => { const e = document.createElement('span'); e.textContent = x; return e; };

/** Citizen reports are shown only after a person verified them, on a 1 km grid. Mapped places and outlines are volunteer data and are labelled so. */
export default function MapPanel() {
  const el = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null); const layer = useRef<L.LayerGroup | null>(null); const shapes = useRef<L.LayerGroup | null>(null);
  const reports = useListing<Pub>('/reports/public'); const facs = useListing<Fac>('/facilities');
  const alerts = useListing<Alert>('/alerts/active'); const [bounds, setBounds] = useState<{ loading: boolean; error: string | null; value: AreaFC | null }>({ loading: true, error: null, value: null });
  useEffect(() => { let live = true; api<AreaFC>('/areas/geojson?level=district&simplify=0.002', { auth: false }).then(v => live && setBounds({ loading: false, error: null, value: v }), e => live && setBounds({ loading: false, error: (e as Error).message, value: null })); return () => { live = false; }; }, []);
  const dark = useDark(), lang = useLang(); const { may } = useAuth(); const incidents = useListing<Incident>(may('incidents.read') ? '/incidents' : null); const stations = useListing<Station>(may('hydrology.validation.read') ? '/validation/hydrology/stations' : null);
  const at = (new URLSearchParams(window.location.search).get('at') ?? '').split(',').map(Number); const start = at[0] && at[1] ? { lat: at[0], lng: at[1] } : null;
  const [on, setOn] = useState<Set<Layer>>(() => new Set<Layer>(['incidents'])); const extra = useRef(new Map<Layer, L.Layer>()); const pin = useRef<L.CircleMarker | null>(null); const [layerNote, setLayerNote] = useState<string | null>(null);
  const [places, setPlaces] = useState<GeoJSON.Feature<GeoJSON.Point>[]>([]); const [terrain, setTerrain] = useState<Terrain | null>(null); const [spot, setSpot] = useState<{ lat: number; lng: number; label?: string } | null>(start);
  const [local, setLocal] = useState(false); const [wide] = useState(() => matchMedia('(min-width: 640px)').matches);   // layers start closed on a phone, so the map is on the first screen
  const [route, setRoute] = useState<{ text: string; tone: 'ok' | 'warn' | 'bad' } | null>(null);

  useEffect(() => {
    if (!el.current || map.current) return;
    map.current = L.map(el.current, { center: start ? [start.lat, start.lng] : [13.0827, 80.2707], zoom: start ? 14 : 11, maxZoom: 18, preferCanvas: true });   // view only; not data
    const m = map.current;   // online tiles are used only when this server has no map layers of its own
    addLocalLayers(m, true).then(() => { if (map.current === m) setLocal(true); }, () => { if (map.current === m) L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap contributors' }).addTo(m); });
    const shade = m.createPane('shade'); shade.style.zIndex = '340';   // over the land, under the lines
    m.on('click', e => setSpot({ lat: e.latlng.lat, lng: e.latlng.lng }));
    api<GeoJSON.FeatureCollection<GeoJSON.Point>>('/basemap/osm-infrastructure', { auth: false }).then(g => map.current === m && setPlaces(g.features), () => {}); loadTerrain().then(x => map.current === m && setTerrain(x), () => {});
    shapes.current = L.layerGroup().addTo(map.current); layer.current = L.layerGroup().addTo(map.current);
    return () => { map.current?.remove(); map.current = null; extra.current.clear(); pin.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {   // the chosen point
    const m = map.current; if (!m) return; pin.current?.remove(); pin.current = spot ? L.circleMarker(spot, { radius: 10, color: dark ? '#fff' : EDGE, weight: 3, fillOpacity: 0, interactive: false }).addTo(m) : null;
  }, [spot, dark]);
  useEffect(() => {   // optional layers are fetched when first switched on
    const m = map.current; if (!m) return; const have = extra.current; for (const [k, l] of have) { l.remove(); have.delete(k); }
    const put = (k: Layer, l: L.Layer) => { have.set(k, l); l.addTo(m); if (l instanceof L.GeoJSON) l.bringToBack(); }; let live = true; setLayerNote(null);
    const lines = (k: Layer, file: string, style: L.PathOptions, tip?: (p: any) => string) => void api<GeoJSON.FeatureCollection>(`/basemap/${file}`, { auth: false }).then(g => live && put(k, L.geoJSON(g, { style, pointToLayer: (f, ll) => L.marker(ll, { interactive: false, keyboard: false, icon: L.divIcon({ className: 'map-label', html: esc(f.properties.n) }) }), onEachFeature: (f, l) => { if (tip && f.geometry.type !== 'Point') l.bindTooltip(text(tip(f.properties))); } })), () => live && setLayerNote(t('A layer could not be loaded. It may not be installed on this server.')));
    if (on.has('terrain')) { if (terrain) put('terrain', L.imageOverlay('/api/basemap/terrain-hillshade.png', terrain.hillshadeBounds, { pane: 'shade', opacity: 0.6, attribution: 'Terrain: Copernicus DEM GLO-30 © DLR, Airbus; EU and ESA' })); }
    if (on.has('districts')) lines('districts', 'osm-districts', { color: dark ? '#e7b152' : '#855000', weight: 1.5, dashArray: '5 4' }, p => t('{0}: volunteer-drawn outline, not a verified boundary', [p.d.join(' / ')]));
    if (on.has('rail')) lines('rail', 'osm-rail', { color: dark ? '#c9ced6' : '#33475b', weight: 1.5, dashArray: '2 4' }, p => `${t('Railway')}${p.n ? `: ${p.n}` : ''}`);
    if (on.has('footprints')) lines('footprints', 'osm-footprints', { color: dark ? '#e7ebef' : '#33475b', weight: 1, fillOpacity: 0.35 }, p => `${nice(p.k)}: ${p.n ?? t('unnamed')}`);
    for (const k of Object.keys(PLACE_KINDS)) if (on.has(k)) put(k, L.layerGroup(places.filter(p => p.properties!.k === k).map(p => L.circleMarker([p.geometry.coordinates[1], p.geometry.coordinates[0]], { radius: 5, color: EDGE, weight: 1, fillColor: PLACE_KINDS[k].colour, fillOpacity: 1 }).bindTooltip(text(`${nice(k)}: ${p.properties!.n ?? t('unnamed')}. ${t(MAPPED)}`)))));
    if (on.has('stations')) put('stations', L.layerGroup((stations.value?.data ?? []).map(s => L.circleMarker([s.lat, s.lon], { radius: 6, color: s.quantity === 'river_water_level_m' ? (dark ? '#e0702f' : '#c2571a') : mark(), weight: 2, fillOpacity: 0.35 }).bindTooltip(text(t('{0} ({1}{2}). Newest reading held: {3}. Not live, not approved.', [s.name, s.quantity === 'river_water_level_m' ? t('river level') : t('rain'), s.river ? `, ${s.river}` : '', s.lastLocal?.slice(0, 16)]))))));
    if (on.has('incidents')) put('incidents', L.layerGroup((incidents.value?.data ?? []).filter(i => i.lat != null && i.status !== 'closed')  .map(i => incidentMarker(i, () => go(`/app/operations/incidents?id=${i.id}`)))));
    return () => { live = false; };
  }, [on, places, terrain, incidents.value, stations.value, dark, lang]);
  useEffect(() => {
    const g = layer.current; if (!g) return; g.clearLayers();
    reports.value?.data.forEach(r => L.circleMarker([r.lat, r.lng], { radius: 8, color: EDGE, weight: 1.5, fillColor: '#e0a63c', fillOpacity: 1 }).bindPopup(`<b>${esc(nice(r.hazardType))}</b> (${esc(t('human-verified report, approximate location'))})<br>${esc(r.summary ?? '')}<br><small>${when(r.createdAt)}</small>`).addTo(g));
    facs.value?.data.forEach(f => { if (f.lat != null && f.lng != null) L.marker([f.lat, f.lng], { title: f.name }).bindPopup(`<b>${esc(f.name)}</b> (${esc(nice(f.kind))})<br>${esc(nice(f.verification))}`).addTo(g); });
  }, [reports.value, facs.value, lang]);
  useEffect(() => {   // official alert polygons (as published) and verified boundaries (display-simplified, labelled)
    const g = shapes.current; if (!g) return; g.clearLayers();
    bounds.value?.features.forEach(f => L.geoJSON(f, { style: { color: '#6b7a8d', weight: 1, fill: false } }).bindPopup(`<b>${esc(String((f.properties as any)?.name))}</b><br>${esc(t('Boundary source: {0}. Version: {1}.', [(f.properties as any)?.source, (f.properties as any)?.boundaryVersion ?? t('not stated')]))}<br><small>${esc(t('Shape simplified for display only.'))}</small>`).addTo(g));
    alerts.value?.data.forEach(a => { if (a.polygon) L.geoJSON(a.polygon, { style: { color: '#d4543a', weight: 2, fillOpacity: 0.08 } }).bindPopup(`<b>${esc(a.event ?? t('Official alert'))}</b> (${esc(t('relayed, not verified by ResQNet'))})<br>${esc(t('Issued by {0}. Expires {1}.', [a.sender, a.expiresAt ? when(a.expiresAt) : t('unknown')]))}`).addTo(g); });
    g.eachLayer(l => (l as L.GeoJSON).bringToBack());   // areas can arrive after the markers; they must not cover them and take their clicks
  }, [bounds.value, alerts.value, lang]);

  async function tryRoute(f: Fac) {
    if (!navigator.geolocation) return setRoute({ text: t('Location unavailable on this device.'), tone: 'bad' });
    navigator.geolocation.getCurrentPosition(async p => {
      try {
        const r = await api('/routing/route', { method: 'POST', auth: false, body: { origin: { lat: p.coords.latitude, lng: p.coords.longitude }, destinationFacilityId: f.id } });
        setRoute({ text: t('{0} ~{1} km, ~{2} min by provider estimate. Hazard information: {3}. This is NOT a verified safe evacuation route.', [t(r.warning), r.distanceKm, r.durationMin, nice(r.hazardInformation.status)]), tone: r.classification === 'intersects_known_hazard' ? 'bad' : 'warn' });
        if (map.current && r.geometry) L.polyline(r.geometry.coordinates.map(([x, y]: [number, number]) => [y, x] as [number, number]), { color: mark(), dashArray: '6 6' }).addTo(layer.current!);
      } catch (e) { setRoute({ text: (e as ApiError).status === 503 ? t('No route available: the routing service is not configured or did not respond. No substitute route is shown.') : (e as Error).message, tone: 'bad' }); }
    }, () => setRoute({ text: t('Could not read your location.'), tone: 'bad' }));
  }
  const toggle = (k: Layer) => setOn(o => { const n = new Set(o); if (!n.delete(k)) n.add(k); return n; });
  const show = (h: Hit) => { setSpot({ lat: h.lat, lng: h.lng, label: h.label }); map.current?.setView([h.lat, h.lng], 15); };
  const LAYERS: [Layer, string, boolean][] = [['incidents', `${t('Open incidents')}${incidents.value ? ` (${incidents.value.data.filter(i => i.status !== 'closed').length})` : ''}`, may('incidents.read')], ['stations', t('River and rain gauges'), may('hydrology.validation.read')], ...Object.keys(PLACE_KINDS).map((k): [Layer, string, boolean] => [k, t(PLACE_KINDS[k].label), true]), ['footprints', t('Public building outlines'), true], ['rail', t('Railways'), true], ['terrain', t('Terrain shading'), true], ['districts', t('District outlines (unverified)'), true]];
  return (
    <div className="space-y-6">
     <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="space-y-4 xl:order-last"><Search places={places} stations={stations.value?.data ?? []} onPick={show} />
      {spot ? <Spot spot={spot} places={places} terrain={terrain} onClose={() => setSpot(null)} /> : <p className="text-sm text-text-muted">{t('Select a point on the map to see what is near it.')}</p>}
      <details open={wide} className="panel p-3"><summary className="font-semibold">{t('Map layers')}</summary><fieldset className="mt-2 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-2 xl:grid-cols-1"><legend className="sr-only">{t('Map layers')}</legend>{LAYERS.filter(x => x[2]).map(([k, label]) => <label key={k} className="flex items-center gap-1.5"><input type="checkbox" checked={on.has(k)} onChange={() => toggle(k)} />{PLACE_KINDS[k] && <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: PLACE_KINDS[k].colour }} />}{label}</label>)}</fieldset></details>
      {on.has('districts') && <p role="note" className="text-sm text-warning">{t('Dashed district outlines are drawn by OpenStreetMap volunteers. They are not verified government boundaries, and reports are never assigned with them.')}</p>}{layerNote && <p role="alert" className="text-sm">{layerNote}</p>}
      <OfflineCopy /></div>
      <div><div ref={el} className="h-[60vh] min-h-80 w-full rounded border border-op-border xl:h-[calc(100vh-11rem)]" role="application" aria-label={t('Map of human-verified reports and verified facilities')} />
      {local && <p className="mt-1 text-xs text-text-muted" data-testid="map-local">{t('Map drawn from layers stored on this server. Street detail covers Chennai only. Outlines are not verified government boundaries.')}</p>}
      <p className="text-sm text-text-muted">{t('No live weather, river-level, satellite or hazard layers are shown, because no official live source is connected. An empty map does not mean there is no hazard.')}</p></div></div>
      <section aria-labelledby="mp-a"><h2 id="mp-a" className="mb-1 text-sm font-semibold">{t('Official alerts relayed from ingested sources')}</h2>
        <DataGate label={t('Official alerts')} state={alerts}>{rows => <><p className="mb-1 text-xs text-text-muted">{t((alerts.value as unknown as { notice?: string })?.notice ?? '')}</p><ul className="space-y-2 text-sm">{rows.map(a => <li key={a.id} className="rounded border border-warning/40 p-2">
          <b>{a.event ?? t('Alert')}</b> {a.severity ? <>{t('· severity {0}', [a.severity])}</> : null} {a.urgency ? <>{t('· urgency {0}', [a.urgency])}</> : null} {a.certainty ? <>{t('· certainty {0}', [a.certainty])}</> : null}<br />
          {a.headline && <span className="font-medium">{a.headline}</span>}{a.description && <p className="whitespace-pre-line">{a.description}</p>}{a.instruction && <p className="whitespace-pre-line"><b>{t('Instruction as published:')}</b> {a.instruction}</p>}
          <p className="text-xs text-text-muted">{t('Area: {0} · language {1} (original text) · issued by {2} · sent {3} · valid until {4}', [a.areaDesc ?? t('not stated'), a.language ?? t('not stated'), a.sender, when(a.sentAt), a.expiresAt ? when(a.expiresAt) : t('not stated')])}</p></li>)}</ul></>}</DataGate>
        <p className="mt-1 text-xs text-text-muted">{t((alerts.value as unknown as { caveat?: string })?.caveat ?? 'No alert source is enabled yet. Absence of alerts here does NOT mean there is no hazard; check official channels and call 112 in an emergency.')}</p></section>
      <section aria-labelledby="mp-b"><h2 id="mp-b" className="mb-1 text-sm font-semibold">{t('Administrative boundaries')}</h2>
        {bounds.loading ? <p role="status" className="text-sm text-text-muted">{t('Loading boundaries…')}</p> : bounds.error || !bounds.value ? <p role="alert" className="text-sm"><StateBadge state="unavailable" /> {t('Boundaries unavailable: {0}.', [bounds.error])}</p>
          : bounds.value.features.length === 0 ? <p className="text-sm"><StateBadge state="unavailable" /> {t('No verified official district boundaries are loaded, so none are drawn and no point can be assigned to a district. This is a coverage gap.')}</p>
          : <p className="text-sm">{t('Verified district boundaries shown: {0}. Source and version are in each outline\'s popup. Outlines are simplified for display only.', [bounds.value.features.length])}</p>}</section>
      <div className="grid gap-3 md:grid-cols-2">
        <section aria-labelledby="mp-r"><h2 id="mp-r" className="mb-1 text-sm font-semibold">{t('Human-verified reports')} <StateBadge state="verified" /></h2>
          <DataGate label={t('Verified reports')} state={reports}>{rows => <ul className="space-y-1 text-sm">{rows.map(r => <li key={r.id}>{nice(r.hazardType)}: {r.summary ?? t('no summary')} <SourceLine source={t('ResQNet citizen report, reviewed by an authorised person')} observedAt={r.createdAt} /></li>)}</ul>}</DataGate></section>
        <section aria-labelledby="mp-f"><h2 id="mp-f" className="mb-1 text-sm font-semibold">{t('Verified facilities')}</h2><p className="mb-1 text-xs text-text-muted">{t('A listing means the facility is registered, not that it is open or has space. Call ahead; in an emergency call 112.')}</p>
          <DataGate label={t('Facilities')} state={facs}>{rows => <ul className="space-y-1 text-sm">{rows.map(f => <li key={f.id}>{f.name} ({nice(f.kind)}) <StateBadge state={f.verification === 'verified' ? 'verified' : 'unverified'} />
            {f.capacityAvailable != null ? <> {t('· reported capacity {0} as of {1}', [f.capacityAvailable, f.capacityAsOf ? when(f.capacityAsOf) : t('unknown time')])}</> : <> {t('· availability unknown')}</>} {t('· status {0}', [nice(f.operationalStatus ?? 'unknown')])}
            <button className="ml-2 underline" onClick={() => tryRoute(f)}>{t('Directions')}</button></li>)}</ul>}</DataGate></section>
      </div>
      {route && <p role="status" className={`rounded border p-3 text-sm ${route.tone === 'bad' ? 'border-critical/40' : 'border-warning/40'}`}>{route.text}</p>}
    </div>
  );
}
/** Finds mapped places, gauges, or typed coordinates. Works offline once the layers are saved. */
function Search({ places, stations, onPick }: { places: GeoJSON.Feature<GeoJSON.Point>[]; stations: Station[]; onPick: (h: Hit) => void }) {
  const [q, setQ] = useState(''); const xy = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/.exec(q); const w = q.trim().toLowerCase();
  const hits: Hit[] = xy ? [{ label: t('Go to these coordinates'), detail: q, lat: +xy[1], lng: +xy[2] }] : w.length < 3 ? [] : [
    ...places.filter(p => p.properties!.n?.toLowerCase().includes(w)).map(p => ({ label: p.properties!.n as string, detail: nice(p.properties!.k), lat: p.geometry.coordinates[1], lng: p.geometry.coordinates[0] })),
    ...stations.filter(s => s.name.toLowerCase().includes(w)).map(s => ({ label: s.name, detail: t('gauge'), lat: s.lat, lng: s.lon }))].slice(0, 8);
  return <div className="text-sm"><label>{t('Find a hospital, station, gauge or coordinates')}<input className={field} value={q} onChange={e => setQ(e.target.value)} placeholder={t('Apollo, or 13.05, 80.21')} /></label>
    {hits.length > 0 ? <ul className="mt-1 rounded border border-op-border" data-testid="map-search">{hits.map((h, i) => <li key={i}><button className="w-full px-3 py-1.5 text-left hover:bg-surface-2" onClick={() => { onPick(h); setQ(''); }}>{h.label} <span className="text-text-muted">{h.detail}</span></button></li>)}</ul> : w.length >= 3 && <p role="status" className="mt-1 text-text-muted">{t('Nothing found in the stored layers.')}</p>}</div>;
}
/** What lies around a chosen point: ground height and the nearest mapped services, in a straight line. */
function Spot({ spot, places, terrain, onClose }: { spot: { lat: number; lng: number; label?: string }; places: GeoJSON.Feature<GeoJSON.Point>[]; terrain: Terrain | null; onClose: () => void }) {
  const h = terrain && heightAt(terrain, spot.lat, spot.lng); const near = ['hospital', 'fire_station', 'police'].flatMap(k => { const b = places.filter(p => p.properties!.k === k).map(p => ({ n: p.properties!.n as string | null, d: km(spot, { lat: p.geometry.coordinates[1], lng: p.geometry.coordinates[0] }) })).sort((a, z) => a.d - z.d)[0]; return b && b.d < 50 ? [`${nice(k)}: ${b.n ?? t('unnamed')}, ${b.d.toFixed(1)} km`] : []; });
  return <section aria-label={t('Selected point')} data-testid="map-spot" className="panel p-3 text-sm"><p><b>{spot.label ?? t('Selected point')}</b> {spot.lat.toFixed(4)}, {spot.lng.toFixed(4)}{h != null ? t(' · about {0} m above sea level (includes roofs and trees)', [h.toFixed(0)]) : ''}</p>
    {near.length > 0 && <p>{t('Nearest mapped, in a straight line: {0}.', [near.join('; ')])} <span className="text-text-muted">{t(MAPPED)}</span></p>}<div className="mt-2 flex gap-2"><button className={btn} onClick={() => go(`/app/report?at=${spot.lat.toFixed(5)},${spot.lng.toFixed(5)}`)}>{t('Report an incident here')}</button><button className={btn} onClick={onClose}>{t('Clear')}</button></div></section>;
}
function OfflineCopy() {
  const [st, setSt] = useState<string | null>(null); const [busy, setBusy] = useState(false); if (!('serviceWorker' in navigator)) return null;
  async function save() { setBusy(true); let ok = 0; if (!navigator.serviceWorker.controller) { setSt(t('Reload this page once, then try again.')); setBusy(false); return; }
    for (const l of OFFLINE_LAYERS) { setSt(t('Saving {0} of {1}…', [ok + 1, OFFLINE_LAYERS.length])); try { if ((await fetch(`/api/basemap/${l}`).then(r => r.ok && r.arrayBuffer()))) ok++; } catch { /* counted below */ } }
    await import('./TwinPanel').catch(() => {}); setSt(ok === OFFLINE_LAYERS.length ? t('Saved. The map and 3D view open without a connection on this device.') : t('{0} of {1} layers saved. The rest are not available from this server.', [ok, OFFLINE_LAYERS.length])); setBusy(false); }
  return <div className="text-sm"><button disabled={busy} className={btn} onClick={() => void save()}>{t('Save map for offline use (about 3 MB)')}</button>{st && <p role="status">{st}</p>}</div>;
}
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
