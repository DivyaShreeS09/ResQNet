// Starts the built app for ONE browser-test project on its own port with its own throw-away database, copied from resqnet_validation.
// So no test can touch the development or validation data, and the shipped rate limits are never shared between browsers.
// Usage: node scripts/e2e-server.mjs <name> <port>
import { spawn, execFileSync } from 'node:child_process';
import pg from 'pg';

const [name, port] = process.argv.slice(2);
const db = `resqnet_e2e_${name}`;
if (!/^resqnet_e2e_[a-z_]{1,30}$/.test(db))
  throw new Error('Refusing a database name that is not resqnet_e2e_*');
const url = d => `postgres://postgres:resqnet_local_only@127.0.0.1:55440/${d}`;
const c = new pg.Client({ connectionString: url('postgres') });
await c.connect();
await c.query('SELECT pg_advisory_lock(551234)'); // copies are made one at a time
try {
  await c.query(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
  await c.query(`CREATE DATABASE ${db} TEMPLATE ${process.env.E2E_TEMPLATE ?? 'resqnet_validation'}`);
  await c.query(`GRANT CONNECT ON DATABASE ${db} TO resqnet_api`);
} finally {
  await c.end();
}
execFileSync(process.execPath, ['--import', 'tsx', 'scripts/db-migrate.ts'], {
  env: { ...process.env, DATABASE_ADMIN_URL: url(db) },
  stdio: 'inherit',
});
const app = spawn(process.execPath, ['dist/server.cjs'], {
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'development',
    SERVE_DIST: 'true',
    PORT: port,
    SIMULATION_ENABLED: 'true',
    RATE_LIMIT_STORE: 'memory',
    INGEST_WORKER_ENABLED: 'false',
    AI_PROVIDER: 'ollama',
    OLLAMA_BASE_URL: 'http://127.0.0.1:11434',
    OLLAMA_MODEL: 'qwen3:8b',
    AI_TIMEOUT_MS: '120000',
    DATABASE_URL: `postgres://resqnet_api:resqnet_api_local_only@127.0.0.1:55440/${db}`,
    AUTH_ISSUER: 'http://127.0.0.1:9999/auth/v1',
    AUTH_JWT_SECRET: 'local-dev-jwt-secret-change-me-0123456789',
    AUTH_PUBLIC_URL: 'http://127.0.0.1:9999',
  },
});
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => app.kill(s));
app.on('exit', code => process.exit(code ?? 0));
