import type { Match, MatchInput, PastEvent, PastStorm, StormMatch } from '../../shared/simulation.js';

const monthsApart = (a: number, b: number) => {
    const x = Math.abs(a - b) % 12;
    return Math.min(x, 12 - x);
  },
  r2 = (x: number) => Math.round(x * 100) / 100;
const season = (m: number, from: string, to = from) => {
  const a = +from.slice(5, 7),
    b = +to.slice(5, 7);
  let best = 6;
  for (let k = a; ; k = (k % 12) + 1) {
    best = Math.min(best, monthsApart(m, k));
    if (k === b) break;
  }
  return r2(1 - best / 6);
};
/** Half for hazards in common (shared over all), a quarter for the time of year, a quarter for the place. The parts are shown, so anyone can check the total. */
export function matchEvents(s: MatchInput, past: PastEvent[]): Match[] {
  return past
    .map(e => {
      const shared = e.hazards.filter(h => s.hazards.includes(h)),
        parts = {
          hazards: r2(shared.length / new Set([...e.hazards, ...s.hazards]).size),
          season: season(s.month, e.startsOn, e.endsOn),
          area: e.areas.some(a => a.toLowerCase().includes(s.area.toLowerCase())) ? 1 : 0,
        };
      return {
        slug: e.slug,
        name: e.name,
        startsOn: e.startsOn,
        endsOn: e.endsOn,
        score: r2(parts.hazards * 0.5 + parts.season * 0.25 + parts.area * 0.25),
        parts,
        shared,
        facts: e.facts,
        uncertainty: e.uncertainty,
        source: e.source,
      };
    })
    .filter(x => x.shared.length)
    .sort((a, b) => b.score - a.score);
}
/** Recorded storms by wind, season and how near they came. A storm with no recorded wind is matched on the other two. */
export function matchStorms(s: MatchInput, storms: PastStorm[]): StormMatch[] {
  if (s.windKmh === null) return [];
  return storms
    .map(x => {
      const wind =
          x.windKt === null ? null : r2(Math.max(0, 1 - Math.abs(x.windKt * 1.852 - s.windKmh!) / 100)),
        parts = {
          wind,
          season: season(s.month, x.startsOn),
          nearness: r2(Math.max(0, 1 - x.nearestKm / 500)),
        };
      return {
        ...x,
        parts,
        score: r2(
          wind === null
            ? (parts.season + parts.nearness) / 2
            : wind * 0.4 + parts.season * 0.2 + parts.nearness * 0.4,
        ),
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}
