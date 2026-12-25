/**
 * Isolated load test: starts its own copy of the API in this process on a random port, against the LOCAL validation database, read-only requests.
 * Rate limits are raised only inside this process; the shipped limits are unchanged and are checked by the last step.
 *   BASEMAP_DIR=... npx tsx scripts/evaluation/load-test.mts <out.json>
 */
import fs from 'node:fs';
import { execFile, execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';
import { createApp } from '../../src/backend/app.js';
import { loadConfig } from '../../src/backend/config.js';
import { createDb } from '../../src/backend/db.js';
const DB = 'postgres://resqnet_api:resqnet_api_local_only@127.0.0.1:55440/resqnet_validation';
const SECONDS = 6;
const config = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: DB,
  AUTH_ISSUER: 'http://127.0.0.1:9999/auth/v1',
  AUTH_JWT_SECRET: 'local-dev-jwt-secret-change-me-0123456789',
  AUTH_PUBLIC_URL: 'http://127.0.0.1:9999',
  RATE_LIMIT_STORE: 'memory',
} as never);
const db = createDb(DB);
const svc = (s: string) => db.withContext({ kind: 'service' }, q => q.query(s)).then(r => r.rows);
const psql = (s: string) =>
  execFileSync(
    'docker',
    ['exec', 'resqnet-db-1', 'psql', '-U', 'postgres', 'resqnet_validation', '-Atc', s],
    { encoding: 'utf8' },
  ).trim();
// The account is a verifier stand-in inside this process; a temporary grant is made in the validation database and revoked at the end.
const uid = '00000000-0000-4000-8000-00000000f00d';
psql(
  `INSERT INTO profiles (id,email) VALUES ('${uid}','load-test@example.invalid') ON CONFLICT DO NOTHING; INSERT INTO user_role_assignments (user_id,role_key,area_id,status,created_by,verified_by,verified_at,verification_note) SELECT '${uid}','system_admin',NULL,'active',p.id,p.id,now(),'local load test, revoked after the run' FROM profiles p WHERE p.id<>'${uid}' LIMIT 1`,
);
const { SignJWT } = await import('jose');
const jwt = await new SignJWT({ role: 'authenticated', email: 'load-test@example.invalid' })
  .setProtectedHeader({ alg: 'HS256' })
  .setSubject(uid)
  .setIssuer('http://127.0.0.1:9999/auth/v1')
  .setAudience('authenticated')
  .setIssuedAt()
  .setExpirationTime('30m')
  .sign(new TextEncoder().encode('local-dev-jwt-secret-change-me-0123456789'));
const big = { windowMs: 60_000, max: 10_000_000 };
const start = (limits?: object) =>
  new Promise<{ url: string; stop: () => void }>(ok => {
    const { app } = createApp(config, {
      db,
      ingestDb: db,
      ai: null,
      routing: null,
      ...(limits ? { limits } : {}),
    });
    const s = app.listen(0, '127.0.0.1', () =>
      ok({
        url: `http://127.0.0.1:${(s.address() as AddressInfo).port}/api`,
        stop: () => {
          s.closeAllConnections();
          s.close();
        },
      }),
    );
  });
const h = { Authorization: `Bearer ${jwt}` };
const out: any = {
  machineNote: 'client, API and database all on one laptop',
  secondsPerStep: SECONDS,
  steps: [],
};
try {
  const a = await start({ global: big, admin: big, reports: big });
  const river = (
    await svc(`SELECT id FROM hydro_stations WHERE quantity='river_water_level_m' ORDER BY id`)
  ).map(r => r.id);
  const rain = (
    await svc(`SELECT id FROM hydro_stations WHERE quantity='rainfall_mm' ORDER BY id LIMIT 40`)
  ).map(r => r.id);
  const all = [...river, ...rain];
  const steps: [string, number, (i: number) => string][] = [
    ['time series, daily', 20, i => `/validation/hydrology/series?bucket=day&station=${all[i % all.length]}`],
    [
      'level change over 1, 6, 24 h',
      5,
      i => `/validation/hydrology/changes?station=${river[i % river.length]}`,
    ],
    [
      'rain gauges on a day (spatial)',
      10,
      i => `/validation/hydrology/day-map?date=20${21 + (i % 5)}-1${i % 2}-0${1 + (i % 9)}`,
    ],
    ['quality dashboard', 10, () => '/validation/hydrology/quality'],
    ['workspace overview', 5, () => '/validation/hydrology/overview'],
    [
      'heat detections, 5,000 points',
      5,
      i =>
        `/intel/records?kind=fire_detection&limit=5000&from=20${19 + (i % 7)}-01-01&to=20${19 + (i % 7)}-12-31`,
    ],
    ['event register', 10, () => '/intel/events'],
    ['Chennai road layer (offline map)', 20, () => '/basemap/osm-roads'],
    ['public map data', 50, () => '/alerts/active'],
  ];
  for (const [name, users, path] of steps) {
    const ms: number[] = [];
    let bad = 0,
      n = 0;
    const end = Date.now() + SECONDS * 1000;
    const load = new Promise<string>(ok =>
      setTimeout(
        () =>
          execFile(
            'docker',
            ['stats', '--no-stream', '--format', '{{.CPUPerc}} CPU, {{.MemUsage}}', 'resqnet-db-1'],
            (_e, o) => ok(o?.trim() || 'not measured'),
          ),
        1500,
      ),
    ); // sampled while the requests run
    await Promise.all(
      Array.from({ length: users }, async () => {
        while (Date.now() < end) {
          const t = performance.now();
          const r = await fetch(a.url + path(n++), { headers: h }).catch(() => null);
          if (r) await r.arrayBuffer();
          if (!r?.ok) bad++;
          ms.push(performance.now() - t);
        }
      }),
    );
    ms.sort((x, y) => x - y);
    const q = (p: number) => Math.round(ms[Math.min(ms.length - 1, Math.floor(p * ms.length))]);
    const s = {
      name,
      users,
      requests: ms.length,
      perSecond: Math.round(ms.length / SECONDS),
      failed: bad,
      medianMs: q(0.5),
      p95Ms: q(0.95),
      maxMs: Math.round(ms.at(-1)!),
      database: await load,
    };
    out.steps.push(s);
    console.log(JSON.stringify(s));
  }
  out.apiMemoryMb = Math.round(process.memoryUsage().rss / 1e6);
  a.stop();
  const b = await start();
  let blocked = 0;
  for (let i = 0; i < 70; i++)
    if ((await fetch(b.url + '/validation/hydrology/flags', { headers: h })).status === 429) blocked++;
  b.stop();
  out.shippedLimit = { requests: 70, blocked };
  console.log('shipped limits, 70 requests:', blocked, 'blocked');
} finally {
  psql(
    `UPDATE user_role_assignments SET status='revoked', revoked_at=now() WHERE user_id='${uid}' AND status<>'revoked'`,
  );
  fs.writeFileSync(process.argv[2], JSON.stringify(out, null, 1));
}
process.exit(0);
