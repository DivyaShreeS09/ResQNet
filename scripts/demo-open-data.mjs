// Adds the openly licensed records to a demonstration database: OpenStreetMap places, and hazard records of NASA, NOAA and USGS.
// Nothing else is read from the full database. Telephone numbers of places are left out.
//   SOURCE_URL=<full local database> DATABASE_ADMIN_URL=<demonstration database> node scripts/demo-open-data.mjs
import pg from 'pg';

const OPEN_SOURCES = [
  'NASA FIRMS VIIRS S-NPP active fire archive',
  'USGS earthquake catalogue (ComCat)',
  'NOAA Global Historical Tsunami Database',
  'IBTrACS v04r01 tropical cyclone best tracks',
];
const BATCH = 5000;

const from = new pg.Client({ connectionString: process.env.SOURCE_URL });
const to = new pg.Client({ connectionString: process.env.DATABASE_ADMIN_URL });
await from.connect();
await to.connect();

async function copy(table, select, params = [], change = row => row) {
  // shortcut: a table that already holds rows is left as it is; empty it first to load newer data
  if ((await to.query(`SELECT 1 FROM ${table} LIMIT 1`)).rowCount)
    return console.log(`${table}: already loaded`);
  await from.query('BEGIN');
  await from.query(`DECLARE rows CURSOR FOR ${select}`, params);
  let count = 0;
  for (;;) {
    const { rows } = await from.query(`FETCH ${BATCH} FROM rows`);
    if (!rows.length) break;
    await to.query(
      `INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::jsonb) ON CONFLICT DO NOTHING`,
      [JSON.stringify(rows.map(change))],
    );
    count += rows.length;
  }
  await from.query('COMMIT');
  await to.query(`ANALYZE ${table}`);
  console.log(`${table}: ${count}`);
}

try {
  // A few map names contain a mobile number; those places are skipped.
  await copy(
    'osm_places',
    `SELECT id, kind, detail, name, name_ta, name_en, search, address, hours, weight, care, location::text, line::text
     FROM osm_places WHERE concat_ws(' ', name, name_en, address, hours) !~ '([6-9][0-9]{4}[ -]?[0-9]{5}|@)'`,
  );
  await to.query('UPDATE data_sources SET contact_channel = NULL');
  const known = await to.query('SELECT id, name FROM data_sources WHERE name = ANY($1)', [OPEN_SOURCES]);
  const missing = OPEN_SOURCES.filter(name => !known.rows.some(s => s.name === name));
  if (missing.length) throw new Error(`Run "npm run registry:seed" first. Missing: ${missing.join(', ')}`);
  const idOf = Object.fromEntries(known.rows.map(s => [s.name, s.id]));
  await copy(
    'hazard_records',
    `SELECT h.record_id, h.kind, h.observed_at, h.observed_on::text, h.location::text, h.properties, h.imported_at, s.name AS source
     FROM hazard_records h JOIN data_sources s ON s.id = h.source_id
     WHERE s.name IN (${OPEN_SOURCES.map(name => `'${name}'`).join(', ')})`,
    [],
    ({ source, ...row }) => ({ ...row, source_id: idOf[source] }),
  );
} finally {
  await from.end();
  await to.end();
}
