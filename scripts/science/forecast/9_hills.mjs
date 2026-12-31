// Highest temperature at three hill stations: NOAA GFS as it was given one and three days ahead, raw and corrected for height, against thermometers.
// Nothing is fitted: the correction is the textbook 6.5 °C for each kilometre.
// Usage: node 9_hills.mjs <folder with i_<station>_<year>.csv from NOAA ISD and m_<id>.json past GFS runs> <output.json>
import fs from 'node:fs';
const [, , dir, out] = process.argv,
  LAPSE = 0.0065,
  cells = l => l.match(/("([^"]*)"|[^,]*)(,|$)/g).map(x => x.replace(/,$/, '').replace(/^"|"$/g, '')),
  back = (d, k) => new Date(Date.parse(d) - 864e5 * k).toISOString().slice(0, 10),
  mean = v => v.reduce((a, b) => a + b, 0) / v.length,
  r1 = x => Math.round(x * 10) / 10,
  r2 = x => Math.round(x * 100) / 100;
/** The highest hour of 03 to 12 UTC, daytime in India, of the run made k days before. Days with fewer than 9 hours are left out. */
const model = file => {
  const j = JSON.parse(fs.readFileSync(file)),
    max = {};
  for (const k of [1, 3]) {
    const d = {};
    j.hourly.time.forEach((t, i) => {
      const h = +t.slice(11, 13),
        v = j.hourly[`temperature_2m_previous_day${k}`][i];
      if (h >= 3 && h <= 12 && v != null) (d[t.slice(0, 10)] ??= []).push(v);
    });
    max[k] = Object.fromEntries(
      Object.entries(d)
        .filter(([, v]) => v.length >= 9)
        .map(([a, v]) => [a, Math.max(...v)]),
    );
  }
  return { z: j.elevation, max };
};
/** Measured maxima (KA groups of 12 hours or more, quality 1 or 5), written to the day they belong to. */
const seenAt = id => {
  const seen = {};
  for (const y of [2024, 2025]) {
    const [head, ...rows] = fs.readFileSync(`${dir}/i_${id}_${y}.csv`, 'utf8').trim().split('\n').map(cells),
      col = c => head.indexOf(c);
    for (const r of rows)
      for (const c of ['KA1', 'KA2']) {
        const v = (r[col(c)] ?? '').split(',');
        if (v[1] !== 'M' || +v[0] < 120 || v[2] === '+9999' || !'15'.includes(v[3])) continue;
        const at = r[col('DATE')],
          hour = +at.slice(11, 13),
          day = hour <= 4 ? back(at.slice(0, 10), 1) : hour >= 12 ? at.slice(0, 10) : null;
        if (day) seen[day] = +v[2] / 10;
      }
  }
  return seen;
};
const town = model(`${dir}/m_mdu.json`),
  rows = [],
  summary = {};
for (const [name, id, z, m] of [
  ['Kodaikanal', '43339099999', 2343, '433390'],
  ['Ooty', '43317099999', 2249, '433170'],
  ['Coonoor', '43318099999', 1747, '433180'],
]) {
  const seen = seenAt(id),
    M = model(`${dir}/m_${m}.json`),
    down = LAPSE * (z - M.z);
  summary[name] = { stationM: z, modelM: M.z };
  for (const k of [1, 3]) {
    const days = Object.keys(seen)
        .filter(d => M.max[k][d] != null && town.max[k][d] != null)
        .sort(),
      mae = (f, on = days) => r2(mean(on.map(d => Math.abs(f(d) - seen[d])))),
      with0 = days.filter(d => seen[back(d, k)] != null);
    summary[name][k] = {
      days: days.length,
      from: days[0],
      to: days.at(-1),
      corrected: mae(d => M.max[k][d] - down),
      raw: mae(d => M.max[k][d]),
      madurai: mae(d => town.max[k][d]),
      lastReading: mae(d => seen[back(d, k)], with0),
      within3: Math.round(
        (100 * days.filter(d => Math.abs(M.max[k][d] - down - seen[d]) <= 3).length) / days.length,
      ),
    };
    for (const d of days) rows.push([k, name, d, r1(M.max[k][d]), r1(M.max[k][d] - down), seen[d]]);
  }
}
fs.writeFileSync(
  out,
  `{"note":"Mean absolute error in °C. madurai: the forecast for Madurai used for the hill, as ResQNet did before.","summary":${JSON.stringify(summary)},\n"columns":["days_ahead","station","day","model_c","corrected_c","measured_c"],"rows":[\n${rows.map(r => JSON.stringify(r)).join(',\n')}\n]}\n`,
);
console.log(JSON.stringify(summary, null, 1), rows.length);
