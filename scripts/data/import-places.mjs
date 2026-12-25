// Loads named places and streets from an OpenStreetMap extract into osm_places, for search, "what is near me" and addresses.
//   Extract (official bulk download, ODbL): https://download.geofabrik.de/asia/india/southern-zone.html, clipped and exported with osmium; see docs/TECHNICAL.md
//   DATABASE_ADMIN_URL=... node --import tsx scripts/data/import-places.mjs <places.geojsonl> [--care]
//   --care only refreshes what the map says about each hospital; places are left as they are.
import fs from 'node:fs';
import readline from 'node:readline';
import pg from 'pg';
import { careOf } from '../../src/shared/places.ts';

const file = process.argv[2],
  url = process.env.DATABASE_ADMIN_URL;
if (!file || !url) throw new Error('Give the exported file, and DATABASE_ADMIN_URL');
const A = {
  hospital: 'hospital',
  clinic: 'clinic',
  doctors: 'clinic',
  dentist: 'clinic',
  pharmacy: 'pharmacy',
  police: 'police',
  fire_station: 'fire_station',
  fuel: 'fuel',
  school: 'school',
  college: 'college',
  university: 'college',
  bank: 'bank',
  atm: 'bank',
  place_of_worship: 'worship',
  restaurant: 'food',
  cafe: 'food',
  fast_food: 'food',
  food_court: 'food',
  community_centre: 'community',
  townhall: 'community',
  social_facility: 'community',
  marketplace: 'shop',
  bus_station: 'bus',
  ferry_terminal: 'transport',
  library: 'community',
  theatre: 'community',
  cinema: 'community',
  toilets: null,
  drinking_water: 'water_point',
};
const UNNAMED = {
  hospital: 'Hospital',
  pharmacy: 'Pharmacy',
  police: 'Police',
  fire_station: 'Fire station',
  fuel: 'Petrol station',
};
const PLACE = {
  city: 100,
  town: 90,
  suburb: 75,
  village: 60,
  quarter: 65,
  neighbourhood: 60,
  hamlet: 45,
  locality: 40,
  city_district: 70,
  municipality: 85,
  isolated_dwelling: 10,
};
export function classify(p) {
  // [group, value, weight]
  if (p.place && PLACE[p.place]) return ['locality', p.place, PLACE[p.place]];
  if (p.healthcare === 'hospital' && p.amenity !== 'hospital') return ['hospital', 'hospital', 50];
  if (p.amenity in A)
    return (
      A[p.amenity] && [
        A[p.amenity],
        p.amenity,
        { hospital: 50, college: 35, bus_station: 40, police: 30, fire_station: 40 }[p.amenity] ?? 20,
      ]
    );
  if (p.shop)
    return p.shop === 'chemist'
      ? ['pharmacy', 'chemist', 20]
      : p.shop === 'vacant'
        ? null
        : ['shop', p.shop, ['mall', 'department_store', 'supermarket'].includes(p.shop) ? 30 : 10];
  if (p.healthcare) return ['clinic', p.healthcare, 20];
  if (p.railway === 'station' || p.railway === 'halt' || p.public_transport === 'station')
    return [p.amenity === 'bus_station' || p.bus === 'yes' ? 'bus' : 'rail', p.station ?? 'station', 55];
  if (p.highway === 'bus_stop') return ['bus', 'bus_stop', 10];
  if (p.aeroway === 'aerodrome') return ['transport', 'airport', 70];
  if (p.man_made === 'bridge' || (p.bridge && p.bridge !== 'no' && (p['bridge:name'] || !p.highway)))
    return ['bridge', 'bridge', 30];
  if (
    p.highway &&
    !['bus_stop', 'platform', 'crossing', 'traffic_signals', 'street_lamp', 'services', 'rest_area'].includes(
      p.highway,
    )
  )
    return [
      'street',
      p.highway,
      { motorway: 45, trunk: 42, primary: 40, secondary: 35, tertiary: 30 }[p.highway] ?? 15,
    ];
  if (p.natural === 'water' || p.waterway) return ['water', p.water ?? p.waterway ?? 'water', 35];
  if (p.leisure) return ['park', p.leisure, 20];
  if (p.power) return ['power', p.power, 15];
  if (
    ['water_works', 'water_tower', 'pumping_station', 'wastewater_plant', 'reservoir_covered'].includes(
      p.man_made,
    )
  )
    return ['waterworks', p.man_made, 15];
  if (p.telecom || p.man_made === 'communications_tower') return ['telecom', p.telecom ?? 'tower', 15];
  if (p.tourism)
    return [
      ['hotel', 'guest_house', 'hostel', 'motel'].includes(p.tourism) ? 'lodging' : 'sight',
      p.tourism,
      20,
    ];
  if (p.historic) return ['sight', p.historic, 20];
  if (p.office) return ['office', p.office, 12];
  if (p.amenity) return ['other', p.amenity, 8];
  return null;
}
const mid = g => {
  let c = g.coordinates;
  if (g.type === 'Point') return c;
  while (Array.isArray(c[0][0])) c = c.reduce((a, b) => (b.flat(3).length > a.flat(3).length ? b : a));
  if (g.type === 'LineString') return c[Math.floor(c.length / 2)];
  let x = 0,
    y = 0;
  const n = c.length - 1 || 1;
  for (let i = 0; i < n; i++) {
    x += c[i][0];
    y += c[i][1];
  }
  return [x / n, y / n];
};
const cut = (s, n) => (s ? String(s).replace(/\s+/g, ' ').trim().slice(0, n) || null : null),
  ID = { n: 'node', w: 'way', r: 'relation' };

