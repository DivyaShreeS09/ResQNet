import { metres } from '../../shared/places.js';

export interface Need {
  ref: string;
  title: string;
  hazard: string;
  priority: string;
  lat: number | null;
  lng: number | null;
  areaId: string | null;
}
export interface Store {
  id: string;
  kind: string;
  label: string;
  unit: string;
  free: number;
  lat: number | null;
  lng: number | null;
  areaId: string | null;
  /** Null where staff have not entered it. */
  crew?: number | null;
  supplyPct?: number | null;
  statusAsOf?: string | Date | null;
}
/** What to check by phone before relying on a match. */
export type Check = 'other_area' | 'no_place' | 'crew_unknown' | 'supply_unknown' | 'old_record';
interface Gap {
  ref: string;
  title: string;
  priority: string;
  want: string;
  /** none: nothing of this kind is free. unfit: it exists, but without crew or nearly without fuel. */
  why: 'none' | 'unfit';
}
const NEEDS: Record<string, string[]> = {
  flood: ['boat', 'pump'],
  waterlogging: ['pump'],
  trapped_persons: ['boat', 'ambulance'],
  medical_emergency: ['ambulance'],
  fire: ['fire'],
  road_blocked: ['truck'],
  storm_damage: ['truck', 'generator'],
  building_collapse: ['truck', 'ambulance'],
};
/** A critical incident may get a second unit, after every critical incident has had its first. */
const ROUNDS = ['critical', 'critical', 'high', 'medium', 'low'],
  CREWED = ['boat', 'ambulance', 'fire', 'truck'],
  LOW_SUPPLY = 15,
  OLD_MS = 24 * 3_600_000,
  OTHER_AREA_KM = 1000, // stock of another area is offered only when the own area has none
  UNKNOWN_KM = 500;
const fits = (s: Store, want: string) => `${s.kind} ${s.label}`.toLowerCase().includes(want),
  ready = (s: Store, want: string) =>
    !(CREWED.includes(want) && s.crew === 0) && !(s.supplyPct != null && s.supplyPct < LOW_SUPPLY),
  distance = (n: Need, s: Store) =>
    n.lat != null && n.lng != null && s.lat != null && s.lng != null
      ? metres(n.lat, n.lng, s.lat, s.lng) / 1000
      : null,
  cost = (n: Need, s: Store) => (distance(n, s) ?? UNKNOWN_KM) + (s.areaId === n.areaId ? 0 : OTHER_AREA_KM);

/**
 * Which free stock could cover which open incident. The urgency levels are served in order; inside one level as many needs as possible
 * are covered with the least total distance (cheapest augmenting paths), so one incident does not take the only unit another could reach.
 * A suggestion for staff: nothing is reserved. Distances are straight lines, and how many people need help is not recorded on an incident.
 */
export function allocate(needs: Need[], stores: Store[], now = Date.now()) {
  const left = new Map(stores.map(s => [s.id, s.free])),
    given: {
      ref: string;
      title: string;
      priority: string;
      want: string;
      stockId: string;
      label: string;
      unit: string;
      quantity: number;
      km: number | null;
      checks: Check[];
    }[] = [],
    unmet: Gap[] = [];
  for (const tier of ROUNDS) {
    const slots = needs
      .filter(n => n.priority === tier)
      .flatMap(n => (NEEDS[n.hazard] ?? []).map(want => ({ n, want })));
    const able = slots.map(({ n, want }) =>
        stores
          .filter(s => left.get(s.id)! > 0 && fits(s, want) && ready(s, want))
          .map(s => ({ s, c: cost(n, s) })),
      ),
      at: (Store | null)[] = slots.map(() => null),
      used = new Map<string, number[]>(stores.map(s => [s.id, []]));
    for (;;) {
      // Cheapest way to serve one more need, whichever it is, moving earlier ones to other stock where that saves distance.
      const best = new Map<string, { c: number; via: number }>(),
        queue = slots.map((_, k) => k).filter(k => !at[k]),
        reach = new Map<number, number>(queue.map(k => [k, 0]));
      while (queue.length) {
        const k = queue.shift()!,
          base = reach.get(k)!;
        for (const { s, c } of able[k]) {
          if (s === at[k]) continue;
          const total = base + c;
          if (total >= (best.get(s.id)?.c ?? Infinity) - 1e-9) continue;
          best.set(s.id, { c: total, via: k });
          for (const other of used.get(s.id)!) {
            const back = total - able[other].find(x => x.s === s)!.c;
            if (back < (reach.get(other) ?? Infinity) - 1e-9) {
              reach.set(other, back);
              queue.push(other);
            }
          }
        }
      }
      let to = stores
        .filter(s => best.has(s.id) && used.get(s.id)!.length < left.get(s.id)!)
        .sort((a, b) => best.get(a.id)!.c - best.get(b.id)!.c)[0] as Store | undefined;
      if (!to) break;
      while (to) {
        const k = best.get(to.id)!.via,
          from = at[k];
        used.get(to.id)!.push(k);
        at[k] = to;
        if (!from) break;
        used.set(
          from.id,
          used.get(from.id)!.filter(x => x !== k),
        );
        to = from;
      }
    }
    slots.forEach(({ n, want }, k) => {
      const s = at[k],
        about = { ref: n.ref, title: n.title, priority: n.priority, want };
      if (!s) {
        if (!unmet.some(u => u.ref === n.ref && u.want === want))
          unmet.push({
            ...about,
            why: stores.some(x => x.free > 0 && fits(x, want) && !ready(x, want)) ? 'unfit' : 'none',
          });
        return;
      }
      left.set(s.id, left.get(s.id)! - 1);
      const same = given.find(g => g.ref === n.ref && g.want === want && g.stockId === s.id);
      if (same) return void same.quantity++;
      const km = distance(n, s),
        checks: Check[] = [];
      if (s.areaId !== n.areaId) checks.push('other_area');
      if (km === null) checks.push('no_place');
      if (CREWED.includes(want) && s.crew == null) checks.push('crew_unknown');
      if (CREWED.includes(want) && s.supplyPct == null) checks.push('supply_unknown');
      if (!s.statusAsOf || now - new Date(s.statusAsOf).getTime() > OLD_MS) checks.push('old_record');
      given.push({
        ...about,
        stockId: s.id,
        label: s.label,
        unit: s.unit,
        quantity: 1,
        km: km === null ? null : Math.round(km * 10) / 10,
        checks,
      });
    });
  }
  return { given, unmet };
}
