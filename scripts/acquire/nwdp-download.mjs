// Downloads ONE named resource of a National Water Data Portal (CKAN) package into a directory you give, and prints its
// size, SHA-256, Last-Modified and exact URL. Strict TLS, 10 s crawl delay before each request (robots.txt), size cap, no retries
// on 4xx, nothing is imported or approved.
//   node scripts/acquire/nwdp-download.mjs <package-name> "<resource-name-substring>" <existing-empty-out-dir> [max-megabytes]
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
const BASE = 'https://nwdp.nwic.gov.in';
const UA = 'ResQNet-research/0.1 (read-only)';
const [pkg, needle, outDir, maxMb = '300'] = process.argv.slice(2);
if (!pkg || !needle || !outDir) {
  console.error('usage: nwdp-download.mjs <package-name> "<resource-name-substring>" <out-dir> [max-mb]');
  process.exit(2);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
await sleep(10_000);
const meta = await fetch(`${BASE}/api/3/action/package_show?id=${encodeURIComponent(pkg)}`, {
  headers: { 'user-agent': UA },
  signal: AbortSignal.timeout(60_000),
});
if (!meta.ok) throw new Error(`package_show HTTP ${meta.status}`);
const p = (await meta.json()).result;
const res = (p.resources ?? []).filter(r => (r.name ?? '').toLowerCase().includes(needle.toLowerCase()));
if (res.length !== 1)
  throw new Error(
    `expected exactly one resource matching "${needle}", found ${res.length}: ${(p.resources ?? []).map(r => r.name).join(' | ')}`,
  );
const r = res[0];
const url = new URL(r.url);
if (url.hostname !== 'nwdp.nwic.gov.in' || url.protocol !== 'https:')
  throw new Error(`refusing download URL ${r.url}`);
await sleep(10_000);
const d = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(600_000) });
if (!d.ok) throw new Error(`download HTTP ${d.status}`);
const file = path.join(outDir, path.basename(decodeURIComponent(url.pathname)));
const h = createHash('sha256');
let n = 0;
const out = fs.createWriteStream(file);
for await (const c of d.body) {
  n += c.length;
  if (n > Number(maxMb) * 1e6) throw new Error('size cap exceeded');
  h.update(c);
  out.write(c);
}
await new Promise(res2 => out.end(res2));
console.log(
  JSON.stringify({
    package: p.name,
    title: p.title,
    licence: p.license_title,
    resource: r.name,
    resourceId: r.id,
    declaredSize: r.size,
    url: r.url,
    file,
    bytes: n,
    sha256: h.digest('hex'),
    lastModified: d.headers.get('last-modified'),
    contentType: d.headers.get('content-type'),
  }),
);
