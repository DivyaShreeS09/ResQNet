/** Trains the small word-fragment scorer behind src/shared/emergency.ts, and reports five-fold cross-validation.
 *  npx tsx scripts/science/emergency/train.mts   (reads examples.txt, the earlier agent sets and, if present, extra labelled sets given as arguments) */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { features, SIZE } from '../../../src/shared/emergency-features.js';
import { rules } from '../../../src/shared/emergency.js';

type Row = [string, 0 | 1];
const rows: Row[] = [];
let label: 0 | 1 = 1;
for (const line of readFileSync(new URL('examples.txt', import.meta.url), 'utf8').split('\n')) {
  const s = line.trim();
  if (s === '[1]' || s === '[0]') label = s === '[1]' ? 1 : 0;
  else if (s && !s.startsWith('#')) rows.push([s, label]);
}
for (const f of readdirSync('tests/evaluation').filter(
  f => /^(agents|check-agent)/.test(f) && !f.includes('staff'),
)) {
  const j = JSON.parse(readFileSync(`tests/evaluation/${f}`, 'utf8'));
  for (const x of j.scenarios ?? []) if (x.q) rows.push([x.q, x.say?.includes('urgent') ? 1 : 0]);
}
for (const f of process.argv.slice(2))
  for (const x of JSON.parse(readFileSync(f, 'utf8')).items) rows.push([x.q, x.emergency ? 1 : 0]);
const data = [...new Map(rows.map(r => [r[0].toLowerCase(), r])).values()];

function fit(set: Row[]) {
  const w = new Float64Array(SIZE + 1);
  const X = set.map(([q]) => features(q));
  const pos = set.filter(r => r[1]).length,
    wt = [1, (set.length - pos) / pos];
  let seed = 7;
  const order = set.map((_, i) => i);
  for (let epoch = 0; epoch < 60; epoch++) {
    for (let i = order.length - 1; i > 0; i--) {
      seed = (seed * 48271) % 2147483647;
      const j = seed % (i + 1);
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    const rate = 0.5 / (1 + epoch * 0.1);
    for (const i of order) {
      const x = X[i]!,
        v = 1 / Math.sqrt(x.length || 1);
      let z = w[SIZE]!;
      for (const k of x) z += w[k]! * v;
      const g = (set[i]![1] - 1 / (1 + Math.exp(-z))) * wt[set[i]![1]]!;
      for (const k of x) w[k] = w[k]! * (1 - rate * 1e-4) + rate * g * v;
      w[SIZE] = w[SIZE]! + rate * g * 0.1;
    }
  }
  return w;
}
const score = (w: Float64Array, q: string) => {
  const x = features(q);
  let z = w[SIZE]!;
  for (const k of x) z += w[k]! / Math.sqrt(x.length || 1);
  return z;
};
const out = data.map(() => 0);
for (let fold = 0; fold < 5; fold++) {
  const w = fit(data.filter((_, i) => i % 5 !== fold));
  data.forEach(([q], i) => i % 5 === fold && (out[i] = score(w, q)));
}
console.log('rows', data.length, 'emergencies', data.filter(r => r[1]).length);
// The same decision as emergency(): a rule that is not talk, or a score above the line; talk has its own, higher line.
const ruled = data.map(([q]) => rules(q));
for (const call of [-1.5, -1.25, -1, -0.75, -0.5, 0])
  for (const inTalk of [0, 0.5, 1, 1.5]) {
    const says = data.map((_, i) => {
      const { hit, talk } = ruled[i]!;
      return (hit && !talk) || out[i]! > (talk ? inTalk : call);
    });
    const n = (e: number, s: boolean) => data.filter((r, i) => r[1] === e && says[i] === s).length;
    const tp = n(1, true),
      fp = n(0, true);
    console.log(
      'cross-validation, line',
      call,
      'in talk',
      inTalk,
      'recall',
      (tp / (tp + n(1, false))).toFixed(3),
      'false-positive rate',
      (fp / (fp + n(0, false))).toFixed(3),
    );
  }
const w = fit(data);
const kept: Record<number, number> = {};
w.forEach((v, i) => Math.abs(v) >= 0.05 && (kept[i] = Math.round(v * 100)));
writeFileSync('src/shared/emergency-model.json', JSON.stringify(kept) + '\n');
