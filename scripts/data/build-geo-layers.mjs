// District outlines, rail, building footprints, public places and the 3D terrain grid.  node build-geo-layers.mjs <osm2-dir> <science-dir> <dem.bin> <basemap-dir>
// dem.bin: gdalwarp -t_srs EPSG:4326 -te 79.95 12.76 80.39 13.35 -ts 440 590 -r average -ot Float32 (Copernicus DEM GLO-30), then gdal_translate -of ENVI.
// Overpass queries: relations admin_level=5 in Tamil Nadu; railway=rail|subway|light_rail; footprints of public buildings and substations (all "out geom").
import fs from 'node:fs';
import path from 'node:path';
const [, , osm, sci, dem, out] = process.argv;
const el = f => JSON.parse(fs.readFileSync(path.join(osm, f), 'utf8')).elements;
const name = t => t['name:en'] ?? t.name ?? null;
const r5 = v => Math.round(v * 1e5) / 1e5,
  xy = g => g.map(p => [r5(p.lon), r5(p.lat)]),
  F = (geometry, properties) => ({ type: 'Feature', properties, geometry });
const put = (n, features, note) => {
  const b = JSON.stringify({
    type: 'FeatureCollection',
    attribution: '© OpenStreetMap contributors, ODbL',
    ...(note ? { note } : {}),
    features,
  });
  fs.writeFileSync(path.join(out, `${n}.geojson`), b);
  console.log(n, features.length, b.length);
};
/** Douglas-Peucker, tolerance in degrees. For display only. */
function simplify(p, tol) {
  if (p.length < 3) return p;
  const [a, b] = [p[0], p.at(-1)],
    dx = b[0] - a[0],
    dy = b[1] - a[1],
    len = Math.hypot(dx, dy);
  let m = 0,
    k = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const d = len
      ? Math.abs(dy * (p[i][0] - a[0]) - dx * (p[i][1] - a[1])) / len
      : Math.hypot(p[i][0] - a[0], p[i][1] - a[1]);
    if (d > m) {
      m = d;
      k = i;
    }
  }
  return m <= tol ? [a, b] : [...simplify(p.slice(0, k + 1), tol).slice(0, -1), ...simplify(p.slice(k), tol)];
}

const districts = el('districts.json');
if (districts.length !== 38) throw new Error(`expected 38 districts, got ${districts.length}`);
const ways = new Map(); // neighbours share an outline: draw it once
for (const d of districts)
  for (const m of d.members)
    if (m.type === 'way' && m.geometry && m.role !== 'inner')
      ways.set(m.ref, {
        g: m.geometry,
        d: [...(ways.get(m.ref)?.d ?? []), name(d.tags).replace(/ District$/, '')],
      });
put(
  'osm-districts',
  [
    ...[...ways.values()].map(w =>
      F({ type: 'LineString', coordinates: simplify(xy(w.g), 0.001) }, { d: w.d }),
    ),
    ...districts.map(d =>
      F(
        {
          type: 'Point',
          coordinates: [
            r5((d.bounds.minlon + d.bounds.maxlon) / 2),
            r5((d.bounds.minlat + d.bounds.maxlat) / 2),
          ],
        },
        { n: name(d.tags).replace(/ District$/, ''), osm: `relation/${d.id}` },
      ),
    ),
  ],
  'Drawn by volunteers. NOT verified government boundaries. Never used to assign a report to a district.',
);
put(
  'osm-rail',
  el('rail.json')
    .filter(e => e.geometry)
    .map(e =>
      F(
        { type: 'LineString', coordinates: simplify(xy(e.geometry), 0.00005) },
        { c: e.tags.railway, n: name(e.tags) },
      ),
    ),
);
put(
  'osm-footprints',
  el('footprints.json')
    .filter(e => e.geometry?.length > 3)
    .map(e =>
      F(
        { type: 'Polygon', coordinates: [xy(e.geometry)] },
        {
          k: ['hospital', 'police', 'fire_station', 'school', 'community_centre', 'bus_station'].includes(
            e.tags.amenity,
          )
            ? e.tags.amenity
            : e.tags.power
              ? 'power_substation'
              : e.tags.building === 'train_station'
                ? 'train_station'
                : e.tags.building === 'hospital'
                  ? 'hospital'
                  : 'public_building',
          n: name(e.tags),
        },
      ),
    ),
);
const infra = JSON.parse(fs.readFileSync(path.join(sci, 'infrastructure.json'), 'utf8'));
put(
  'osm-infrastructure',
  infra.points.map(p =>
    F({ type: 'Point', coordinates: [r5(p.lon), r5(p.lat)] }, { id: p.osm, k: p.kind, n: p.name }),
  ),
  infra.note,
);

const W = 440,
  H = 590,
  raw = fs.readFileSync(dem),
  v = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
if (v.length !== W * H) throw new Error('unexpected terrain size');
let holes = 0;
const grid = Int16Array.from(v, m => (m < -3 ? (holes++, 0) : Math.round(m * 10))); // a few cells read tens of metres below sea level: processing artefacts
fs.writeFileSync(path.join(out, 'terrain-grid.bin'), Buffer.from(grid.buffer));
fs.copyFileSync(path.join(sci, 'terrain-hillshade.png'), path.join(out, 'terrain-hillshade.png'));
fs.writeFileSync(
  path.join(out, 'terrain.geojson'),
  JSON.stringify({
    width: W,
    height: H,
    west: 79.95,
    north: 13.35,
    stepDeg: 0.001,
    unit: 'decimetres above mean sea level',
    artefactCellsSetToZero: holes,
    hillshadeBounds: JSON.parse(fs.readFileSync(path.join(sci, 'terrain.json'), 'utf8')).bounds,
    source:
      'Copernicus DEM GLO-30, © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA; all rights reserved',
    note: 'Surface heights: roofs and tree tops are included. Typical height error is a few metres. Cells are about 110 m wide.',
  }),
);
console.log('terrain', W, H, 'artefacts', holes);
