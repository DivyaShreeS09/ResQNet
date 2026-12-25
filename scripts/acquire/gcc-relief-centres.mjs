// Acquisition + validation of the Greater Chennai Corporation "Details of Relief Centres in GCC - 2025" PDF.
//   npm i --no-save pdfjs-dist@4        (research-time tool only; deliberately NOT an application dependency)
//   node scripts/acquire/gcc-relief-centres.mjs <pdf> <out-dir>
// Output (<out-dir>/gcc_relief_centres.csv, report.json) is DERIVED from a source whose published copyright policy requires
// permission to reproduce -> keep it OUT of version control. Officials' names and personal phone numbers are NOT extracted.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
const [pdf, out] = process.argv.slice(2);
if (!pdf || !out) {
  console.error('usage: gcc-relief-centres.mjs <pdf> <out-dir>');
  process.exit(2);
}
mkdirSync(out, { recursive: true });
const buf = readFileSync(pdf);
const sha = createHash('sha256').update(buf).digest('hex');
const doc = await getDocument({ data: new Uint8Array(buf), useSystemFonts: true }).promise;
// Column x-bands measured from the header row of the 2025 file (S.No 39, Zone 64, Ward 92, Name 110, Capacity 334, Officials 364+).
const X = { sno: [30, 55], zone: [55, 85], ward: [85, 105], name: [105, 322], cap: [322, 360] };
const inBand = (x, [a, b]) => x >= a && x < b;
const recs = [],
  problems = [];
for (let pn = 1; pn <= doc.numPages; pn++) {
  const items = (await (await doc.getPage(pn)).getTextContent()).items
    .filter(i => i.str.trim())
    .map(i => ({ s: i.str.trim(), x: i.transform[4], y: i.transform[5] }));
  const hdr = items.find(i => /S\.No/.test(i.s));
  const top = hdr ? hdr.y - 5 : 1e9;
  const body = items.filter(i => i.y < top);
  const anchors = body.filter(i => inBand(i.x, X.sno) && /^\d+$/.test(i.s)).sort((a, b) => b.y - a.y);
  const rows = anchors.map(a => ({
    sno: +a.s,
    y: a.y,
    zone: null,
    ward: null,
    cap: null,
    lines: [],
    ambiguous: false,
  }));
  for (const it of body) {
    if (inBand(it.x, X.sno) && /^\d+$/.test(it.s)) continue;
    const r = rows.reduce((best, r) => (Math.abs(r.y - it.y) < Math.abs(best.y - it.y) ? r : best), rows[0]);
    if (!r) continue;
    if (inBand(it.x, X.zone) && /^\d+$/.test(it.s) && Math.abs(r.y - it.y) < 3) r.zone = +it.s;
    else if (inBand(it.x, X.ward) && /^\d+$/.test(it.s) && Math.abs(r.y - it.y) < 3) r.ward = +it.s;
    else if (inBand(it.x, X.cap) && /^\d+$/.test(it.s) && Math.abs(r.y - it.y) < 3) r.cap = +it.s;
    else if (inBand(it.x, X.name) || inBand(it.x, X.cap)) {
      if (inBand(it.x, X.cap) && /^\d+$/.test(it.s)) {
        if (Math.abs(r.y - it.y) >= 3) r.ambiguous = true;
        continue;
      }
      if (inBand(it.x, X.cap)) continue;
      // Ambiguity: the second-nearest row is almost as close as the nearest one, so the cell assignment is a judgement call.
      const d = rows.map(q => Math.abs(q.y - it.y)).sort((a, b) => a - b);
      if (d.length > 1 && d[1] < d[0] * 1.6 + 1) r.ambiguous = true;
      r.lines.push(it);
    }
  }
  for (const r of rows) {
    r.lines.sort((a, b) => b.y - a.y || a.x - b.x);
    recs.push({
      ambiguous: r.ambiguous,
      sno: r.sno,
      page: pn,
      zone: r.zone,
      ward: r.ward,
      capacity: r.cap,
      text: r.lines
        .map(l => l.s)
        .join(' ')
        .replace(/\s+/g, ' ')
        .replace(/\s+,/g, ',')
        .trim(),
    });
  }
}
const seq = recs.map(r => r.sno),
  gaps = [];
for (let i = 1; i < seq.length; i++) if (seq[i] !== seq[i - 1] + 1) gaps.push([seq[i - 1], seq[i]]);
const seen = new Map(),
  dupContent = [];
for (const r of recs) {
  const k = `${r.zone}|${r.ward}|${r.text.toLowerCase()}`;
  if (seen.has(k)) dupContent.push([seen.get(k), r.sno]);
  else seen.set(k, r.sno);
}
const esc = s => `"${String(s ?? '').replace(/"/g, '""')}"`;
writeFileSync(
  join(out, 'gcc_relief_centres.csv'),
  [
    'source_serial,zone,ward,name_and_address,registered_capacity,extraction_flag',
    ...recs.map(r =>
      [
        r.sno,
        r.zone ?? '',
        r.ward ?? '',
        esc(r.text),
        r.capacity ?? '',
        r.ambiguous ? 'layout_ambiguous' : '',
      ].join(','),
    ),
  ].join('\n'),
);
const list = f => recs.filter(f).map(r => r.sno);
const report = {
  source_file_sha256: sha,
  pages: doc.numPages,
  parsed_records: recs.length,
  first_serial: seq[0],
  last_serial: seq.at(-1),
  serial_gaps: gaps,
  duplicate_serials: seq.filter((s, i) => seq.indexOf(s) !== i),
  possible_duplicate_content_pairs: dupContent,
  zones_present: [...new Set(recs.map(r => r.zone))].sort((a, b) => a - b),
  distinct_wards: new Set(recs.map(r => r.ward)).size,
  missing_zone: list(r => r.zone == null),
  missing_ward: list(r => r.ward == null),
  zone_out_of_1_15: list(r => r.zone < 1 || r.zone > 15),
  ward_out_of_1_200: list(r => r.ward < 1 || r.ward > 200),
  missing_capacity: list(r => r.capacity == null),
  layout_ambiguous_rows: list(r => r.ambiguous),
  text_without_6xxxxx_pincode: list(r => !/\b6\d{2}\s?\d{3}\b/.test(r.text)),
  empty_text: list(r => !r.text),
  registered_capacity_sum_NOT_live_availability: recs.reduce((a, r) => a + (r.capacity ?? 0), 0),
};
writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
console.log(JSON.stringify(report));
