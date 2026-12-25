// Builds the offline context-map layers from Natural Earth (public domain) shapefiles extracted to <inDir>/x-<name>/. Output goes outside the repository.
// Usage: npm i --no-save shapefile && node scripts/acquire/build-basemap.mjs <inDir> <outDir>   (then set BASEMAP_DIR=<outDir>)
import shp from 'shapefile';
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
const [, , inDir, outDir] = process.argv;
const BBOX = [75.5, 7.5, 81.5, 14.8]; // lon/lat window around Tamil Nadu and the Bay of Bengal / Gulf of Mannar coast
const r = n => Math.round(n * 1e4) / 1e4;
const rc = c => (typeof c[0] === 'number' ? [r(c[0]), r(c[1])] : c.map(rc));
const bboxOf = c => {
  let a = 1e9,
    b = 1e9,
    x = -1e9,
    y = -1e9;
  (function w(q) {
    if (typeof q[0] === 'number') {
      a = Math.min(a, q[0]);
      b = Math.min(b, q[1]);
      x = Math.max(x, q[0]);
      y = Math.max(y, q[1]);
    } else q.forEach(w);
  })(c);
  return [a, b, x, y];
};
const hit = bb => !(bb[2] < BBOX[0] || bb[0] > BBOX[2] || bb[3] < BBOX[1] || bb[1] > BBOX[3]);
fs.mkdirSync(outDir, { recursive: true });
const layers = {
  states: {
    file: 'ne_10m_admin_1_states_provinces',
    keep: p => p.iso_a2 === 'IN' || p.iso_a2 === 'LK',
    props: p => ({ name: p.name }),
  },
  coast: { file: 'ne_10m_coastline', keep: () => true, props: () => ({}) },
  rivers: { file: 'ne_10m_rivers_lake_centerlines', keep: () => true, props: p => ({ name: p.name }) },
  lakes: { file: 'ne_10m_lakes', keep: () => true, props: p => ({ name: p.name }) },
  places: {
    file: 'ne_10m_populated_places_simple',
    keep: p => p.adm0name === 'India' || p.adm0name === 'Sri Lanka',
    props: p => ({ name: p.name }),
  },
};
const manifest = {
  generatedFrom: 'Natural Earth 10m (naciscdn.org), public domain',
  note: 'Context map only. Not a government source. Boundaries are generalised and are NOT verified administrative boundaries.',
  bbox: BBOX,
  layers: {},
};
for (const [k, L] of Object.entries(layers)) {
  const feats = [];
  const src = await shp.open(path.join(inDir, `x-${L.file}`, `${L.file}.shp`), undefined, {
    encoding: 'utf-8',
  });
  for (let x = await src.read(); !x.done; x = await src.read()) {
    const f = x.value;
    if (!f.geometry || !L.keep(f.properties) || !hit(bboxOf(f.geometry.coordinates))) continue;
    feats.push({
      type: 'Feature',
      properties: L.props(f.properties),
      geometry: { type: f.geometry.type, coordinates: rc(f.geometry.coordinates) },
    });
  }
  const body = JSON.stringify({ type: 'FeatureCollection', features: feats }, (_k, v) =>
    typeof v === 'string' ? v.replace(/\0+$/, '').trim() : v,
  ); // DBF pads names with NUL bytes
  fs.writeFileSync(path.join(outDir, `${k}.geojson`), body);
  manifest.layers[k] = {
    features: feats.length,
    bytes: Buffer.byteLength(body),
    sha256: crypto.createHash('sha256').update(body).digest('hex'),
  };
}
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(JSON.stringify(manifest.layers));
