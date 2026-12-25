// Run on the computer that holds the private data, before anything is published: looks for restricted names and numbers in every file git would send, including old commits.
//   node scripts/release-check.mjs [database]     It prints file names and counts, never the restricted text itself.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
const git = (...a) => execFileSync('git', a, { encoding: 'utf8', maxBuffer: 1 << 30 }),
  DATA = process.env.RESQNET_DATA ?? path.resolve('..', 'ResQNet-data');
const c = new pg.Client({
  connectionString: `postgres://postgres:resqnet_local_only@127.0.0.1:55440/${process.argv[2] ?? 'resqnet_training'}`,
});
await c.connect();
const flat = s =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
const centres = (await c.query(`SELECT name FROM facilities WHERE source_id IS NOT NULL`)).rows
    .map(r => flat(r.name))
    .filter(n => n.length >= 12),
  phones = (await c.query(`SELECT contact_phone p FROM facilities WHERE contact_phone IS NOT NULL`)).rows
    .map(r => r.p.replace(/\D/g, ''))
    .filter(p => p.length >= 8);
await c.end();
const secrets = fs.existsSync(path.join(DATA, 'training-accounts.txt'))
  ? [
      /Password for all: (\S+)/.exec(fs.readFileSync(path.join(DATA, 'training-accounts.txt'), 'utf8'))?.[1],
    ].filter(Boolean)
  : [];
if (centres.length < 100) throw new Error('The private list was not found, so this check proves nothing.');
let bad = 0;
const look = (where, text) => {
  const f = ` ${flat(text)} `,
    digits = text.replace(/[ -]/g, ''),
    n = [
      centres.filter(x => f.includes(` ${x} `)).length,
      phones.filter(x => digits.includes(x)).length,
      secrets.filter(x => text.includes(x)).length,
    ];
  if (n.some(Boolean)) {
    bad++;
    console.log(`${where}: ${n[0]} relief-centre names, ${n[1]} phone numbers, ${n[2]} passwords`);
  }
};
const now = git('ls-files', '--cached', '--others', '--exclude-standard')
    .split('\n')
    .filter(f => f && fs.existsSync(f)),
  TEXT = /\.(ts|tsx|mts|mjs|js|cjs|json|md|txt|sql|ya?ml|py|sh|html|css|svg|csv)$/;
for (const f of now) if (TEXT.test(f)) look(f, fs.readFileSync(f, 'utf8'));
const old = new Map(
  git('rev-list', '--objects', '--all')
    .split('\n')
    .map(l => [l.slice(0, 40), l.slice(41)])
    .filter(([, f]) => TEXT.test(f)),
);
for (const [id, f] of old) look(`history ${id.slice(0, 7)} ${f}`, git('cat-file', '-p', id));
console.log(
  `${now.length} files and ${old.size} stored versions looked at against ${centres.length} names, ${phones.length} phone numbers and ${secrets.length} password: ${bad ? bad + ' to look at' : 'nothing found'}.`,
);
process.exit(bad ? 1 : 0);
