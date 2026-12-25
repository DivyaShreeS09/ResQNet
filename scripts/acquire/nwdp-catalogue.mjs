// Read-only listing of National Water Data Portal (CKAN) packages for a search query. Honours the portal's robots.txt
// Crawl-Delay (10 s) between requests. Lists metadata only; downloads nothing.
//   node scripts/acquire/nwdp-catalogue.mjs "tamil nadu" [maxPages]
const BASE = 'https://nwdp.nwic.gov.in/api/3/action';
const UA = 'ResQNet-research/0.1 (read-only)';
const q = process.argv[2] ?? 'tamil nadu';
const maxPages = Number(process.argv[3] ?? 3);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const rows = [];
let total = null;
for (let page = 0; page < maxPages; page++) {
  const u = new URL(`${BASE}/package_search`);
  u.searchParams.set('q', q);
  u.searchParams.set('rows', '50');
  u.searchParams.set('start', String(page * 50));
  const r = await fetch(u, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(60_000) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  const j = (await r.json()).result;
  total = j.count;
  for (const p of j.results)
    rows.push({
      name: p.name,
      title: p.title,
      org: p.organization?.title,
      license: p.license_title,
      modified: p.metadata_modified?.slice(0, 10),
      frequency: (p.extras ?? []).find(e => e.key === 'Frequency')?.value,
      unit: (p.extras ?? []).find(e => e.key === 'Unit')?.value,
      resources: (p.resources ?? []).map(x => ({
        name: x.name,
        format: x.format,
        size: x.size ? Number(x.size) : null,
        modified: x.last_modified?.slice(0, 10),
      })),
    });
  if (rows.length >= total) break;
  await sleep(10_000);
}
console.log(JSON.stringify({ query: q, total, listed: rows.length, rows }, null, 0));
