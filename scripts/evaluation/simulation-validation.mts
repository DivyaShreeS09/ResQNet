// Compares the simulation engines with what was measured in real disasters. Prints every figure, good or bad, and writes them to a file.
//   BASEMAP_DIR=... SCIENCE_DIR=... IBTRACS_CSV=... DATABASE_URL=... npx tsx scripts/evaluation/simulation-validation.mts <out.json>
import fs from 'node:fs';
import { loadTwin } from '../../src/backend/services/twinData';
import { createDb } from '../../src/backend/db';
import { spreadFromSea } from '../../src/simulation/scenario';
import { cellAt, pond, TILE } from '../../src/simulation/water';
import { STUDIO_START, POND_M } from '../../src/shared/simulation';
import { windAt } from '../../src/shared/weather';

const d = (await loadTwin())!,
  out: Record<string, unknown> = { ranAt: new Date().toISOString() },
  round = (x: number, n = 3) => Math.round(x * 10 ** n) / 10 ** n;
const median = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN;
};
const ranks = (a: number[]) => {
  const o = a.map((v, i) => [v, i]).sort((x, y) => x[0] - y[0]),
    r = new Array(a.length);
  for (let i = 0; i < o.length;) {
    let j = i;
    while (j < o.length && o[j][0] === o[i][0]) j++;
    for (let k = i; k < j; k++) r[o[k][1]] = (i + j - 1) / 2;
    i = j;
  }
  return r as number[];
};
const pearson = (a: number[], b: number[]) => {
  const ma = a.reduce((x, y) => x + y, 0) / a.length,
    mb = b.reduce((x, y) => x + y, 0) / b.length;
  let s = 0,
    u = 0,
    v = 0;
  a.forEach((x, i) => {
    s += (x - ma) * (b[i] - mb);
    u += (x - ma) ** 2;
    v += (b[i] - mb) ** 2;
  });
  return s / Math.sqrt(u * v);
};