const placeId = f =>
    f.id[0] === 'a'
      ? +f.id.slice(1) % 2
        ? `relation/${(f.id.slice(1) - 1) / 2}`
        : `way/${f.id.slice(1) / 2}`
      : `${ID[f.id[0]]}/${f.id.slice(1)}`,
  cared = new Map();
const setCare = () =>
  db.query(
    `UPDATE osm_places p SET care = u.c FROM unnest($1::text[], $2::text[]) u(i, c) WHERE p.id = u.i AND p.kind = 'hospital' AND p.care IS DISTINCT FROM u.c`,
    [[...cared.keys()], [...cared.values()]],
  );
const db = new pg.Client({ connectionString: url });
await db.connect();
if (process.argv.includes('--care')) {
  for await (const l of readline.createInterface({ input: fs.createReadStream(file) }))
    if (/"(?:amenity|healthcare)":"hospital"/.test(l)) {
      const f = JSON.parse(l);
      if (classify(f.properties)?.[0] === 'hospital')
        cared.set(
          placeId(f),
          careOf(
            cut(f.properties.name ?? f.properties['name:en'] ?? f.properties['name:ta'], 200),
            f.properties,
          ),
        );
    }
  console.log((await setCare()).rowCount, 'hospitals changed');
  console.table(
    (await db.query("SELECT care, count(*)::int FROM osm_places WHERE kind='hospital' GROUP BY 1")).rows,
  );
  await db.end();
  process.exit(0);
}
await db.query('BEGIN');
await db.query('TRUNCATE osm_places');
await db.query(
  'CREATE TEMP TABLE seg (name text, name_ta text, name_en text, detail text, weight smallint, g geometry(Geometry, 4326)) ON COMMIT DROP',
);
let rows = [],
  segs = [],
  seen = new Set(),
  n = 0;
