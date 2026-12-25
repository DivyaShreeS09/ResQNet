// Yearly heat and rain summary from NASA POWER daily files (modelled, coarse grid).  node climate.mjs <power-dir> <out.json>
import fs from 'node:fs';
import path from 'node:path';
const [, , dir, out] = process.argv;
const cities = [];
for (const f of fs
  .readdirSync(dir)
  .filter(x => x.endsWith('.json'))
  .sort()) {
  const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  const fill = j.header.fill_value;
  const { T2M_MAX: T, PRECTOTCORR: P } = j.properties.parameter;
  const days = Object.keys(T);
  const byDay = {}; // calendar day -> 1991-2020 maxima inside a 15-day window
  const base = days.filter(d => d >= '19910101' && d <= '20201231' && T[d] !== fill);
  const doy = d =>
    Math.round(
      (Date.UTC(2001, +d.slice(4, 6) - 1, Math.min(+d.slice(6), d.slice(4, 6) === '02' ? 28 : 31)) -
        Date.UTC(2001, 0, 1)) /
        864e5,
    );
  for (const d of base) for (let k = -7; k <= 7; k++) (byDay[(doy(d) + k + 365) % 365] ??= []).push(T[d]);
  const p95 = Object.fromEntries(
    Object.entries(byDay).map(([k, v]) => {
      v.sort((a, b) => a - b);
      return [k, v[Math.floor(0.95 * (v.length - 1))]];
    }),
  );
  const years = [...new Set(days.map(d => d.slice(0, 4)))].map(y => {
    const ds = days.filter(d => d.startsWith(y)),
      t = ds.filter(d => T[d] !== fill),
      p = ds.filter(d => P[d] !== fill);
    return {
      year: +y,
      days: ds.length,
      missing: 2 * ds.length - t.length - p.length,
      hottestC: Math.max(...t.map(d => T[d])),
      unusuallyHotDays: t.filter(d => T[d] > p95[doy(d)]).length,
      rainMm: Math.round(p.reduce((a, d) => a + P[d], 0)),
    };
  });
  const normal = years.filter(y => y.year >= 1991 && y.year <= 2020).reduce((a, y) => a + y.rainMm, 0) / 30;
  cities.push({
    city: path.basename(f, '.json'),
    lat: j.geometry.coordinates[1],
    lon: j.geometry.coordinates[0],
    rainNormalMm: Math.round(normal),
    years: years.map(y => ({ ...y, rainPercentOfNormal: Math.round((100 * y.rainMm) / normal) })),
  });
}
fs.writeFileSync(
  out,
  JSON.stringify({
    source: 'NASA POWER (MERRA-2 model), daily, 1981-2025',
    method:
      'An unusually hot day is above the 95th percentile of 1991-2020 maxima for the same 15 days of the year. Rain is compared with the 1991-2020 yearly mean.',
    limits:
      'Model output for a grid cell about 50 km wide, not measurements. Not the IMD definition of a heatwave or drought.',
    cities,
  }),
);
for (const c of cities)
  console.log(
    c.city,
    c.rainNormalMm,
    c.years
      .filter(y => [2015, 2016, 2018, 2024].includes(y.year))
      .map(y => `${y.year}: hot ${y.unusuallyHotDays}, ${y.hottestC}C, rain ${y.rainPercentOfNormal}%`)
      .join(' | '),
    'missing',
    c.years.reduce((a, y) => a + y.missing, 0),
  );
