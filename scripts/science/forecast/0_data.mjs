import fs from 'node:fs';
// Collects what these tests need, from open sources. node 0_data.mjs <empty folder> rain|flow   (GHCN lists and the INDOFLOODS tables are fetched first; pauses keep within the free limits)
// Then: node 0_data.mjs <folder> more   for the three separate models, airport reports, gauge rain, satellite fires and forest weather
const D = process.argv[2] + '/',
  wait = ms => new Promise(r => setTimeout(r, ms));
const save = async (name, url) => {
  if (!fs.existsSync(D + name)) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${name}: ${r.status}`); // run it again later; what is there is kept
    fs.writeFileSync(D + name, Buffer.from(await r.arrayBuffer()));
  }
};
for (const [n, x] of [
  ['st.txt', 'stations'],
  ['inv.txt', 'inventory'],
])
  await save(n, `https://www.ncei.noaa.gov/pub/data/ghcn/daily/ghcnd-${x}.txt`);
for (const n of ['floodevents_indofloods.csv', 'metadata_indofloods.csv'])
  await save(n, `https://zenodo.org/api/records/14584655/files/${n}/content`);
const inv = {};
for (const l of fs.readFileSync(D + 'inv.txt', 'utf8').split('\n')) {
  const [id, la, lo, e, a, b] = l.trim().split(/\s+/);
  if (id?.startsWith('IN') && (e === 'PRCP' || e === 'TMAX'))
    (inv[id] ??= { la: +la, lo: +lo })[e] = [+a, +b];
}
const st = Object.entries(inv)
  .filter(
    ([, s]) =>
      s.la > 8 && s.la < 13.7 && s.lo > 76.1 && s.lo < 80.5 && (s.PRCP?.[1] >= 2024 || s.TMAX?.[1] >= 2024),
  )
  .map(([id, s]) => ({ id, ...s }));
const names = Object.fromEntries(
  fs
    .readFileSync(D + 'st.txt', 'utf8')
    .split('\n')
    .map(l => [l.slice(0, 11), [l.slice(41, 71).trim(), +l.slice(31, 37)]]),
);
st.forEach(s => ([s.name, s.elev] = names[s.id]));
console.log(st.length, st.map(s => s.name).join(', '));
fs.writeFileSync(D + 'stations.json', JSON.stringify(st));
if (process.argv[3] === 'rain') {
  for (const s of st) {
    const o = await fetch(
      `https://www.ncei.noaa.gov/access/services/data/v1?dataset=daily-summaries&stations=${s.id}&startDate=2024-01-01&endDate=2026-12-20&dataTypes=PRCP,TMAX&format=json&units=metric`,
    )
      .then(r => r.json())
      .catch(() => []);
    fs.writeFileSync(D + `obs-${s.id}.json`, JSON.stringify(o));
    const f = D + `fc-${s.id}.json`;
    if (fs.existsSync(f)) continue;
    const v = ['precipitation', 'temperature_2m']
      .flatMap(x => [1, 2, 3, 5, 7].map(k => `${x}_previous_day${k}`))
      .join(',');
    const r = await fetch(
      `https://previous-runs-api.open-meteo.com/v1/forecast?latitude=${s.la}&longitude=${s.lo}&hourly=${v}&start_date=2024-01-01&end_date=2026-12-20&timezone=Asia/Kolkata`,
    );
    if (!r.ok) {
      console.log(s.name, r.status, (await r.text()).slice(0, 150));
      await wait(60000);
      continue;
    }
    fs.writeFileSync(f, await r.text());
    console.log(s.name, o.length);
    await wait(9000);
  }
} else if (process.argv[3] === 'more') {
  const P =
      'https://previous-runs-api.open-meteo.com/v1/forecast?timezone=Asia/Kolkata&start_date=2024-02-05&end_date=2026-12-20',
    L = [1, 2, 3, 5, 7],
    of = (v, l) => v.flatMap(x => l.map(k => `${x}_previous_day${k}`)).join(',');
  for (const s of st.filter(x => !/BANGALORE|THIRU/.test(x.name))) {
    const c = `&latitude=${s.la}&longitude=${s.lo}`;
    await save(
      `mm-${s.id}.json`,
      `${P}${c}&models=ecmwf_ifs025,gfs_seamless,icon_seamless&hourly=${of(['precipitation', 'temperature_2m'], L)}`,
    );
    await save(
      `cg-${s.id}.json`,
      `${P}${c}&models=gfs_seamless&hourly=${of(['cape', 'wind_gusts_10m'], [1, 3])}`,
    );
    await wait(26000);
  }
  for (const a of ['VOMM', 'VOCB', 'VOMD', 'VOTR', 'VOTK', 'VOSM', 'VOPC'])
    await save(
      `metar-${a}.csv`,
      `https://mesonet.agron.iastate.edu/cgi-bin/request/asos.py?station=${a}&data=tmpf&data=wxcodes&data=gust&data=sknt&year1=2024&month1=1&day1=1&year2=2026&month2=12&day2=25&tz=UTC&format=onlycomma&report_type=3&report_type=4`,
    );
  for (const y of [2024, 2025, 2026])
    await save(`cpc-${y}.nc`, `https://downloads.psl.noaa.gov/Datasets/cpc_global_precip/precip.${y}.nc`);
  for (let y = 2019; y <= 2025; y++)
    await save(
      `fire-${y}.csv`,
      `https://firms.modaps.eosdis.nasa.gov/data/country/viirs-jpss1/${y}/viirs-jpss1_${y}_India.csv`,
    );
  const C = [
    [11.6, 76.6],
    [11.6, 77.2],
    [10.3, 77.5],
    [9.7, 77.3],
    [12.6, 78.8],
    [8.7, 77.3],
    [11.3, 78.4],
    [12.2, 77.8],
  ];
  for (const [i, c] of C.entries()) {
    await save(
      `era-${i}.json`,
      `https://archive-api.open-meteo.com/v1/archive?latitude=${c[0]}&longitude=${c[1]}&start_date=2019-01-01&end_date=2025-12-31&daily=precipitation_sum,temperature_2m_max,relative_humidity_2m_min,wind_speed_10m_max&timezone=Asia/Kolkata`,
    );
    await wait(20000);
  }
} else {
  const g = fs
    .readFileSync(D + 'metadata_indofloods.csv', 'utf8')
    .split('\n')
    .map(l => l.split(','));
  for (const m of g.filter(m => m.includes('Tamil Nadu') || m[3] === 'Biligundulu')) {
    const i = m.findIndex(
      (x, k) => k > 3 && /^\d+\.\d+$/.test(x) && +x < 14 && +x > 8 && +m[k + 1] > 76 && +m[k + 1] < 81,
    );
    const f = D + `flow-${m[0].split('-').pop()}.json`;
    if (fs.existsSync(f)) continue;
    // the river cell of the model can sit beside the gauge: ask for the 3x3 cells around it, keep the largest mean flow
    const la = +m[i],
      lo = +m[i + 1];
    const u = (a, b, p) =>
      fetch(
        `https://flood-api.open-meteo.com/v1/flood?latitude=${a}&longitude=${b}&daily=river_discharge&${p}`,
      ).then(r => r.json());
    const P = [-0.05, 0, 0.05].flatMap(a =>
      [-0.05, 0, 0.05].map(b => [+(la + a).toFixed(3), +(lo + b).toFixed(3)]),
    );
    const near = await u(
      P.map(p => p[0]).join(','),
      P.map(p => p[1]).join(','),
      'start_date=2019-10-20&end_date=2019-11-02',
    );
    if (!Array.isArray(near)) {
      console.log(m[3], JSON.stringify(near).slice(0, 150));
      await wait(60000);
      continue;
    }
    const q = near.map(n => n.daily.river_discharge.reduce((x, y) => x + (y ?? 0), 0)),
      b = q.indexOf(Math.max(...q));
    const all = await u(P[b][0], P[b][1], 'start_date=2003-01-01&end_date=2020-05-27');
    if (!all.daily) {
      console.log(m[3], JSON.stringify(all).slice(0, 150));
      await wait(60000);
      continue;
    }
    fs.writeFileSync(
      f,
      JSON.stringify({ gauge: m[0], name: m[3], lat: la, lng: lo, cell: P[b], ...all.daily }),
    );
    console.log(m[3], P[b], Math.max(...all.daily.river_discharge));
    await wait(45000);
  }
}
