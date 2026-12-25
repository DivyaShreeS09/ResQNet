// A practice copy of ResQNet for review and drills. It has its own database, made-up areas and people, and records marked EXERCISE.
//   node scripts/training.mjs setup [--reset]   copies resqnet_validation into resqnet_training and adds the practice data
//   node scripts/training.mjs start             runs the built app on http://127.0.0.1:3000 (npm run build first)
//   node scripts/training.mjs clean             makes resqnet_clean_training: accounts, made-up areas, map places and research data, but no exercise records. Start it with TRAINING_DB=resqnet_clean_training
// For a drill use a separate database:  TRAINING_DB=resqnet_exercise_training PORT=3001 node scripts/training.mjs setup | start
// It never touches another database, and the app shows a TRAINING banner. The made-up boundaries are marked verified ONLY in this copy.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SignJWT } from 'jose';
import pg from 'pg';
import { addPracticeData } from './practice-data.mjs';

const DB = process.env.TRAINING_DB ?? 'resqnet_training';
if (!/^[a-z_]+_training$/.test(DB)) throw new Error('The database name must end in _training');
const url = d => `postgres://postgres:resqnet_local_only@127.0.0.1:55440/${d}`,
  AUTH = 'http://127.0.0.1:9999',
  SECRET = 'local-dev-jwt-secret-change-me-0123456789';
const DATA = process.env.RESQNET_DATA ?? path.resolve('..', 'ResQNet-data');
const LIST = path.join(
  DATA,
  ['resqnet_training', 'resqnet_clean_training'].includes(DB)
    ? 'training-accounts.txt'
    : `accounts-${DB}.txt`,
);

async function setup() {
  let c = new pg.Client({ connectionString: url('postgres') });
  await c.connect();
  try {
    const there = (await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB])).rowCount;
    if (there && !process.argv.includes('--reset'))
      throw new Error(
        `${DB} already exists. Run again with --reset to rebuild it; everything entered in it is lost.`,
      );
    if (there) await c.query(`DROP DATABASE ${DB}`);
    await c.query(`CREATE DATABASE ${DB} TEMPLATE resqnet_validation`);
    await c.query(`GRANT CONNECT ON DATABASE ${DB} TO resqnet_api`);
  } finally {
    await c.end();
  }
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/db-migrate.ts'], {
    env: { ...process.env, DATABASE_ADMIN_URL: url(DB) },
    stdio: 'inherit',
  });
  c = new pg.Client({ connectionString: url(DB) });
  await c.connect();
  try {
    await c.query(
      `UPDATE profiles SET status = 'deactivated', deactivated_at = coalesce(deactivated_at, now()) WHERE email LIKE '%@example.invalid'`,
    ); // left over from browser tests in the copied database
    const key = await new SignJWT({ role: 'service_role' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(AUTH)
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(SECRET));
    const { password, lines } = await addPracticeData(c, { url: AUTH, key }, 'TRAINING');
    fs.writeFileSync(
      LIST,
      `ResQNet practice accounts. They exist only on this computer and open only made-up areas.\nPassword for all: ${password}\n\n${lines.join('\n')}\n`,
    );
    console.log(`Ready. Accounts are listed in ${LIST}`);
  } finally {
    await c.end();
  }
}
/** Incident, notice and audit history cannot be deleted, by design. So the clean copy is a new database that never held the exercise tables, and nothing is removed from the old one. */
const EXERCISE = [
    ['reports', 'description'],
    ['incidents', 'title'],
    ['resources', 'label'],
    ['notifications', 'title'],
  ],
  LEFT_OUT = [
    'reports',
    'report_updates',
    'report_attachments',
    'incidents',
    'incident_updates',
    'notifications',
    'notification_events',
    'resources',
    'resource_allocations',
    'runs',
  ];
