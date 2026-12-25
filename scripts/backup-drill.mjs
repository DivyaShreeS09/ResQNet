// Local backup & restore drill for the Docker Compose database. LOCAL ONLY (talks to the `db` compose service).
//   npm run db:backup-drill                 # dumps $DRILL_DB (default: resqnet), restores into a scratch DB, compares row counts
// A backup is only proven by a successful restore, so the drill always restores and compares before it reports success.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const db = process.env.DRILL_DB ?? 'resqnet';
if (!/^[a-z0-9_]+$/.test(db)) {
  console.error('DRILL_DB must be lowercase letters, digits and underscores');
  process.exit(2);
}
const scratch = `${db}_restore_check`;
const dir = path.resolve('backups');
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `${db}-${new Date().toISOString().replace(/[:.]/g, '-')}.dump`);
const compose = (args, opts = {}) =>
  spawnSync('docker', ['compose', 'exec', '-T', 'db', ...args], { encoding: 'utf8', ...opts });
const psql = (database, sql) => {
  const r = compose(['psql', '-U', 'postgres', '-d', database, '-At', '-v', 'ON_ERROR_STOP=1', '-c', sql]);
  if (r.status !== 0) throw new Error(`psql failed on ${database}: ${r.stderr.trim()}`);
  return r.stdout.trim();
};
const counts = database => {
  const tables = psql(
    database,
    "SELECT table_schema||'.'||table_name FROM information_schema.tables WHERE table_type='BASE TABLE' AND table_schema IN ('public','simulation') ORDER BY 1",
  )
    .split('\n')
    .filter(Boolean);
  return Object.fromEntries(tables.map(t => [t, Number(psql(database, `SELECT count(*) FROM ${t}`))]));
};

const before = counts(db);
await new Promise((resolve, reject) => {
  // 1. dump (custom format, compressed) straight to a file; credentials never appear in the file name or output
  const p = spawn('docker', ['compose', 'exec', '-T', 'db', 'pg_dump', '-U', 'postgres', '-Fc', '-d', db], {
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  p.stdout.pipe(fs.createWriteStream(file)).on('finish', resolve);
  p.on('error', reject);
  p.on('exit', c => c !== 0 && reject(new Error(`pg_dump exited ${c}`)));
});
const size = fs.statSync(file).size;
if (size < 1000) throw new Error('dump suspiciously small');

psql('postgres', `DROP DATABASE IF EXISTS ${scratch}`);
psql('postgres', `CREATE DATABASE ${scratch}`); // 2. restore into a scratch DB
await new Promise((resolve, reject) => {
  const p = spawn(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'db',
      'pg_restore',
      '-U',
      'postgres',
      '-d',
      scratch,
      '--no-owner',
      '--exit-on-error',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  fs.createReadStream(file).pipe(p.stdin);
  p.on('exit', c => (c === 0 ? resolve() : reject(new Error(`pg_restore exited ${c}`))));
});
const after = counts(scratch); // 3. compare
const diffs = Object.keys({ ...before, ...after }).filter(t => before[t] !== after[t]);
psql('postgres', `DROP DATABASE ${scratch}`);
console.log(
  JSON.stringify({
    database: db,
    dumpFile: path.relative(process.cwd(), file),
    bytes: size,
    tables: Object.keys(before).length,
    rows: Object.values(before).reduce((a, b) => a + b, 0),
    mismatches: diffs,
  }),
);
if (diffs.length) {
  console.error('RESTORE MISMATCH in: ' + diffs.join(', '));
  process.exit(1);
}
console.log(
  'Backup restored into a scratch database and every table row count matched. (Passing this drill proves the dump restores; it does not test point-in-time recovery or off-host storage.)',
);
