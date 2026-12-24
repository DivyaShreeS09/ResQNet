// Asks the real local model the frozen questions and prints what survives grounding. The cases are never edited after the first run.
// Run: SCIENCE_DIR=... npx tsx scripts/science/assistant-eval.mts <out.json>   (CODE_ROOT=<checkout> tests another version of the code on the same questions)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const root = path.resolve(process.env.CODE_ROOT ?? '.'); const load = (f: string) => import(pathToFileURL(path.join(root, 'src/backend', f)).href);
const { createDb } = await load('db/db.ts'), A = await load('services/ai.ts'), E = await load('services/evidence.ts');
interface Case { kind: string; q?: string; records?: string[]; need?: string[]; empty?: boolean; never?: string; extra?: string[] }
const set = JSON.parse(fs.readFileSync('scripts/science/assistant-eval-frozen.json', 'utf8')) as { evidence: Case[]; incidents: Case[] };
const db = createDb('postgres://resqnet_api:resqnet_api_local_only@127.0.0.1:55440/resqnet_validation');
const ai = A.createAiProvider({ provider: 'ollama', ollamaUrl: 'http://127.0.0.1:11434', ollamaModel: 'qwen3:8b', timeoutMs: 120000 });
const base = await db.withContext({ kind: 'service' }, (q: unknown) => E.collectFacts(q, true)); const out: any[] = [];
const judge = (c: Case, status: string, text: string, kept: number) => status === 'ok' && (c.need ?? []).every(p => new RegExp(p, 'i').test(text)) && (!c.empty || !kept) && !(c.never && new RegExp(c.never, 'i').test(text));
const done = (c: Case, group: string, t0: number, r: any, kept: unknown[], text: string, removed: unknown) => {
  const ok = judge(c, r.status, text, kept.length); out.push({ group, kind: c.kind, question: c.q ?? c.records, ok, seconds: (Date.now() - t0) / 1000, status: r.status, kept, text, removed, raw: r.status === 'ok' ? r.data : r.reason });
  console.log(ok ? 'PASS' : 'FAIL', `${((Date.now() - t0) / 1000).toFixed(1)}s`, `${group}/${c.kind}`, '|', text || `(nothing kept; ${r.status}; removed ${JSON.stringify(removed)})`);
};
for (const c of set.evidence) {
  const all = [...base, ...(c.extra ?? []).map((text, k) => ({ id: `F${base.length + k + 1}`, topic: 'past events', text, source: 'test fixture' }))]; const facts = E.selectFacts ? E.selectFacts(c.q, all) : all;
  const t0 = Date.now(); const r = await A.runStructured(ai, 120000, { system: E.EVIDENCE_SYSTEM, user: `Facts:\n${facts.map((f: any) => `${f.id} [${f.topic}] ${f.text} (source: ${f.source})`).join('\n')}\n<untrusted_question>${A.sanitizeUntrusted(c.q!, 400)}</untrusted_question>` }, E.evidenceSchema);
  const g = r.status === 'ok' ? E.groundStatements(r.data, facts) : { kept: [], removed: [] }; done(c, 'evidence', t0, r, g.kept.map((k: any) => ({ text: k.text, cites: k.facts.map((f: any) => f.id) })), g.kept.map((k: any) => k.text).join(' '), g.removed);
}
if (E.briefPrompt) for (const c of set.incidents) {
  const recs = c.records!.map(x => ({ ref: x.split(' | ')[0], text: A.sanitizeUntrusted(x.split(' | ').slice(1).join(' | ')) }));
  const t0 = Date.now(); const r = await A.runStructured(ai, 120000, { system: A.SYSTEM_GUARD, user: E.briefPrompt(recs) }, A.briefSchema);
  const g = r.status === 'ok' ? E.groundBrief(r.data, recs) : { items: [], removed: 0, summary: null }; done(c, 'incidents', t0, r, g.items, [g.summary, ...g.items.map((i: any) => `${i.statement} (${i.evidenceReportIds.join(', ')}; ${i.uncertainty})`)].filter(Boolean).join(' '), g.removed);
}
const pass = out.filter(x => x.ok).length; fs.writeFileSync(process.argv[2], JSON.stringify({ model: 'qwen3:8b', code: root, facts: base.length, passed: pass, total: out.length, cases: out }, null, 1)); console.log(`${pass}/${out.length}`); process.exit(0);
