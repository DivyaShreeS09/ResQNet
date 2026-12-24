import React, { useEffect, useRef, useState } from 'react';
import { nice, t, when } from '../../lib/i18n';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { loadTerrain, type Terrain } from '../../lib/terrain';
import { useListing } from '../../lib/useApi';
import { btn, field, primary, useAction} from '../../components/ui';
import { StateBadge } from '../../components/Provenance';
import { MAPPED, PLACE_KINDS } from '../../shared/places';
import { SIMULATION_BANNER, ZONE_KINDS, type Scenario, type ScenarioResult } from '../../shared/twin';
import { createTwin, type Picked, type Twin } from '../../lib/twinScene';

type Tool = 'look' | 'zone' | 'team';
const EMPTY: Scenario = { name: 'Drill 1', waterLevelM: null, zones: [], offline: [], teams: [] };
const DRAPE: [string, string][] = [['roads', 'Roads'], ['water', 'Rivers and lakes'], ['rail', 'Railways'], ['buildings', 'Public buildings']];

/** Real terrain and mapped places in 3D. Scenarios are drawn by a person and stay in the simulation store. */
export default function TwinPanel() {
  const { may, config } = useAuth(); const drills = may('simulation.access') && Boolean(config?.features.simulation);
  const el = useRef<HTMLDivElement>(null); const twin = useRef<Twin | null>(null); const [terrain, setTerrain] = useState<Terrain | null>(null); const [err, setErr] = useState<string | null>(null); const [ready, setReady] = useState(false);
  const [scale, setScale] = useState(12); const [drape, setDrape] = useState(new Set(DRAPE.map(d => d[0]))); const [kinds, setKinds] = useState(new Set(['hospital', 'power_substation', 'fire_station'])); const [picked, setPicked] = useState<Picked | null>(null);
  const [tool, setTool] = useState<Tool>('look'); const [sc, setSc] = useState<Scenario>(EMPTY); const [zone, setZone] = useState<{ kind: (typeof ZONE_KINDS)[number]; radiusM: number }>({ kind: 'flooded area', radiusM: 2000 }); const [res, setRes] = useState<ScenarioResult | null>(null);
  const place = useRef<(lat: number, lng: number) => void>(() => {}); const edit = (s: Partial<Scenario>) => { setSc(x => ({ ...x, ...s })); setRes(null); };
  const add = (lat: number, lng: number, as: Tool) => { if (lat < 12.76 || lat > 13.35 || lng < 79.95 || lng > 80.39) return; if (as === 'zone' && sc.zones.length < 10) edit({ zones: [...sc.zones, { ...zone, lat, lng }] }); if (as === 'team' && sc.teams.length < 20) edit({ teams: [...sc.teams, { label: `Team ${sc.teams.length + 1}`, lat, lng }] }); };
  place.current = (lat, lng) => add(lat, lng, tool);

  useEffect(() => {
    let live = true;
    loadTerrain().then(async x => { if (!live || !el.current) return; setTerrain(x);
      try { const s = await createTwin(el.current, x, { onPick: setPicked, onGround: (a, b) => place.current(a, b) }); if (!live) { s.dispose(); return; } twin.current = s; setReady(true); } catch (e) { setErr(t('The 3D view cannot run in this browser ({0}).{1}', [(e as Error).message, drills ? ` ${t('The scenario tools below still work.')}` : ''])); }
    }, e => live && setErr((e as Error).message));
    return () => { live = false; twin.current?.dispose(); twin.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { twin.current?.setScale(scale); }, [ready, scale]);
  useEffect(() => { twin.current?.setDrape(drape); }, [ready, drape]);
  useEffect(() => { twin.current?.setPlaces(kinds, res ? new Set([...res.places, ...res.powerFollowOn].map(p => p.id)) : null); }, [ready, kinds, res]);
  useEffect(() => { twin.current?.setScenario(sc); }, [ready, sc]);
  const flip = (s: Set<string>, k: string) => { const n = new Set(s); if (!n.delete(k)) n.add(k); return n; };
  const Check = ({ k, label, s, set, colour }: { k: string; label: string; s: Set<string>; set: (x: Set<string>) => void; colour?: string; key?: string }) => <label className="flex items-center gap-1.5"><input type="checkbox" checked={s.has(k)} onChange={() => set(flip(s, k))} />{colour && <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: colour }} />}{label}</label>;
  return <div className="space-y-4">
    <header><h2 className="text-lg font-semibold">{t('Digital twin of the Chennai area')}</h2><p className="text-sm text-text-muted">{t('Real terrain and mapped places. Heights are stretched {0} times so that flat land can be read. It shows no current conditions.', [scale])}</p></header>
    {err && <p role="alert" className="rounded border border-warning/40 p-3 text-sm">{err}</p>}
    <div className="panel flex flex-wrap gap-x-5 gap-y-2 p-3 text-sm">{DRAPE.map(([k, l]) => <Check key={k} k={k} label={t(l)} s={drape} set={setDrape} />)}{Object.entries(PLACE_KINDS).map(([k, v]) => <Check key={k} k={k} label={t(v.label)} s={kinds} set={setKinds} colour={v.colour} />)}
      <label className="flex items-center gap-2">{t('Height stretch')}<input type="range" min={1} max={40} value={scale} onChange={e => setScale(+e.target.value)} /></label></div>
    <div className="relative"><div ref={el} role="application" aria-label={t('3D terrain of the Chennai area. Drag to turn, scroll to zoom.')} data-testid="twin" data-ready={ready} className="h-[62vh] min-h-80 w-full overflow-hidden rounded border border-op-border bg-nav" />
      {!ready && !err && <p role="status" className="absolute inset-0 grid place-items-center text-sm">{t('Building the terrain…')}</p>}
      <div className="absolute right-2 top-2 flex flex-col gap-1">{([['+', 'Zoom in', 'in'], ['−', 'Zoom out', 'out'], ['⟲', 'Turn left', 'left'], ['⟳', 'Turn right', 'right'], ['▦', 'View from above', 'top'], ['⌂', 'Reset view', 'reset']] as const).map(([s, l, c]) => <button key={c} aria-label={t(l)} title={t(l)} disabled={!ready} onClick={() => twin.current?.camera(c)} className="h-9 w-9 rounded border border-op-border bg-surface text-lg leading-none hover:border-brand">{s}</button>)}</div>
      {(sc.waterLevelM !== null || sc.zones.length > 0 || sc.offline.length > 0) && <p className="absolute bottom-2 left-2 rounded bg-info px-2 py-1 text-xs font-bold text-ink">{t('HYPOTHETICAL SCENARIO')}</p>}</div>
    <p role="status" className="min-h-5 text-sm">{picked ? <><b>{picked.name ?? t('Unnamed')}</b> ({nice(picked.kind)}). {t(MAPPED)} {drills && picked.kind.startsWith('power_') && <button className="underline" onClick={() => edit({ offline: sc.offline.includes(picked.id) ? sc.offline.filter(x => x !== picked.id) : [...sc.offline, picked.id].slice(0, 100) })}>{sc.offline.includes(picked.id) ? t('Switch it back on') : t('Switch it off in the scenario')}</button>}</> : tool === 'look' ? t('Select a dot to see its name.') : t('Select the ground to place a {0}.', [t(tool)])}</p>
    <p className="text-xs text-text-muted">{t('Terrain: {0}.', [terrain?.source ?? 'Copernicus DEM GLO-30'])} {t(terrain?.note ?? '')} {t('Roads, water, buildings and places © OpenStreetMap contributors (ODbL).')}</p>
    {drills ? <Drill {...{ sc, edit, zone, setZone, tool, setTool, add, res, setRes }} load={s => { setSc(s); setRes(null); }} /> : <p className="text-sm text-text-muted">{t('What-if scenarios are for signed-in authority staff.')}</p>}
  </div>;
}