const flush = async () => {
  const col = k => rows.map(r => r[k]);
  if (rows.length)
    await db.query(
      `INSERT INTO osm_places (id, kind, detail, name, name_ta, name_en, search, address, phone, hours, weight, location) SELECT i, k, d, n, t, e, lower(concat_ws(' ', n, e, t, CASE WHEN k = 'address' THEN a END)), a, p, h, w, ST_SetSRID(ST_MakePoint(x, y), 4326) FROM unnest($1::text[],$2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[],$9::text[],$10::smallint[],$11::float8[],$12::float8[]) u(i,k,d,n,t,e,a,p,h,w,x,y)`,
      Array.from({ length: 12 }, (_, i) => col(i)),
    );
  n += rows.length;
  rows = [];
};
const flushSeg = async () => {
  if (segs.length)
    await db.query(
      `INSERT INTO seg SELECT n, t, e, d, w, ST_SetSRID(ST_GeomFromGeoJSON(g), 4326) FROM unnest($1::text[],$2::text[],$3::text[],$4::text[],$5::smallint[],$6::text[]) u(n,t,e,d,w,g)`,
      Array.from({ length: 6 }, (_, i) => segs.map(s => s[i])),
    );
  segs = [];
};
for await (const l of readline.createInterface({ input: fs.createReadStream(file) })) {
  if (!/"(?:name|name:en|name:ta|addr:housenumber|amenity)":/.test(l)) continue;
  const f = JSON.parse(l),
    p = f.properties,
    c = classify(p);
  let name = cut(p.name ?? p['name:en'] ?? p['name:ta'], 200);
  const id = placeId(f);
  if (seen.has(id)) continue;
  if (c?.[0] === 'street') {
    if (name && f.geometry.type === 'LineString') {
      segs.push([
        name,
        cut(p['name:ta'], 200),
        cut(p['name:en'], 200),
        c[1],
        c[2],
        JSON.stringify(f.geometry),
      ]);
      if (segs.length >= 3000) await flushSeg();
    }
    continue;
  }
  const street = cut(
      [p['addr:street'] ?? p['addr:place'], p['addr:suburb'], p['addr:city'], p['addr:postcode']]
        .filter(Boolean)
        .join(', '),
      300,
    ),
    no = cut(p['addr:housenumber'] ?? p['addr:housename'], 60),
    address = [no, street].filter(Boolean).join(', ') || null;
  const [x, y] = mid(f.geometry);
  let row = null;
  if (c && (name ??= UNNAMED[c[0]] ?? null))
    row = [
      id,
      c[0],
      p.name || p['name:en'] || p['name:ta'] ? c[1] : 'unnamed',
      name,
      cut(p['name:ta'], 200),
      cut(p['name:en'], 200),
      address,
      cut(p.phone ?? p['contact:phone'], 60),
      cut(p.opening_hours, 120),
      c[2],
      x,
      y,
    ];
  else if (no && p['addr:street'])
    row = [
      id,
      'address',
      'address',
      `${no}, ${cut(p['addr:street'], 120)}`,
      null,
      null,
      street,
      null,
      null,
      0,
      x,
      y,
    ];
  if (row) {
    if (row[1] === 'hospital') cared.set(id, careOf(name, p));
    seen.add(id);
    rows.push(row);
    if (rows.length >= 4000) await flush();
  }
}
await flush();
await flushSeg();
await setCare();
// Ways with one name that lie within about 300 m of each other are one street.
await db.query(`INSERT INTO osm_places (id, kind, detail, name, name_ta, name_en, search, weight, location, line)
  SELECT 'street/' || md5(lower(name) || k || ST_AsText(ST_Centroid(ST_Collect(g)))), 'street', (array_agg(detail ORDER BY weight DESC))[1], min(name), min(name_ta), min(name_en), lower(concat_ws(' ', min(name), min(name_en), min(name_ta))), max(weight), ST_ClosestPoint(ST_Collect(g), ST_Centroid(ST_Collect(g))), ST_Multi(ST_Simplify(ST_LineMerge(ST_Collect(g)), 0.00002))
  FROM (SELECT *, ST_ClusterDBSCAN(g, 0.003, 1) OVER (PARTITION BY lower(name)) AS k FROM seg) s GROUP BY lower(name), k ON CONFLICT DO NOTHING`);
await db.query('COMMIT');
await db.query('ANALYZE osm_places');
console.table(
  (
    await db.query(
      'SELECT kind, count(*)::int AS places, count(name_ta)::int AS with_tamil_name FROM osm_places GROUP BY 1 ORDER BY 2 DESC',
    )
  ).rows,
);
await db.end();
