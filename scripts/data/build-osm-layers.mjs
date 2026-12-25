// Turns saved Overpass answers (OpenStreetMap, ODbL) for the Chennai window into offline layers.  node build-osm-layers.mjs <osm-dir> <basemap-dir> <science-dir>
import fs from 'node:fs';
import path from 'node:path';
const [, , src, out, sci] = process.argv;
const el = f => JSON.parse(fs.readFileSync(path.join(src, f), 'utf8')).elements;
const xy = g => g.map(p => [Math.round(p.lon * 1e5) / 1e5, Math.round(p.lat * 1e5) / 1e5]);
const closed = g => g.length > 3 && g[0].lat === g.at(-1).lat && g[0].lon === g.at(-1).lon;
const put = (n, features) => {
  const b = JSON.stringify({
    type: 'FeatureCollection',
    attribution: '© OpenStreetMap contributors, ODbL',
    features,
  });
  fs.writeFileSync(path.join(out, `${n}.geojson`), b);
  console.log(n, features.length, b.length);
};
const F = (geometry, properties) => ({ type: 'Feature', properties, geometry });
const name = t => t['name:en'] ?? t.name ?? null;
put(
  'osm-roads',
  el('roads.json')
    .filter(e => e.geometry)
    .map(e =>
      F(
        { type: 'LineString', coordinates: xy(e.geometry) },
        { c: e.tags.highway.replace('_link', ''), n: name(e.tags) },
      ),
    ),
);
put(
  'osm-waterways',
  el('waterways.json')
    .filter(e => e.geometry)
    .map(e =>
      F({ type: 'LineString', coordinates: xy(e.geometry) }, { c: e.tags.waterway, n: name(e.tags) }),
    ),
);
// Lakes mapped as relations are drawn as outlines from their member ways; only closed rings are filled.
put(
  'osm-waterbodies',
  el('waterbodies.json').flatMap(e =>
    e.type === 'way'
      ? closed(e.geometry)
        ? [F({ type: 'Polygon', coordinates: [xy(e.geometry)] }, { n: name(e.tags) })]
        : []
      : e.members
          .filter(m => m.geometry && m.role === 'outer')
          .map(m =>
            F(
              closed(m.geometry)
                ? { type: 'Polygon', coordinates: [xy(m.geometry)] }
                : { type: 'LineString', coordinates: xy(m.geometry) },
              { n: name(e.tags) },
            ),
          ),
  ),
);
const pts = el('infra.json')
  .map(e => {
    const g =
      e.type === 'node'
        ? e
        : e.bounds && {
            lat: (e.bounds.minlat + e.bounds.maxlat) / 2,
            lon: (e.bounds.minlon + e.bounds.maxlon) / 2,
          };
    return (
      g && {
        osm: `${e.type}/${e.id}`,
        kind: e.tags.amenity ?? `power_${e.tags.power}`,
        name: name(e.tags),
        lat: g.lat,
        lon: g.lon,
      }
    );
  })
  .filter(Boolean);
fs.writeFileSync(
  path.join(sci, 'infrastructure.json'),
  JSON.stringify({
    source: 'OpenStreetMap contributors (ODbL), downloaded 2026-12-24',
    note: 'Volunteer-mapped places. Being listed says nothing about whether a place is open, working or complete.',
    points: pts,
  }),
);
console.log('infrastructure', pts.length);