interface Run { id: string; params: Scenario; createdAt: string }
function Drill({ sc, edit, zone, setZone, tool, setTool, add, res, setRes, load }: { sc: Scenario; edit: (s: Partial<Scenario>) => void; zone: { kind: (typeof ZONE_KINDS)[number]; radiusM: number }; setZone: (z: { kind: (typeof ZONE_KINDS)[number]; radiusM: number }) => void; tool: Tool; setTool: (x: Tool) => void; add: (lat: number, lng: number, as: Tool) => void; res: ScenarioResult | null; setRes: (r: ScenarioResult | null) => void; load: (s: Scenario) => void }) {
  const runs = useListing<Run>('/simulation/runs'); const a = useAction(runs.reload); const [at, setAt] = useState({ lat: '13.05', lng: '80.24' }); const ok = sc.waterLevelM !== null || sc.zones.length > 0 || sc.offline.length > 0;
  return <section aria-labelledby="dr-h" className="space-y-4 rounded border-2 border-info/60 p-4 text-sm"><div className="flex flex-wrap items-center gap-2"><h3 id="dr-h" className="text-base font-semibold">{t('What-if scenario')}</h3><StateBadge state="simulated" /></div>
    <p className="font-semibold text-info">{t(SIMULATION_BANNER)}</p>
    <div className="grid gap-4 lg:grid-cols-3">
      <div className="space-y-2"><label className="block">{t('Scenario name')}<input maxLength={80} className={field} value={sc.name} onChange={e => edit({ name: e.target.value })} /></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={sc.waterLevelM !== null} onChange={e => edit({ waterLevelM: e.target.checked ? 3 : null })} />{t('Show ground below a chosen level')}</label>
        {sc.waterLevelM !== null && <label className="block">{t('Level: {0} m above mean sea level', [sc.waterLevelM])}<input type="range" className="w-full" min={0} max={30} step={0.5} value={sc.waterLevelM} onChange={e => edit({ waterLevelM: +e.target.value })} /><span className="text-xs text-text-muted">{t('This is a flat level cutting the terrain. It is not a flood map.')}</span></label>}</div>
      <div className="space-y-2"><p className="font-semibold">{t('Add to the scenario')}</p><div className="flex gap-2"><label className="grow">{t('Zone type')}<select className={field} value={zone.kind} onChange={e => setZone({ ...zone, kind: e.target.value as typeof zone.kind })}>{ZONE_KINDS.map(k => <option key={k} value={k}>{nice(k)}</option>)}</select></label><label className="w-28">{t('Radius (m)')}<input type="number" min={50} max={20000} step={50} className={field} value={zone.radiusM} onChange={e => setZone({ ...zone, radiusM: Math.min(20000, Math.max(50, Math.round(+e.target.value))) })} /></label></div>
        <div className="flex flex-wrap gap-2">{([['look', 'Look around'], ['zone', 'Place zones'], ['team', 'Place teams']] as const).map(([k, l]) => <button key={k} aria-pressed={tool === k} onClick={() => setTool(k)} className={`${btn} ${tool === k ? 'border-brand bg-surface-2 font-semibold' : ''}`}>{t(l)}</button>)}</div>
        <div className="flex flex-wrap items-end gap-2"><label className="w-24">{t('Latitude')}<input className={field} value={at.lat} onChange={e => setAt({ ...at, lat: e.target.value })} /></label><label className="w-24">{t('Longitude')}<input className={field} value={at.lng} onChange={e => setAt({ ...at, lng: e.target.value })} /></label><button className={btn} onClick={() => add(+at.lat, +at.lng, 'zone')}>{t('Add zone')}</button><button className={btn} onClick={() => add(+at.lat, +at.lng, 'team')}>{t('Add team')}</button></div></div>
      <div><p className="font-semibold">{t('In this scenario')}</p><ul className="space-y-1">{sc.zones.map((z, i) => <li key={`z${i}`}>{t('Zone {0}: {1}, {2} m', [i + 1, t(z.kind), z.radiusM.toLocaleString()])} <button className="underline" onClick={() => edit({ zones: sc.zones.filter((_, k) => k !== i) })}>{t('remove')}</button></li>)}{sc.teams.map((x, i) => <li key={`t${i}`}>{t('{0} (imaginary)', [x.label])} <button className="underline" onClick={() => edit({ teams: sc.teams.filter((_, k) => k !== i) })}>{t('remove')}</button></li>)}{sc.offline.map(o => <li key={o}>{t('Power site {0} off', [o])} <button className="underline" onClick={() => edit({ offline: sc.offline.filter(x => x !== o) })}>{t('remove')}</button></li>)}</ul>{!ok && <p className="text-text-muted">{t('Nothing yet. Choose a level, place a zone, or select a power site.')}</p>}</div></div>
    <div className="flex flex-wrap items-center gap-3"><button disabled={!ok || a.busy || !sc.name.trim()} className={primary} onClick={() => a.run(async () => setRes((await api('/simulation/run', { method: 'POST', body: { kind: 'terrain_scenario', params: sc } })).result))}>{t('Work out what is affected')}</button><button className={btn} onClick={() => load(EMPTY)}>{t('Clear')}</button>
      {(runs.value?.data.length ?? 0) > 0 && <label>{t('Earlier scenarios')} <select value="" onChange={e => { const r = runs.value!.data.find(x => x.id === e.target.value); if (r) load(r.params); }}><option value="">{t('open…')}</option>{runs.value!.data.filter(r => Array.isArray(r.params.zones)).map(r => <option key={r.id} value={r.id}>{r.params.name}, {when(r.createdAt)}</option>)}</select></label>}</div>{a.note}
    {res && <Result r={res} />}</section>;
}
/** The server's reasons, in the reader's language. */
const why = (w: string) => { const m = /^inside zone (\d+) \((.+)\)$/.exec(w); return m ? t('inside zone {0} ({1})', [m[1], t(m[2])]) : t(w); };
function Result({ r }: { r: ScenarioResult }) {
  const all = [...r.places.map(p => ({ ...p, reason: p.why.map(why).join('; ') })), ...r.powerFollowOn.map(p => ({ ...p, reason: t('nearest substation ({0}) is affected', [p.substation]) }))]; const [n, setN] = useState(25);
  return <div className="space-y-3" data-testid="scenario-result"><div className="panel grid divide-op-border max-sm:divide-y sm:grid-cols-4 sm:divide-x">{[[r.places.length.toLocaleString(), t('mapped places touched')], [r.powerFollowOn.length.toLocaleString(), t('more that may lose power')], [`${r.roads.reduce((a, x) => a + x.km, 0).toFixed(0)} km`, t('of main road touched')], r.lowGround ? [`${r.lowGround.km2} km²`, t('land below the level ({0}%); {1} km² joined to the sea', [(r.lowGround.shareOfLand * 100).toFixed(1), r.lowGround.joinedToSeaKm2])] : [t('not used'), t('level')]].map(([v, l]) => <div key={l} className="p-3"><span className="block text-xl font-bold">{v}</span>{l}</div>)}</div>
    {r.zones.length > 0 && <ul className="list-disc pl-5">{r.zones.map((z, i) => <li key={i}>{t('Zone {0} ({1}): {2} mapped places. {3}', [i + 1, t(z.kind), z.places, z.nearestTeam ? t('Nearest imaginary team: {0}, {1} km in a straight line.', [z.nearestTeam.label, z.nearestTeam.km]) : t('No team placed.')])}</li>)}</ul>}
    <div><b>{t('What this assumes')}</b><ul className="list-disc pl-5">{r.assumptions.map(x => <li key={x}>{t(x)}</li>)}</ul></div>
    {all.length > 0 && <div tabIndex={0} role="group" aria-label={t('Table, scrolls sideways or down')} className="max-h-80 overflow-auto"><table className="w-full text-left text-xs"><thead><tr><th className="p-1">{t('Place')}</th><th>{t('Kind')}</th><th>{t('Why it is listed')}</th></tr></thead><tbody>{all.slice(0, n).map(p => <tr key={p.id} className="border-t border-op-border"><td className="p-1">{p.name ?? t('unnamed')}</td><td>{nice(p.kind)}</td><td>{p.reason}</td></tr>)}</tbody></table>{all.length > n && <button className={`${btn} mt-2`} onClick={() => setN(n + 200)}>{t('Show more ({0} left)', [all.length - n])}</button>}</div>}
    <p className="text-xs text-text-muted">{t('Sources: {0}.', [r.sources.join('; ')])}</p></div>;
}
