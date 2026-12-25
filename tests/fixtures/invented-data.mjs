// Writes a small INVENTED map and invented analysis files, so browser tests can run where the real files are not installed (GitHub).
// Nothing here is a measurement or a real place. Usage: node tests/fixtures/invented-data.mjs <folder>   (then BASEMAP_DIR and SCIENCE_DIR = <folder>)
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if (!dir) throw new Error('Give a folder to write to');
fs.mkdirSync(dir, { recursive: true });
const put = (name, x) =>
  fs.writeFileSync(
    path.join(dir, name),
    typeof x === 'object' && !Buffer.isBuffer(x) ? JSON.stringify(x) : x,
  );
const f = (type, coordinates, properties = {}) => ({
  type: 'Feature',
  properties,
  geometry: { type, coordinates },
});
const fc = (name, features, more = {}) =>
  put(`${name}.geojson`, { type: 'FeatureCollection', note: 'INVENTED TEST DATA', ...more, features });
const box = (w, s, e, n) => [
  [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
    [w, s],
  ],
];
const pixel = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

fc('states', [f('Polygon', box(76, 8, 80.32, 14), { name: 'TEST State' })]);
fc('coast', [
  f('LineString', [
    [80.32, 8],
    [80.32, 14],
  ]),
]);
fc('rivers', [
  f(
    'LineString',
    [
      [78, 13],
      [80.32, 13.02],
    ],
    { name: 'TEST River' },
  ),
]);
fc('lakes', [f('Polygon', box(79, 12, 79.1, 12.1), { name: 'TEST Lake' })]);
fc('places', [f('Point', [80.27, 13.08], { name: 'TEST Town' })]);
fc('osm-waterbodies', [f('Polygon', box(80.1, 13.1, 80.14, 13.14), { n: 'TEST Pond' })]);
fc('osm-districts', [
  f(
    'LineString',
    [
      [80, 13.05],
      [80.3, 13.05],
    ],
    { d: ['TEST North', 'TEST South'] },
  ),
]);
fc('osm-rail', [
  f(
    'LineString',
    [
      [80.2, 12.8],
      [80.25, 13.3],
    ],
    { c: 'rail', n: 'TEST Line' },
  ),
]);
fc('osm-footprints', [
  f('Polygon', box(80.26, 13.08, 80.262, 13.082), { k: 'community_centre', n: 'TEST Hall' }),
]);

const width = 440,
  height = 590,
  west = 79.95,
  north = 13.35,
  step = 0.001,
  grid = new Int16Array(width * height); // decimetres: a hill in the west, a flat coast with small hollows, sea in the last columns
for (let y = 0; y < height; y++)
  for (let x = 0; x < width; x++)
    grid[y * width + x] =
      x > 365
        ? 0
        : Math.round(
            20 +
              (365 - x) / 6 +
              15 * (1 + Math.sin(x / 5) * Math.cos(y / 6)) +
              1100 * Math.exp(-(((x - 160) / 9) ** 2 + ((y - 390) / 9) ** 2)),
          );
put('terrain-grid.bin', Buffer.from(grid.buffer));
put('terrain-hillshade.png', pixel);
const photo = file => {
  put(file, pixel);
  return {
    file,
    bounds: [
      [12.76, 79.95],
      [13.35, 80.39],
    ],
  };
};
put('satellite.geojson', {
  date: '2020-01-01',
  credit: 'INVENTED TEST PICTURE',
  wide: photo('satellite-chennai.webp'),
  detail: photo('satellite-chennai-detail.webp'),
});
put('terrain.geojson', {
  width,
  height,
  west,
  north,
  stepDeg: step,
  unit: 'decimetres above mean sea level',
  hillshadeBounds: [
    [12.76, 79.95],
    [13.35, 80.39],
  ],
  source: 'INVENTED TEST TERRAIN',
  note: 'Surface heights: roofs and tree tops are included. Typical height error is a few metres. Cells are about 110 m wide.',
}); // the app's own wording, so the Tamil check covers it

const r3 = x => Math.round(x * 1000) / 1000,
  line = (n, at) => Array.from({ length: n }, (_, i) => at(i).map(r3)); // roads cross at shared points, as they do on the real map