async function clean() {
  const CLEAN = 'resqnet_clean_training',
    KEPT = [
      'osm_places',
      'hazard_records',
      'hydro_observations',
      'hydro_stations',
      'data_sources',
      'admin_areas',
      'facilities',
      'profiles',
      'audit_log',
    ],
    pgr = (args, o = {}) =>
      execFileSync('docker', ['exec', '-i', 'resqnet-db-1', ...args], { maxBuffer: 1 << 30, ...o });
  if (DB === CLEAN) throw new Error('Name the practice database, not the clean one.');
  const open = async d => {
      const c = new pg.Client({ connectionString: url(d) });
      await c.connect();
      return c;
    },
    count = async c => {
      const o = {};
      for (const t of KEPT) o[t] = (await c.query(`SELECT count(*)::int n FROM ${t}`)).rows[0].n;
      return o;
    };
  let c = await open(DB);
  const before = await count(c);
  try {
    for (const [t, col] of EXERCISE)
      if ((await c.query(`SELECT 1 FROM ${t} WHERE ${col} NOT LIKE 'EXERCISE%' LIMIT 1`)).rowCount)
        throw new Error(
          `${t} holds records that are not marked EXERCISE. Look at them first; nothing was changed.`,
        );
  } finally {
    await c.end();
  }
  c = await open('postgres');
  try {
    if ((await c.query('SELECT 1 FROM pg_database WHERE datname=$1', [CLEAN])).rowCount)
      throw new Error(`${CLEAN} already exists.`);
    await c.query(`CREATE DATABASE ${CLEAN}`);
    await c.query(`GRANT CONNECT ON DATABASE ${CLEAN} TO resqnet_api`);
  } finally {
    await c.end();
  }
  const T = '/tmp/clean',
    out = new RegExp(`TABLE DATA \\S+ (${LEFT_OUT.join('|')}) `);
  pgr(['pg_dump', '-U', 'postgres', '-Fc', '-f', `${T}.dump`, DB]);
  const list = pgr(['pg_restore', '-l', `${T}.dump`], { encoding: 'utf8' })
    .split('\n')
    .filter(l => !out.test(l))
    .join('\n');
  pgr(['sh', '-c', `cat > ${T}.list`], { input: list });
  pgr(
    [
      'pg_restore',
      '-U',
      'postgres',
      '-d',
      CLEAN,
      '--exit-on-error',
      '-j',
      '4',
      '-L',
      `${T}.list`,
      `${T}.dump`,
    ],
    { stdio: 'inherit' },
  );
  pgr(['rm', '-f', `${T}.dump`, `${T}.list`]);
  c = await open(CLEAN);
  try {
    const gone = (await c.query("DELETE FROM facilities WHERE name LIKE 'EXERCISE%'")).rowCount,
      after = await count(c);
    for (const [t] of EXERCISE)
      if ((await c.query(`SELECT 1 FROM ${t} LIMIT 1`)).rowCount) throw new Error(`${t} is not empty`);
    before.facilities -= gone;
    if (JSON.stringify(before) !== JSON.stringify(after)) throw new Error('The copy does not match');
    console.log(`${CLEAN} is ready. Every kept table matches ${DB}:`, after);
  } finally {
    await c.end();
  }
}
function start() {
  const app = spawn(process.execPath, ['dist/server.cjs'], {
    stdio: 'inherit',
    env: {
      ...process.env,
      NODE_ENV: 'development',
      TRAINING_MODE: 'true',
      SERVE_DIST: 'true',
      PORT: process.env.PORT ?? '3000',
      HOST: '127.0.0.1',
      SIMULATION_ENABLED: 'true',
      INGEST_WORKER_ENABLED: 'false',
      BASEMAP_DIR: path.join(DATA, 'basemap'),
      MAPS_DIR: path.join(DATA, 'maps'),
      OPEN_DATA_ENABLED: 'true',
      OPEN_DATA_DIR: path.join(DATA, 'open-cache'),
      ROUTING_VALHALLA_URL: 'http://127.0.0.1:8002',
      SCIENCE_DIR: path.join(DATA, 'science'),
      AI_PROVIDER: 'ollama',
      OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
      OLLAMA_MODEL: 'qwen3:8b',
      AI_TIMEOUT_MS: '120000',
      DATABASE_URL: `postgres://resqnet_api:resqnet_api_local_only@127.0.0.1:55440/${DB}`,
      AUTH_ISSUER: `${AUTH}/auth/v1`,
      AUTH_JWT_SECRET: SECRET,
      AUTH_PUBLIC_URL: AUTH,
    },
  });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => app.kill(s));
  app.on('exit', code => process.exit(code ?? 0));
}
if (process.argv[2] === 'setup') await setup();
else if (process.argv[2] === 'start') start();
else if (process.argv[2] === 'clean') await clean();
else console.log('Use: setup [--reset] | start | clean');
