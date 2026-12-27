// Puts the results together in src/shared/forecast-skill.json. node 4_pack.mjs <working folder> <earlier forecast-skill.json> <evaluation.json of 8_evaluate.py>
import fs from 'node:fs';
const D = process.argv[2] + '/',
  r = JSON.parse(fs.readFileSync(D + 'res.json')),
  f = JSON.parse(fs.readFileSync(D + 'res2.json')),
  three = JSON.parse(fs.readFileSync(D + 'rain3.json')),
  upstream = JSON.parse(fs.readFileSync(D + 'river3.json')),
  out = 'src/shared/forecast-skill.json',
  old = JSON.parse(fs.readFileSync(process.argv[3])),
  full = JSON.parse(fs.readFileSync(process.argv[4]));
// Difference between the regional NOAA file and the source used for fitting, mean of nine runs in December 2026
const off = {
    Vellore: -1.28,
    Cuddalore: 1.23,
    Coimbatore: 0.02,
    'Chennai (Minambakkam)': 1.36,
    Kanniyakumari: 0.36,
    Madurai: -0.08,
    Pamban: -0.03,
    Tondi: 0.8,
    Salem: 1.38,
    Nagappattinam: -0.45,
    Tiruchchirapalli: -0.08,
    Karaikal: -0.39,
  },
  air = { IN020040900: 'VOMM', IN020031700: 'VOCB', IN020081700: 'VOMD', IN020130700: 'VOTR' };
const cut = c => c && { tp: c.tp, fp: c.fp, tn: c.tn, fn: c.fn },
  t = x => ({
    events: x.events,
    days: x.days,
    trainEvents: x.trainEvents,
    brierSkill: x.brierSkill,
    brierSkill90: x.brierSkill90,
    line: x.chance,
    model: cut(x.model),
    persistence: cut(x.persistence),
    climatology: cut(x.climatology),
    raw: cut(x.raw_gfs ?? x.raw_cape),
    anyStation: cut(x.anyStationDay),
    calibration: x.calibration,
    ...(x.coef ? { coef: x.coef, intercept: x.intercept } : {}),
  }),
  all = (o, k = Object.keys(o)) => Object.fromEntries(k.filter(l => o[l].model).map(l => [l, t(o[l])]));
const J = {
  test: { from: '2025-10-01', to: '2026-12-20', trainFrom: '2024-02-06' },
  completeness: r.completeness,
  stations: old.stations.map(s => ({
    id: s.id,
    name: s.name,
    lat: s.lat,
    lng: s.lng,
    offsetC: off[s.name],
    airport: air[s.id] ?? null,
    clim: r.clim[s.id],
    heat: Object.fromEntries(Object.entries(r.gfsheat).map(([l, h]) => [l, h.coef[s.id]])),
  })),
  rain: all(r['gfs64.5']),
  /** Three models together (6_three_models.py): `watch` is the low line, `balance` the earlier warning line. In use now: `likely` (20%) and `possible` (5%). */
  three: Object.fromEntries(
    Object.entries(three).map(([l, { three: m, events, days, eventDates }]) => [
      l,
      {
        events,
        days,
        eventDates,
        ...m,
        likely: { line: 0.2, ...cut(full.rain[l].lines.cost5) },
        possible: { line: 0.05, ...cut(full.rain[l].lines.cost20) },
      },
    ]),
  ),
  rain35: all(r.gfs35),
  storm: all(r.gfsthunder),
  heat: Object.fromEntries(
    Object.entries(r.gfsheat).map(([l, { coef, hot, hotPersistence, hotRaw, ...h }]) => [
      l,
      { ...h, hot: cut(hot), hotPersistence: cut(hotPersistence), hotRaw: cut(hotRaw) },
    ]),
  ),
  severalModels: {
    rain: all(r['rain64.5']),
    heat: Object.fromEntries(
      Object.entries(r.heat).map(([l, h]) => [l, { mae: h.mae, skill90: h.skill90, hot: cut(h.hot) }]),
    ),
    storm: all(r.thunder),
  },
  fire: {
    ...f.fire,
    model: cut(f.fire.model),
    persistence: cut(f.fire.persistence),
    climatology: cut(f.fire.climatology),
    perForest: Object.values(f.fire.perForest).map(cut),
    beatsYesterday: f.fireVsYesterday,
  },
  river: {
    events: f.river.events,
    /** The attempt with measured upstream rain (7_river_rain.py). Not in use: no better. */
    withRain: upstream.events,
    days: cut(f.river.days),
    climatologyDays: cut(f.river.climatologyDays),
    gauges: f.river.gauges.map(g =>
      g.excluded
        ? { gauge: g.gauge, excluded: g.excluded }
        : {
            gauge: g.gauge,
            line: g.line,
            floods: g.floods,
            caught: g.caught,
            missed: g.missed,
            falseRises: g.falseRises,
          },
    ),
  },
  sea: {
    Colombo: { days: 349, corr: 0.97, rmseMm: 32 },
    Visakhapatnam: { days: 40, corr: 0.98, rmseMm: 101 },
  },
  earlier: { rain: old.rain['1'], heat: old.heat['1'], river: old.river.total },
};
fs.writeFileSync(out, JSON.stringify(J));
console.log(fs.statSync(out).size, Object.keys(J.rain), Object.keys(J.storm), J.stations[0]);
