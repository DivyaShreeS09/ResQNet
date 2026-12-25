// A practice copy of ResQNet for review and drills. It has its own database, made-up areas and people, and records marked EXERCISE.
//   node scripts/training.mjs setup [--reset]   copies resqnet_validation into resqnet_training and adds the practice data
//   node scripts/training.mjs start             runs the built app on http://127.0.0.1:3000 (npm run build first)
// It never touches another database, and the app shows a TRAINING banner. The made-up boundaries are marked verified ONLY in this copy.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SignJWT } from 'jose';
import pg from 'pg';
import { addPracticeData } from './practice-data.mjs';

const DB = process.env.TRAINING_DB ?? 'resqnet_training'; if (!/^[a-z_]+_training$/.test(DB)) throw new Error('The database name must end in _training');
const url = d => `postgres://postgres:resqnet_local_only@127.0.0.1:55440/${d}`, AUTH = 'http://127.0.0.1:9999', SECRET = 'local-dev-jwt-secret-change-me-0123456789';
const DATA = process.env.RESQNET_DATA ?? path.resolve('..', 'ResQNet-data'); const LIST = path.join(DATA, 'training-accounts.txt');

async function setup() {
  let c = new pg.Client({ connectionString: url('postgres') }); await c.connect();
  try {
    const there = (await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [DB])).rowCount; if (there && !process.argv.includes('--reset')) throw new Error(`${DB} already exists. Run again with --reset to rebuild it; everything entered in it is lost.`);
    if (there) await c.query(`DROP DATABASE ${DB}`); await c.query(`CREATE DATABASE ${DB} TEMPLATE resqnet_validation`); await c.query(`GRANT CONNECT ON DATABASE ${DB} TO resqnet_api`);
  } finally { await c.end(); }
  execFileSync(process.execPath, ['--import', 'tsx', 'scripts/db-migrate.ts'], { env: { ...process.env, DATABASE_ADMIN_URL: url(DB) }, stdio: 'inherit' });
  c = new pg.Client({ connectionString: url(DB) }); await c.connect();
  try {
    await c.query(`UPDATE profiles SET status = 'deactivated', deactivated_at = coalesce(deactivated_at, now()) WHERE email LIKE '%@example.invalid'`);   // left over from browser tests in the copied database
    const key = await new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'HS256' }).setIssuer(AUTH).setExpirationTime('5m').sign(new TextEncoder().encode(SECRET));
    const { password, lines } = await addPracticeData(c, { url: AUTH, key }, 'TRAINING');
    fs.writeFileSync(LIST, `ResQNet practice accounts. They exist only on this computer and open only made-up areas.\nPassword for all: ${password}\n\n${lines.join('\n')}\n`); console.log(`Ready. Accounts are listed in ${LIST}`);
  } finally { await c.end(); }
}
function start() {
  const app = spawn(process.execPath, ['dist/server.cjs'], { stdio: 'inherit', env: { ...process.env, NODE_ENV: 'development', TRAINING_MODE: 'true', SERVE_DIST: 'true', PORT: process.env.PORT ?? '3000', HOST: '127.0.0.1', SIMULATION_ENABLED: 'true', INGEST_WORKER_ENABLED: 'false', BASEMAP_DIR: path.join(DATA, 'basemap'), MAPS_DIR: path.join(DATA, 'maps'), OPEN_DATA_ENABLED: 'true', OPEN_DATA_DIR: path.join(DATA, 'open-cache'), ROUTING_VALHALLA_URL: 'http://127.0.0.1:8002', SCIENCE_DIR: path.join(DATA, 'science'),
    AI_PROVIDER: 'ollama', OLLAMA_BASE_URL: 'http://127.0.0.1:11434', OLLAMA_MODEL: 'qwen3:8b', AI_TIMEOUT_MS: '120000', DATABASE_URL: `postgres://resqnet_api:resqnet_api_local_only@127.0.0.1:55440/${DB}`, AUTH_ISSUER: `${AUTH}/auth/v1`, AUTH_JWT_SECRET: SECRET, AUTH_PUBLIC_URL: AUTH } });
  for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => app.kill(s)); app.on('exit', code => process.exit(code ?? 0));
}
if (process.argv[2] === 'setup') await setup(); else if (process.argv[2] === 'start') start(); else console.log('Use: setup [--reset] | start');
