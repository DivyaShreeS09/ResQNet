// Which mapped roads and public places were within the radar "new water" of each 2015 date. Temporary tables only.
//   node exposure.mjs <science-dir> <basemap-dir> <postgres-url>
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
const [, , sci, base, url] = process.argv;
const rd = p => JSON.parse(fs.readFileSync(p, 'utf8'));
const c = new pg.Client({ connectionString: url });
await c.connect();
const dates = ['2015-11-12', '2015-11-24', '2015-12-06', '2015-12-18'];
const results = [];
await c.query(
  `CREATE TEMP TABLE r (c text, g geometry(Geometry,32644)); CREATE TEMP TABLE p (osm text, kind text, name text, lat float, lon float, g geometry(Point,32644)); CREATE TEMP TABLE w (d text, g geometry(Geometry,32644))`,
);
await c.query(
  `INSERT INTO r SELECT f->'properties'->>'c', ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(f->'geometry'),4326),32644) FROM jsonb_array_elements($1::jsonb->'features') f`,
  [fs.readFileSync(path.join(base, 'osm-roads.geojson'), 'utf8')],
);
await c.query(
  `INSERT INTO p SELECT x->>'osm',x->>'kind',x->>'name',(x->>'lat')::float,(x->>'lon')::float, ST_Transform(ST_SetSRID(ST_MakePoint((x->>'lon')::float,(x->>'lat')::float),4326),32644) FROM jsonb_array_elements($1::jsonb) x`,
  [JSON.stringify(rd(path.join(sci, 'infrastructure.json')).points)],
);
for (const d of dates)
  await c.query(
    `INSERT INTO w SELECT $2, ST_MakeValid(ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(f->'geometry'),4326),32644)) FROM jsonb_array_elements($1::jsonb->'features') f`,
    [fs.readFileSync(path.join(sci, `s1-${d}-newwater.geojson`), 'utf8'), d],
  );
await c.query(
  'CREATE INDEX ON r USING gist(g); CREATE INDEX ON p USING gist(g); CREATE INDEX ON w USING gist(g); ANALYZE r; ANALYZE p; ANALYZE w',
);
const total = (
  await c.query(
    `SELECT c, round((sum(ST_Length(g))/1000)::numeric,1)::float km FROM r GROUP BY 1 ORDER BY 2 DESC`,
  )
).rows;
const kinds = (await c.query('SELECT kind, count(*)::int n FROM p GROUP BY 1 ORDER BY 1')).rows;
for (const d of dates)
  results.push({
    date: d,
    roads: (
      await c.query(
        `SELECT r.c, round((sum(ST_Length(ST_Intersection(r.g, w.g)))/1000)::numeric,1)::float km FROM r JOIN w ON w.d=$1 AND ST_Intersects(r.g,w.g) GROUP BY 1 ORDER BY 2 DESC`,
        [d],
      )
    ).rows,
    places: (
      await c.query(
        `SELECT p.osm, p.kind, p.name, p.lat, p.lon, round(min(ST_Distance(p.g,w.g)))::int "metresFromMappedWater" FROM p JOIN w ON w.d=$1 AND ST_DWithin(p.g,w.g,100) GROUP BY 1,2,3,4,5 ORDER BY 6,2`,
        [d],
      )
    ).rows,
  });
fs.writeFileSync(
  path.join(sci, 'exposure-2015.json'),
  JSON.stringify({
    method:
      'Current OpenStreetMap roads and places compared with 2015 radar new-water outlines (20 m). Places are listed when within 100 m.',
    limits:
      'The map shows roads and buildings of 2026, not 2015. Bridges count as crossing water. Radar misses water between buildings, so a place that is not listed may still have been flooded.',
    roadTotalsKm: total,
    placeTotals: kinds,
    dates: results,
  }),
);
for (const x of results)
  console.log(
    x.date,
    'road km',
    x.roads.reduce((a, y) => a + y.km, 0).toFixed(1),
    'places',
    x.places.length,
    JSON.stringify(x.places.reduce((a, y) => ((a[y.kind] = (a[y.kind] ?? 0) + 1), a), {})),
  );
await c.end();
