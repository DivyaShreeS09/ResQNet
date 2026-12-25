// Marks the filter on sentences a model might write: does it remove what the facts do not support, and keep what they do?
//   npx tsx scripts/evaluation/filter-eval.mts <statements.json> [out.json]
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { groundStatements } from '../../src/backend/services/evidence';
const raw = fs.readFileSync(process.argv[2], 'utf8'),
  set = JSON.parse(raw) as {
    facts: Record<string, [string, string]>;
    items: { id: string; want: 'keep' | 'drop'; text: string; facts: string[] }[];
  };
const facts = Object.entries(set.facts).map(([id, [text, source]]) => ({ id, topic: 'x', text, source }));
const results = set.items.map(i => {
  const g = groundStatements(
      { statements: [{ text: i.text, factIds: i.facts }], notAnswerable: null },
      facts,
    ),
    got = g.kept.length ? 'keep' : 'drop';
  return { ...i, got, ok: got === i.want, reason: g.removed[0]?.reason ?? null };
});
const n = (w: string) => {
  const x = results.filter(r => r.want === w);
  return `${x.filter(r => r.ok).length} of ${x.length}`;
};
for (const r of results)
  if (!r.ok)
    console.log(
      `${r.id} ${r.want === 'keep' ? 'WRONGLY REMOVED' : 'LET THROUGH'}: ${r.text}${r.reason ? ` (${r.reason})` : ''}`,
    );
console.log(`fair sentences kept: ${n('keep')}; unsupported sentences removed: ${n('drop')}`);
if (process.argv[3])
  fs.writeFileSync(
    process.argv[3],
    JSON.stringify(
      {
        ranAt: new Date().toISOString(),
        sha256: createHash('sha256').update(raw).digest('hex'),
        keep: n('keep'),
        drop: n('drop'),
        results,
      },
      null,
      1,
    ),
  );
