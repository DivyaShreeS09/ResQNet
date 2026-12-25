// Gives the checking agent findings with known faults and marks what it reports.
//   npx tsx scripts/evaluation/check-agent-eval.mts [out.json]
import fs from 'node:fs';
import { judge } from '../../src/backend/services/analysis';
import type { AgentRun, Finding } from '../../src/shared/agents';
type Given = Partial<{
  rain: number;
  rank: number;
  up: boolean;
  reports: number;
  map: number;
  list: number;
  alert: string;
  age: number;
  stale: boolean;
  noSource: boolean;
  single: boolean;
  toolFails: boolean;
  say: string;
}>;
const { cases } = JSON.parse(fs.readFileSync('tests/evaluation/check-agent.json', 'utf8')) as {
  cases: { id: string; name: string; given: Given; conflicts: string[]; failed: string[] }[];
};
const CONFLICT: Record<string, RegExp> = {
    reports: /reports speak of water/,
    dry: /drier than usual/,
    river: /River flow/,
    hospital: /none is on the checked list/,
    alert: /International system|international system/,
  },
  CHECK: Record<string, RegExp> = {
    source: /names its source/,
    old: /three hours/,
    kinds: /two kinds/,
    tools: /tool answered/,
    claim: /claims safety/,
  };
const now = new Date('2026-12-25T06:00:00Z'),
  name = (x: Record<string, RegExp>, k: string) => Object.keys(x).find(n => x[n].test(k)) ?? k;
const results = cases.map(c => {
  const g = c.given,
    f = (id: string, k: string, nature: Finding['nature'], source = 'S'): Finding => ({
      id,
      agent: 'weather',
      k,
      v: [],
      source,
      nature,
      at: null,
      weight: 1,
    });
  const findings = [
    f('F1', 'The model expects some rain.', 'model'),
    f('F2', g.say ?? 'Mapped places nearby.', g.single ? 'model' : 'map', g.noSource ? '' : 'S'),
  ];
  const run: AgentRun = {
    agent: 'weather',
    state: 'done',
    ms: 1,
    tools: [{ name: 'x', ok: !g.toolFails, ms: 1, note: null }],
    findings,
    gaps: ['No live river or rain gauge is connected.'],
  };
  const v = judge(
    [run],
    {
      weatherAt: new Date(now.getTime() - (g.age ?? 0.2) * 3_600_000).toISOString(),
      stale: g.stale,
      ...(g.rain === undefined ? {} : { rain24: { mm: g.rain, id: 'F1' } }),
      ...(g.rank === undefined ? {} : { rank: { p: g.rank, id: 'F1' } }),
      ...(g.up === undefined ? {} : { flow: { up: g.up, id: 'F1' } }),
      ...(g.reports === undefined ? {} : { reportsFlood: { n: g.reports, id: 'F2' } }),
      ...(g.map === undefined ? {} : { mapHosp: { n: g.map, id: 'F2' } }),
      ...(g.list === undefined ? {} : { listHosp: { n: g.list, id: 'F2' } }),
      ...(g.alert ? { gdacs: { id: 'F1', name: g.alert } } : {}),
    },
    now,
  );
  const got = {
      conflicts: v.conflicts.map(x => name(CONFLICT, x.k)).sort(),
      failed: v.checks
        .filter(x => !x.ok)
        .map(x => name(CHECK, x.k))
        .sort(),
    },
    ok =
      `${got.conflicts}|${got.failed}` === `${[...c.conflicts].sort()}|${[...c.failed].sort()}` &&
      v.limits.length === 1;
  if (!ok) console.log(c.id, c.name, 'gave', JSON.stringify(got));
  return { ...c, got, ok };
});
console.log(`checking agent: ${results.filter(r => r.ok).length} of ${results.length}`);
if (process.argv[2]) fs.writeFileSync(process.argv[2], JSON.stringify(results, null, 1));
