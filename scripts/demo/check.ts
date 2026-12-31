/**
 * Proves that a demonstration database holds nothing that may not be republished: every table must be on the list below, and every stored text is read.
 *   DATABASE_ADMIN_URL=... npx tsx scripts/demo/check.ts [--out <folder outside this repository>]
 * --out (a database in the local container resqnet-demo-db, or DEMO_CONTAINER) also writes a dump, its SHA-256 and a list of contents.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { OPEN_SOURCES } from '../../src/backend/open/cache';

/** Written by the migrations: rules and names of roles, no records. */
const RULES = [
  'public.roles',
  'public.permissions',
  'public.role_permissions',
  'public.schema_migrations',
  'public.spatial_ref_sys',
  'app.audit_head',
];
/** Made up by practice-data.mjs (marked EXERCISE or "made up"), and past events with their public sources (seed.ts). */
const MADE_UP: Record<string, string> = {
  'public.incidents': 'title',
  'public.reports': 'description',
  'public.facilities': 'name',
  'public.resources': 'label',
  'public.recovery_items': 'title',
  'public.admin_areas': 'name',
};
const PRACTICE = [
    'public.incident_updates',
    'public.recovery_updates',
    'public.profiles',
    'public.audit_log',
  ],
  CITED = ['public.hazard_events', 'public.hazard_event_references'],
  PEOPLE = ['public.user_role_assignments'];
/** Openly licensed records copied by demo-open-data.mjs. Each query counts the rows that must not be there. */
const OPEN: Record<string, string> = {
  'public.osm_places': `SELECT count(*)::int n FROM osm_places WHERE phone IS NOT NULL OR concat_ws(' ', name, name_en, address, hours) ~ '([6-9][0-9]{4}[ -]?[0-9]{5}|@)'`,
  'public.hazard_records': `SELECT count(*)::int n FROM hazard_records h JOIN data_sources s ON s.id = h.source_id WHERE s.organisation !~ '^(NASA|NOAA|United States Geological Survey)'`,
  'public.data_sources':
    'SELECT count(*)::int n FROM data_sources WHERE contact_channel IS NOT NULL OR enabled',
  // ResQNet's own forecasts (Open-Meteo CC BY 4.0, NOAA) for NOAA weather stations, with NOAA readings beside them.
  'public.forecast_records': `SELECT count(*)::int n FROM forecast_records WHERE station !~ '^IN[0-9]{9}$' OR method NOT IN ('open-meteo-best','resqnet-three-1','resqnet-gfs-1','resqnet-gfs-2')`,
  // Copies of answers from Open-Meteo, NOAA and NASA FIRMS. Their text is read below.
  'public.kept_answers': `SELECT count(*)::int n FROM kept_answers WHERE key !~ '^(${Object.keys(OPEN_SOURCES).join('|')})-[0-9a-f]{32}$'`,
};
const BAD: [string, RegExp][] = [
  ['an e-mail address', /[\w.+-]+@(?!training\.invalid)[\w-]+\.[a-z]{2,}/i],
  ['a telephone number', /(?<![\d.-])(?:\+91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?![\d.])/],
  ['a key or token', /eyJ[\w-]{10,}\.|sk-[\w-]{20,}|AIza[\w-]{30,}|service_role_key|-----BEGIN/],
  ['a password', /password\s*[:=]/i],
];

/** What a stored record (as JSON) holds that may not be published. Whole values that are a SHA-256 or an identifier are left out: their digits can look like a telephone number. */
export const personal = (json: string) => {
  const j = json.replace(/"(\\\\x[0-9a-f]{64}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12})"/g, '""');
  return BAD.filter(([, re]) => re.test(j)).map(([what]) => what);
};

