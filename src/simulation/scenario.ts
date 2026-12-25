import type { PlaceHit, Scenario, ScenarioResult, TwinData } from '../shared/simulation.js';
import { cellAt, metres } from '../shared/places.js';
export { metres };
const R = 6371008.8,
  rad = Math.PI / 180;

/** The sea is the zero-height area joined to the east edge. Returns which cells it is, and which cells at or below `level` it can reach through other such cells. */
export function spreadFromSea(d: TwinData, level: number): { sea: Uint8Array; joined: Uint8Array } {
  const { width: w, height: h, grid } = d;
  const fill = (ok: (i: number) => boolean, start: number[]) => {
    const seen = new Uint8Array(w * h),
      stack = start.filter(i => ok(i));
    stack.forEach(i => {
      seen[i] = 1;
    });
    while (stack.length) {
      const i = stack.pop()!,
        x = i % w;
      for (const j of [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w])
        if (j >= 0 && j < w * h && !seen[j] && ok(j)) {
          seen[j] = 1;
          stack.push(j);
        }
    }
    return seen;
  };
  const sea = fill(
    i => grid[i] === 0,
    Array.from({ length: h }, (_, y) => y * w + w - 1),
  );
  const from: number[] = [];
  sea.forEach((s, i) => {
    if (s) from.push(i);
  });
  return { sea, joined: fill(i => grid[i] <= level * 10, from) };
}

/** Counts mapped things inside a scenario. Pure and repeatable. It estimates no depth, damage, casualties or time. */
export function runScenario(d: TwinData, s: Scenario): ScenarioResult {
  const level = s.waterLevelM,
    off = new Set(s.offline);
  const { sea, joined } = level === null ? { sea: null, joined: null } : spreadFromSea(d, level);
  const low = (i: number) => level !== null && i >= 0 && !sea![i] && d.grid[i] <= level * 10;
  const inZone = (lat: number, lng: number) =>
    s.zones.findIndex(z => metres(z.lat, z.lng, lat, lng) <= z.radiusM);
  const perZone = s.zones.map(() => 0),
    places: PlaceHit[] = [];
  for (const p of d.places) {
    const i = cellAt(d, p.lat, p.lng),
      why: string[] = [];
    if (low(i)) why.push(joined![i] ? 'on low ground joined to the sea' : 'on low ground');
    s.zones.forEach((z, k) => {
      if (metres(z.lat, z.lng, p.lat, p.lng) <= z.radiusM) {
        why.push(`inside zone ${k + 1} (${z.kind})`);
        perZone[k]++;
      }
    });
    if (off.has(p.id)) why.push('switched off in this scenario');
    if (why.length) places.push({ ...p, groundM: i < 0 ? null : d.grid[i] / 10, why });
  }
  const hit = new Set(places.map(p => p.id)),
    subs = d.places.filter(p => p.kind === 'power_substation');
  const powerFollowOn: ScenarioResult['powerFollowOn'] = [];
  if (subs.some(x => hit.has(x.id)))
    for (const p of d.places) {
      if (p.kind.startsWith('power_') || hit.has(p.id)) continue;
      const near = subs.reduce((a, b) =>
        metres(p.lat, p.lng, a.lat, a.lng) <= metres(p.lat, p.lng, b.lat, b.lng) ? a : b,
      );
      if (hit.has(near.id)) powerFollowOn.push({ ...p, substation: near.name ?? near.id });
    }
  const km = new Map<string, number>();
  for (const r of d.roads)
    for (let k = 1; k < r.line.length; k++) {
      const [x0, y0] = r.line[k - 1],
        [x1, y1] = r.line[k],
        la = (y0 + y1) / 2,
        ln = (x0 + x1) / 2;
      if (inZone(la, ln) >= 0 || low(cellAt(d, la, ln)))
        km.set(r.c, (km.get(r.c) ?? 0) + metres(y0, x0, y1, x1) / 1000);
    }
  let lowGround: ScenarioResult['lowGround'] = null;
  if (level !== null) {
    let land = 0,
      wet = 0,
      reach = 0;
    for (let y = 0; y < d.height; y++) {
      const area = ((d.stepDeg * rad * R) / 1000) ** 2 * Math.cos((d.north - (y + 0.5) * d.stepDeg) * rad);
      for (let i = y * d.width; i < (y + 1) * d.width; i++) {
        if (sea![i]) continue;
        land += area;
        if (low(i)) {
          wet += area;
          if (joined![i]) reach += area;
        }
      }
    }
    lowGround = {
      shareOfLand: wet / land,
      km2: Math.round(wet * 10) / 10,
      joinedToSeaKm2: Math.round(reach * 10) / 10,
    };
  }
  const placeTotals: Record<string, number> = {};
  places.forEach(p => {
    placeTotals[p.kind] = (placeTotals[p.kind] ?? 0) + 1;
  });
  return {
    places,
    placeTotals,
    powerFollowOn,
    lowGround,
    roads: [...km].map(([c, v]) => ({ c, km: Math.round(v * 10) / 10 })).sort((a, b) => b.km - a.km),
    zones: s.zones.map((z, k) => {
      const t = s.teams
        .map(x => ({ label: x.label, km: Math.round(metres(z.lat, z.lng, x.lat, x.lng) / 100) / 10 }))
        .sort((a, b) => a.km - b.km)[0];
      return { kind: z.kind, radiusM: z.radiusM, places: perZone[k], nearestTeam: t ?? null };
    }),
    assumptions: [
      ...(level === null
        ? []
        : [
            '"Low ground" is ground at or below the level you chose. Real floods depend on rain, drains, walls and time, none of which are modelled.',
            'Heights include roofs and trees and can be wrong by several metres, so low streets between buildings can look higher than they are.',
            'Compared with 17 places measured after the 2004 tsunami, this view could not tell how far inland the sea came. It is a picture of low ground, not of a wave.',
          ]),
      ...(powerFollowOn.length
        ? [
            'Follow-on power loss assumes each place is fed by its nearest mapped substation. The real network is not known, and many hospitals have backup power.',
          ]
        : []),
      ...(s.teams.length ? ['Team distances are straight lines, not travel times.'] : []),
      'A mapped place may be closed, moved or missing from the map.',
    ],
    sources: ['Copernicus DEM GLO-30 (European Union, ESA)', 'OpenStreetMap contributors (ODbL)'],
  };
}