// 1. Rain water model against new open water seen by Sentinel-1 radar in Chennai, November and December 2015.
{
  const { sea } = spreadFromSea(d, 0),
    R = d.radar2015!,
    seen = new Uint8Array(d.grid.length),
    land: number[] = [];
  for (let i = 0; i < d.grid.length; i++) {
    if (sea[i]) continue;
    land.push(i);
    const k = Math.round(d.stepDeg / R.stepDeg),
      x = (i % d.width) * k,
      y = Math.floor(i / d.width) * k;
    let n = 0;
    for (let a = 0; a < k; a++) for (let b = 0; b < k; b++) n += R.mask[(y + a) * R.width + x + b] ?? 0;
    seen[i] = n * 2 >= k * k ? 1 : 0;
  } // half of the cell or more
  const observed = land.filter(i => seen[i]).length,
    base = observed / land.length;
  const score = (yes: (i: number) => boolean) => {
    let hit = 0,
      said = 0;
    for (const i of land)
      if (yes(i)) {
        said++;
        if (seen[i]) hit++;
      }
    return {
      shareOfLandMarked: round(said / land.length),
      observedWaterFound: round(hit / observed),
      markedThatWasWater: round(hit / said),
      criticalSuccessIndex: round(hit / (said + observed - hit)),
      timesBetterThanChance: round(hit / said / base, 2),
    };
  };
  const tileOf = (i: number) =>
      Math.floor(Math.floor(i / d.width) / TILE) * Math.ceil(d.width / TILE) +
      Math.floor((i % d.width) / TILE),
    share = (v: (i: number) => number) => {
      const m = new Map<number, [number, number]>();
      for (const i of land) {
        const t = m.get(tileOf(i)) ?? [0, 0];
        t[0] += v(i);
        t[1]++;
        m.set(tileOf(i), t);
      }
      return [...m]
        .filter(([, t]) => t[1] >= 50)
        .sort((a, b) => a[0] - b[0])
        .map(([, t]) => t[0] / t[1]);
    },
    seenShare = ranks(share(i => seen[i]));
  const rows = [100, 200, 300, 500].map(mm => {
    const depth = pond(
        d,
        sea,
        { ...STUDIO_START, rainMmHr: mm / 10, drainMmHr: 0, blockagePct: 100, releaseM3s: 100 },
        10,
      ),
      wet = (i: number) => depth[i] >= POND_M,
      n = land.filter(wet).length,
      low = [...land].sort((a, b) => d.grid[a] - d.grid[b]),
      marked = new Set(low.slice(0, n));
    return {
      rainNotDrainedMm: mm,
      model: {
        ...score(wet),
        rankCorrelationOfSquares: round(pearson(ranks(share(i => (wet(i) ? 1 : 0))), seenShare)),
      },
      baselineLowestGroundSameArea: {
        ...score(i => marked.has(i)),
        rankCorrelationOfSquares: round(pearson(ranks(share(i => -d.grid[i])), seenShare)),
      },
    };
  });
  out.rainWater = { landCells: land.length, cellMetres: 111, observedShareOfLand: round(base), rows };
}
// 2. Wind ring against the measured radius of gale-force wind (34 knots) of every North Indian Ocean storm that has one.
{
  const rows = fs.readFileSync(process.env.IBTRACS_CSV!, 'utf8').split('\n'),
    h = rows[0].split(','),
    at = (n: string) => h.indexOf(n),
    c = {
      y: at('ISO_TIME'),
      w: at('USA_WIND'),
      m: at('USA_RMW'),
      q: ['NE', 'SE', 'SW', 'NW'].map(x => at(`USA_R34_${x}`)),
      sid: at('SID'),
    };
  const fixes = rows
    .slice(2)
    .map(x => x.split(','))
    .filter(r => r.length > 100)
    .map(r => ({
      sid: r[c.sid],
      year: Number(r[c.y].slice(0, 4)),
      v: Number(r[c.w]),
      rmw: Number(r[c.m]) * 1.852,
      r34: c.q
        .map(i => r[i].trim())
        .filter(x => x !== '' && Number(x) > 0)
        .map(Number),
    }))
    .filter(f => f.v >= 40 && f.rmw > 0 && f.r34.length === 4)
    .map(f => ({ ...f, r34: (f.r34.reduce((a, b) => a + b, 0) / 4) * 1.852 }));
  const reach = (v: number, rmw: number, x: number) => rmw * (v / 34) ** (1 / x),
    test = (list: typeof fixes, x: number) => {
      const e = list.map(f => reach(f.v, f.rmw, x) / f.r34);
      return {
        fixes: list.length,
        storms: new Set(list.map(f => f.sid)).size,
        medianRatioModelToMeasured: round(median(e), 2),
        medianErrorKm: Math.round(median(list.map((f, i) => Math.abs(e[i] - 1) * f.r34))),
        withinAThird: round(e.filter(r => r > 2 / 3 && r < 1.5).length / e.length, 2),
      };
    };
  const past = fixes.filter(f => f.year < 2018),
    later = fixes.filter(f => f.year >= 2018),
    xs = Array.from({ length: 41 }, (_, i) => 0.3 + i * 0.02),
    loss = (x: number) => median(past.map(f => Math.abs(Math.log(reach(f.v, f.rmw, x) / f.r34)))),
    best = xs.reduce((a, b) => (loss(b) < loss(a) ? b : a));
  const used =
    Math.log(
      windAt({ at: '', lat: 13, lng: 80, windKmh: 100 }, { lat: 13 + 200 / 111.2, lng: 80 }, 40) / 100,
    ) / Math.log(40 / 200); // the exponent the engine really uses
  out.cycloneWind = {
    years: [Math.min(...fixes.map(f => f.year)), Math.max(...fixes.map(f => f.year))],
    exponentInEngine: round(used, 2),
    engineAll: test(fixes, used),
    engineFrom2018: test(later, used),
    exponentThatFitsBefore2018Best: round(best, 2),
    thatExponentFrom2018: test(later, best),
    byStrengthFrom2018: Object.fromEntries(
      [
        [40, 64],
        [64, 96],
        [96, 200],
      ].map(([a, b]) => [
        `${a}-${b} kt`,
        test(
          later.filter(f => f.v >= a && f.v < b),
          used,
        ),
      ]),
    ),
  };
}
// 3. Ground joined to the sea below a chosen level, against the run-up measured after the tsunami of 26 December 2004.
{
  const db = createDb(process.env.DATABASE_URL!),
    pts = (
      await db.withContext({ kind: 'service' }, q =>
        q.query(
          `SELECT properties->>'place' place, (properties->>'heightM')::float8 h, (properties->>'inlandM')::float8 inland, ST_Y(location) lat, ST_X(location) lng FROM hazard_records WHERE kind='tsunami_observation' AND observed_on='2004-12-26' AND properties->>'heightM' IS NOT NULL AND ST_X(location) BETWEEN $1 AND $2 AND ST_Y(location) BETWEEN $3 AND $4`,
          [d.west, d.west + d.width * d.stepDeg, d.north - d.height * d.stepDeg, d.north],
        ),
      )
    ).rows as { place: string; h: number; inland: number | null; lat: number; lng: number }[];
  await db.close();
  const { sea } = spreadFromSea(d, 0),
    rows = pts
      .filter(p => p.inland)
      .map(p => {
        const { joined } = spreadFromSea(d, p.h),
          y = Math.floor((d.north - p.lat) / d.stepDeg);
        let far = 0,
          mine = -1; // straight inland from the shore, along the row of the point
        for (let r = Math.max(0, y - 2); r <= Math.min(d.height - 1, y + 2); r++) {
          let x = d.width - 1;
          while (x >= 0 && sea[r * d.width + x]) x--;
          let n = 0;
          while (x - n >= 0 && joined[r * d.width + x - n]) n++;
          mine = Math.max(mine, n);
        }
        far = mine * d.stepDeg * 111_195 * Math.cos((p.lat * Math.PI) / 180);
        const i = cellAt(d, p.lat, p.lng);
        return {
          place: p.place,
          runUpM: p.h,
          measuredInlandM: p.inland,
          modelInlandM: Math.round(far),
          groundAtPointM: i < 0 ? null : d.grid[i] / 10,
        };
      });
  out.seaLevel = {
    points: pts.length,
    withInlandDistance: rows.length,
    medianMeasuredM: median(rows.map(r => r.measuredInlandM!)),
    medianModelM: median(rows.map(r => r.modelInlandM)),
    medianErrorM: median(rows.map(r => Math.abs(r.modelInlandM - r.measuredInlandM!))),
    rankCorrelation:
      rows.length > 4
        ? round(pearson(ranks(rows.map(r => r.modelInlandM)), ranks(rows.map(r => r.measuredInlandM!))))
        : null,
    rows,
  };
}
fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
process.exit(0);