export async function checkDemo(c: pg.Client | pg.PoolClient, accounts = false): Promise<string> {
  const wrong: string[] = [],
    held: string[] = [];
  let texts = 0;
  const tables = (
    await c.query(
      `SELECT table_schema s, table_name t FROM information_schema.tables WHERE table_type='BASE TABLE' AND table_schema NOT IN ('pg_catalog','information_schema','auth','storage','realtime','vault','extensions','net','supabase_migrations','graphql','pgsodium','topology','tiger','tiger_data') ORDER BY 1,2`,
    )
  ).rows;
  for (const { s, t } of tables) {
    const name = s === 'demo_seed' ? `public.${t}` : `${s}.${t}`, // demo_seed keeps a copy of the made-up records (demo-reset.sql)
      at = `"${s}"."${t}"`,
      n = (await c.query(`SELECT count(*)::int n FROM ${at}`)).rows[0].n;
    if (!n) continue;
    held.push(`${name} ${n}`);
    if (RULES.includes(name)) continue;
    if (name in OPEN) {
      const x = (await c.query(OPEN[name])).rows[0].n;
      if (x)
        wrong.push(`${name}: ${x} rows with contact details or from a source that is not openly licensed`);
      if (name === 'public.kept_answers')
        for (const r of (await c.query(`SELECT convert_from(body, 'UTF8') AS b FROM ${at}`)).rows)
          for (const what of personal(r.b)) wrong.push(`${name} holds ${what}`);
      continue;
    }
    if (![...Object.keys(MADE_UP), ...PRACTICE, ...CITED, ...(accounts ? PEOPLE : [])].includes(name)) {
      wrong.push(`${name} holds ${n} rows and is not on the list`);
      continue;
    }
    const label = MADE_UP[name];
    if (label) {
      const x = (
        await c.query(
          `SELECT count(*)::int n FROM ${at} WHERE ${label} NOT LIKE 'EXERCISE%' AND ${label} NOT LIKE '%(made up)'`,
        )
      ).rows[0].n;
      if (x) wrong.push(`${name}: ${x} rows are not marked as made up`);
    }
    for (const r of (await c.query(`SELECT to_jsonb(x) - 'location' - 'geom' - 'id' AS j FROM ${at} x`))
      .rows) {
      texts++;
      for (const what of personal(JSON.stringify(r.j))) wrong.push(`${name} holds ${what}`);
    }
  }
  const p = (
    await c.query(
      `SELECT count(*)::int n, count(email)::int mail, count(phone)::int phone, count(*) FILTER (WHERE status <> 'deactivated')::int open FROM profiles`,
    )
  ).rows[0];
  if (!accounts && (p.n > 1 || p.mail || p.open)) wrong.push('profiles holds accounts');
  if (p.phone) wrong.push('profiles holds telephone numbers');
  if (
    !accounts &&
    (await c.query(`SELECT to_regclass('auth.users') t`)).rows[0].t &&
    (await c.query('SELECT 1 FROM auth.users LIMIT 1')).rowCount
  )
    wrong.push('the sign-in service holds accounts');
  if (wrong.length)
    throw new Error(`Not fit for a public demonstration:\n  ${[...new Set(wrong)].join('\n  ')}`);
  return `Checked ${tables.length} tables and ${texts} stored records: only made-up and publicly cited records, ${accounts ? 'practice accounts' : 'no accounts'}, no e-mail addresses, telephone numbers or keys.\n  ${held.join('\n  ')}`;
}

if (process.argv[1] && /demo[\\/]check\.ts$/.test(process.argv[1])) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) throw new Error('DATABASE_ADMIN_URL is required');
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  let said = '';
  try {
    said = await checkDemo(c, process.argv.includes('--accounts'));
    console.log(said);
  } finally {
    await c.end();
  }
  const i = process.argv.indexOf('--out');
  if (i > 0) {
    const dir = path.resolve(process.argv[i + 1]);
    if (!path.relative(process.cwd(), dir).startsWith('..'))
      throw new Error('--out must be outside the repository');
    const db = new URL(url).pathname.slice(1);
    if (!/^[a-z_]+$/.test(db)) throw new Error('Unexpected database name');
    fs.mkdirSync(dir, { recursive: true });
    const dump = execFileSync(
        'docker',
        [
          'exec',
          process.env.DEMO_CONTAINER ?? 'resqnet-demo-db',
          'pg_dump',
          '-U',
          'postgres',
          '--no-owner',
          '-Fc',
          db,
        ],
        { maxBuffer: 1 << 28 },
      ),
      sum = createHash('sha256').update(dump).digest('hex');
    fs.writeFileSync(path.join(dir, 'resqnet-public-demo.dump'), dump);
    fs.writeFileSync(
      path.join(dir, 'CONTENTS.txt'),
      `ResQNet public demonstration database\nSHA-256 ${sum}\n\n${said}\n`,
    );
    console.log(`Written to ${dir}. SHA-256 ${sum}`);
  }
}
