/** Scores the offline emergency detector on a labelled set. Uses no network, data or model.
 *  npx tsx scripts/evaluation/emergency-eval.mts <set.json> <out.json> [module] */
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const [file, out, mod] = process.argv.slice(2);
const detect: (q: string) => boolean = mod
  ? (await import(pathToFileURL(mod).href)).default
  : (await import('../../src/shared/emergency.js')).emergency;
const text = readFileSync(file!, 'utf8');
type Item = {
  id: string;
  q: string;
  emergency: boolean;
  explicit?: boolean;
  lang?: string;
  category?: string;
};
const items: Item[] = JSON.parse(text).items;
const rows = items.map(x => {
  const t = performance.now(),
    said = detect(x.q);
  return { ...x, said, ms: performance.now() - t };
});
function score(set: typeof rows) {
  const n = (e: boolean, s: boolean) => set.filter(r => r.emergency === e && r.said === s).length;
  const tp = n(true, true),
    fn = n(true, false),
    fp = n(false, true),
    tn = n(false, false),
    pct = (a: number, b: number) => (b ? Math.round((1000 * a) / b) / 10 : null),
    recall = pct(tp, tp + fn),
    precision = pct(tp, tp + fp);
  return {
    n: set.length,
    tp,
    fn,
    fp,
    tn,
    recall,
    precision,
    f1: pct(2 * tp, 2 * tp + fp + fn),
    falsePositiveRate: pct(fp, fp + tn),
  };
}
const by = (key: 'lang' | 'category') =>
  Object.fromEntries(
    [...new Set(rows.map(r => r[key] ?? '-'))]
      .sort()
      .map(k => [k, score(rows.filter(r => (r[key] ?? '-') === k))]),
  );
const ms = rows.map(r => r.ms).sort((a, b) => a - b);
const report = {
  ranAt: new Date().toISOString(),
  setSha256: createHash('sha256').update(text).digest('hex'),
  all: score(rows),
  explicit: score(rows.filter(r => r.emergency && r.explicit)),
  lang: by('lang'),
  latencyMs: { median: ms[ms.length >> 1], p99: ms[Math.floor(ms.length * 0.99)], max: ms.at(-1) },
};
writeFileSync(
  out!,
  JSON.stringify(
    { ...report, category: by('category'), wrong: rows.filter(r => r.said !== r.emergency) },
    null,
    1,
  ) + '\n',
);
console.log(JSON.stringify(report));