fc(
  'osm-roads',
  Array.from({ length: 16 }, (_, k) => [
    f(
      'LineString',
      line(31, i => [80 + i / 100, 12.8 + k / 50 + 0.001]),
      { c: k % 3 ? 'primary' : 'trunk', n: `TEST Road ${k}` },
    ),
    f(
      'LineString',
      line(51, i => [80 + k / 50, 12.8 + i / 100 + 0.001]),
      { c: 'secondary', n: k % 4 ? `TEST Street ${k}` : null },
    ),
  ]).flat(),
);
fc('osm-waterways', [
  f(
    'LineString',
    line(29, i => [80 + i / 100, 13.012 + i / 5000]),
    { c: 'river', n: 'Adyar River (TEST)' },
  ),
]);
const hollow = (lng, lat) => {
  let best = [Infinity];
  const cx = Math.round((lng - west) / step),
    cy = Math.round((north - lat) / step);
  for (let y = cy - 12; y <= cy + 12; y++)
    for (let x = cx - 12; x <= cx + 12; x++)
      if (grid[y * width + x] < best[0]) best = [grid[y * width + x], x, y];
  return [west + (best[1] + 0.5) * step, north - (best[2] + 0.5) * step];
};
const kinds = ['hospital', 'power_substation', 'police', 'fire_station', 'hospital', 'power_plant'],
  spots = Array.from({ length: 36 }, (_, i) => hollow(80.17 + (i % 6) / 50, 12.95 + Math.floor(i / 6) / 40));
fc(
  'osm-infrastructure',
  [...spots, [80.112, 12.961], [80.108, 12.958]].map((at, i) =>
    f('Point', at, {
      id: `node/${i + 1}`,
      k: kinds[i % 6],
      n: `TEST ${i % 6 === 0 && i < 6 ? 'Apollo Hospital' : kinds[i % 6]} ${i + 1}`,
    }),
  ),
);

const bounds = [
    [12.9, 80],
    [13.2, 80.3],
  ],
  day = ['2015-10-19', '2015-11-12', '2015-11-24', '2015-12-06', '2015-12-18'];
for (const n of ['s1-test-vv', 's1-test-newwater', 's2-test-falsecolour', 's2-test-water'])
  put(`${n}.png`, pixel);
put('s1-flood-2015.json', {
  note: 'INVENTED TEST DATA',
  referenceDate: day[0],
  resolutionM: 20,
  minMappingUnitHa: 1,
  calibration: { heldOutPermanentWaterRecall: 0.5, heldOutDryLandFalseWater: 0.01 },
  scenes: day.map((date, i) => ({
    date,
    radarImage: 's1-test-vv.png',
    bounds,
    ...(i && { overlay: 's1-test-newwater.png', overlayBounds: bounds, newWaterHa: i }),
  })),
});
put('exposure-2015.json', {
  limits: 'INVENTED TEST DATA',
  dates: day.slice(1).map(date => ({
    date,
    roads: [{ c: 'primary', km: 1 }],
    places: [
      {
        osm: 'node/1',
        kind: 'hospital',
        name: 'TEST Apollo Hospital 1',
        metresFromMappedWater: 1,
        lat: 13.05,
        lon: 80.24,
      },
    ],
  })),
});
put('s2-reservoirs-2019.json', {
  note: 'INVENTED TEST DATA',
  scenes: ['2018-05-11', '2019-05-11', '2019-06-15'].map((date, i) => ({
    date,
    falseColour: 's2-test-falsecolour.png',
    water: 's2-test-water.png',
    bounds,
    reservoirs: { 'TEST Lake': { waterHa: 3 - i, clearViewShare: 1 } },
  })),
});
put('climate-power.json', {
  source: 'INVENTED TEST DATA',
  method: 'none',
  limits: 'none',
  cities: [
    {
      city: 'chennai',
      rainNormalMm: 1,
      years: [2024, 2025].map(year => ({
        year,
        hottestC: 1,
        unusuallyHotDays: 1,
        rainMm: 1,
        rainPercentOfNormal: 100,
      })),
    },
  ],
});
const m = { n: 1, maeM: 1, interval90: { coverageOnTest: 0.5 } },
  all = { straightLine: m, gradientBoosting: m, ridge: m, carryLastReadingForward: m };
put('ml-river-gap.json', { note: 'INVENTED TEST DATA', laterPeriod: { '6h': { all }, '24h': { all } } });
