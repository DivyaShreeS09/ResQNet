import { z } from 'zod';
import type { Queryable } from '../db.js';
import { runStructured, sanitizeUntrusted, SYSTEM_GUARD, type AiProvider } from './ai.js';
import { groundStatements } from './evidence.js';
import { matchEvents } from './match.js';
import { nearArea } from '../../shared/places.js';
import type { PastEvent } from '../../shared/simulation.js';
import type { Check, CommandPlan, Evidence, PlanAction, Ranked } from '../../shared/agents.js';

const LIFE = ['trapped_persons', 'medical_emergency', 'building_collapse', 'gas_leak', 'fire'];
/** Agent 1, part one: read the caller's own records. Row-level security decides what is visible. */
export async function collectEvidence(q: Queryable, now: Date): Promise<Evidence[]> {
  const age = (t: string) => Math.max(0, Math.round((now.getTime() - new Date(t).getTime()) / 3_600_000)),
    place = (x: any) =>
      sanitizeUntrusted(x.location_text ?? (x.lat == null ? 'place not known' : 'coordinates given'), 120);
  const inc = (
    await q.query(
      `SELECT id, number::int, title, hazard_type, priority, assigned_to, location_text, area_id, created_at, ST_Y(location) AS lat, ST_X(location) AS lng, (SELECT count(*)::int FROM reports r WHERE r.incident_id = i.id) AS reports FROM incidents i WHERE status <> 'closed' ORDER BY array_position(ARRAY['critical','high','medium','low'], priority), created_at LIMIT 20`,
    )
  ).rows;
  const rep = (
    await q.query(
      `SELECT id, hazard_type, reported_severity, description, location_text, area_id, created_at, ST_Y(location) AS lat, ST_X(location) AS lng FROM reports WHERE status = 'submitted' AND incident_id IS NULL AND duplicate_of IS NULL ORDER BY array_position(ARRAY['critical','high','medium','low'], reported_severity), created_at LIMIT 15`,
    )
  ).rows;
  const alerts = (
    await q.query(
      'SELECT id, event, headline, area_desc FROM public_active_alerts ORDER BY sent_at DESC LIMIT 5',
    )
  ).rows;
  const centres = (
      await q.query(
        `SELECT id, name, capacity_available FROM facilities WHERE kind = 'shelter' ORDER BY capacity_available DESC NULLS LAST LIMIT 10`,
      )
    ).rows,
    stock = (
      await q.query(
        `SELECT id, kind, label, unit, area_id, CASE WHEN coalesce(status, 'available') = 'available' THEN quantity - app.allocated(id) ELSE 0 END AS free FROM resources ORDER BY label LIMIT 25`,
      )
    ).rows;
  return [
    ...inc.map((x: any): Evidence => ({
      ref: `INC-${x.number}`,
      id: x.id,
      kind: 'incident',
      title: x.title,
      text: `incident | ${x.hazard_type} | priority ${x.priority} | ${sanitizeUntrusted(x.title, 160)} | place: ${place(x)} | ${x.reports} citizen reports linked | open ${age(x.created_at)} hours | ${x.assigned_to ? 'assigned' : 'nobody assigned'}`,
      hazard: x.hazard_type,
      priority: x.priority,
      assigned: Boolean(x.assigned_to),
      reports: x.reports,
      hours: age(x.created_at),
      lat: x.lat,
      lng: x.lng,
      areaId: x.area_id,
    })),
    ...rep.map((x: any, i: number): Evidence => ({
      ref: `REP-${i + 1}`,
      id: x.id,
      kind: 'report',
      title: sanitizeUntrusted(x.description, 120),
      text: `unread citizen report | ${x.hazard_type} | reported severity ${x.reported_severity} | ${sanitizeUntrusted(x.description, 300)} | place: ${place(x)} | waiting ${age(x.created_at)} hours`,
      hazard: x.hazard_type,
      priority: x.reported_severity,
      hours: age(x.created_at),
      lat: x.lat,
      lng: x.lng,
      areaId: x.area_id,
    })),
    ...alerts.map((x: any, i: number): Evidence => ({
      ref: `ALT-${i + 1}`,
      id: x.id,
      kind: 'alert',
      title: sanitizeUntrusted(x.headline ?? x.event ?? 'alert', 160),
      text: `official alert | ${sanitizeUntrusted(x.event ?? '', 80)} | ${sanitizeUntrusted(x.headline ?? '', 200)} | area: ${sanitizeUntrusted(x.area_desc ?? '', 120)}`,
    })),
    ...centres.map((x: any, i: number): Evidence => ({
      ref: `CTR-${i + 1}`,
      id: x.id,
      kind: 'centre',
      title: x.name,
      text: `relief centre | ${sanitizeUntrusted(x.name, 120)} | ${x.capacity_available == null ? 'free places not reported' : `${x.capacity_available} places free`}`,
      free: x.capacity_available,
    })),
    ...stock.map((x: any, i: number): Evidence => ({
      ref: `STK-${i + 1}`,
      id: x.id,
      kind: 'stock',
      title: x.label,
      text: `stock | ${sanitizeUntrusted(x.label, 120)} | ${x.free} ${sanitizeUntrusted(x.unit, 30)} free`,
      stockKind: x.kind,
      free: Number(x.free),
      unit: x.unit,
      areaId: x.area_id,
    })),
  ];
}
/** Agent 1, part two: rank what needs attention. Fixed points, all shown; no learned score. An unchecked citizen report can never outrank the same thing confirmed by staff. */
export function rank(ev: Evidence[]): Ranked[] {
  const P: Record<string, number> = { critical: 40, high: 25, medium: 10, low: 0 };
  return ev
    .filter(e => e.kind === 'incident' || e.kind === 'report')
    .map(e => {
      const f: Ranked['factors'] = [],
        own = e.kind === 'incident';
      f.push(
        own
          ? { k: 'priority', v: [e.priority!], pts: P[e.priority!] ?? 0 }
          : { k: 'reported', v: [e.priority!], pts: (P[e.priority!] ?? 0) / 2 },
      );
      if (LIFE.includes(e.hazard!)) f.push({ k: 'life', v: [e.hazard!], pts: 20 });
      if (own && !e.assigned) f.push({ k: 'unassigned', v: [], pts: 15 });
      if (own && e.reports) f.push({ k: 'reports', v: [e.reports], pts: Math.min(15, e.reports * 5) });
      if ((e.hours ?? 0) >= 2) f.push({ k: 'waiting', v: [e.hours!], pts: 10 });
      return { ref: e.ref, points: f.reduce((a, x) => a + x.pts, 0), factors: f };
    })
    .sort((a, b) => b.points - a.points);
}
/** Which recorded hazards a report type is compared with. Types not listed have no past event on record. */
const LIKE: Record<string, string[]> = {
  flood: ['urban_flood', 'river_flood', 'heavy_rain'],
  waterlogging: ['urban_flood', 'heavy_rain'],
  trapped_persons: ['urban_flood', 'river_flood', 'heavy_rain'],
  storm_damage: ['cyclone', 'heavy_rain'],
};
/** Agent 2, first step: the two past events near the target and most like it, by the same open arithmetic as the scenario matcher. */
function recall(target: Evidence, past: PastEvent[], now: Date): { ev: Evidence; score: number }[] {
  const hazards = LIKE[target.hazard ?? ''];
  if (!hazards) return [];
  const { lat, lng } = target,
    local = lat == null || lng == null ? past : past.filter(e => nearArea(e.areas, lat, lng));
  return matchEvents({ hazards, month: now.getMonth() + 1, windKmh: null, area: '' }, local)
    .slice(0, 2)
    .map((m, i) => ({
      score: m.score,
      ev: {
        ref: `EVT-${i + 1}`,
        id: null,
        kind: 'history' as const,
        title: m.name,
        text: `past event, not happening now | ${m.name} | ${m.startsOn} to ${m.endsOn} | ${m.facts.map(f => f.statement).join(' ')} | source: ${m.source ?? 'not given'}`,
      },
    }));
}
const planSchema = z.object({
  target: z.string().max(20),
  rationale: z.string().min(1).max(600),
  uncertainty: z.string().min(1).max(400),
  actions: z
    .array(
      z.object({
        text: z.string().min(1).max(240),
        refs: z.array(z.string().max(20)).min(1).max(6),
        stockRef: z.string().max(20).nullish(),
        quantity: z.number().nullish(),
      }),
    )
    .max(6),
});
type Draft = { target: string; rationale: string | null; uncertainty: string | null; actions: PlanAction[] };
const NEEDS: Record<string, string[]> = {
  flood: ['boat', 'pump'],
  waterlogging: ['pump'],
  trapped_persons: ['boat'],
  medical_emergency: ['ambulance', 'boat'],
  fire: ['fire'],
  road_blocked: ['truck'],
};
/** Agent 2, second step, without a model: the same plan every time from the same records. */
function byRules(ev: Evidence[], target: Evidence): Draft {
  const a: PlanAction[] = [],
    add = (
      k: NonNullable<PlanAction['rule']>['k'],
      v: (string | number)[],
      refs: string[],
      stock?: Evidence,
      quantity?: number,
    ) => a.push({ text: '', rule: { k, v }, refs, stockRef: stock?.ref ?? null, quantity: quantity ?? null });
  if (target.kind === 'report') add('check', [target.ref], [target.ref]);
  else if (!target.assigned) add('assign', [target.ref], [target.ref]);
  for (const k of NEEDS[target.hazard ?? ''] ?? []) {
    const s = ev.find(
      e =>
        e.kind === 'stock' &&
        e.stockKind?.toLowerCase().includes(k) &&
        (e.free ?? 0) > 0 &&
        (!target.areaId || !e.areaId || e.areaId === target.areaId),
    );
    if (s) {
      const n = Math.min(2, s.free!);
      add('stock', [n, s.title, target.ref], [target.ref, s.ref], s, n);
    }
  }
  const c = ev.find(e => e.kind === 'centre' && (e.free ?? 0) > 0);
  if (c) add('centre', [c.title], [c.ref]);
  const h = ev.find(e => e.kind === 'history');
  if (h) add('history', [h.title], [target.ref, h.ref]);
  return { target: target.ref, rationale: null, uncertainty: null, actions: a };
}
const PLAN_SYSTEM = `${SYSTEM_GUARD} You are the planning agent. Another program ranked the records and a third will check your plan and delete anything unsupported. Propose up to 4 actions that staff could consider for the target. Each action must cite the refs it relies on. Use stock only with its stockRef and a quantity no larger than its free amount. Records marked past event are background from earlier years: never describe them as current, and never cite one alone.
Do not write that anything has been done.
Return JSON: {"target": ref, "rationale": string, "uncertainty": string, "actions": [{"text": string, "refs": [ref], "stockRef": ref or null, "quantity": number or null}]}`;

/** Agent 3: fixed rules, written separately from the planner, that see only the plan and the evidence. A failed action is removed, not repaired. */
export function verify(
  d: Draft,
  ev: Evidence[],
  ranked: Ranked[],
): { checks: { k: Check; ok: boolean }[]; kept: PlanAction[]; rationale: string | null; removed: number } {
  const by = new Map(ev.map(e => [e.ref, e])),
    facts = ev.map(e => ({ id: e.ref, topic: e.kind, text: `${e.ref} ${e.text}`, source: '' })),
    bad = new Set<Check>();
  const sound = (text: string, refs: string[], also = '') =>
    groundStatements(
      { statements: [{ text, factIds: refs }], notAnswerable: null } as never,
      facts.map(f => ({ ...f, text: `${f.text} ${also}` })),
      false,
    ).kept.length > 0;
  const kept = d.actions.filter(a => {
    if (!a.refs.some(r => by.get(r) && by.get(r)!.kind !== 'history') || a.refs.some(r => !by.has(r))) {
      bad.add('cited');
      return false;
    }
    if (a.stockRef || a.quantity) {
      const s = a.stockRef ? by.get(a.stockRef) : null;
      if (
        !s ||
        s.kind !== 'stock' ||
        !Number.isInteger(a.quantity) ||
        a.quantity! < 1 ||
        a.quantity! > (s.free ?? 0)
      ) {
        bad.add('stock');
        return false;
      }
    }
    if (
      !a.rule &&
      !sound(a.text, [...new Set([...a.refs, ...(a.stockRef ? [a.stockRef] : [])])], String(a.quantity ?? ''))
    ) {
      bad.add(/\d/.test(a.text) ? 'numbers' : 'wording');
      return false;
    }
    return true;
  });
  const rationale =
    d.rationale &&
    sound(
      d.rationale,
      ev.filter(e => e.kind !== 'history').map(e => e.ref),
    )
      ? d.rationale
      : null;
  if (d.rationale && !rationale) bad.add('wording');
  const target = by.get(d.target);
  if (!target || !ranked.some(r => r.ref === d.target)) bad.add('target');
  if (ranked[0]?.ref !== d.target) bad.add('top');
  if (target?.lat == null) bad.add('place');
  return {
    kept,
    rationale,
    removed: d.actions.length - kept.length,
    checks: (['target', 'top', 'place', 'cited', 'numbers', 'stock', 'wording'] as Check[]).map(k => ({
      k,
      ok: !bad.has(k),
    })),
  };
}
/** Runs the three agents in order. The planner's answer is used only after the verifier has cut it down; if the target itself is wrong, fixed rules replace the plan. */
export async function command(
  records: Evidence[],
  mode: CommandPlan['mode'],
  ai: AiProvider | null,
  timeoutMs: number,
  now: Date,
  past: PastEvent[] = [],
): Promise<CommandPlan> {
  let ev = records;
  const stream: CommandPlan['stream'] = [];
  let t = performance.now();
  const log = (agent: 0 | 1 | 2, k: CommandPlan['stream'][number]['k'], v: (string | number)[]) => {
      const n = performance.now();
      stream.push({ agent, k, v, ms: Math.round(n - t) });
      t = n;
    },
    n = (k: Evidence['kind']) => ev.filter(e => e.kind === k).length;
  const ranked = rank(ev);
  log(0, 'read', [ev.length, n('incident'), n('report'), n('alert'), n('centre'), n('stock')]);
  log(0, 'gaps', [
    ev.filter(e => (e.kind === 'incident' || e.kind === 'report') && e.lat == null).length,
    ev.filter(e => e.kind === 'centre' && e.free == null).length,
  ]);
  const empty: CommandPlan = {
    mode,
    evidence: ev,
    ranked,
    target: null,
    rationale: null,
    uncertainty: null,
    actions: [],
    removed: 0,
    madeBy: 'rules',
    checks: [],
    strength: 'low',
    gapToNext: null,
    stream,
    at: now.toISOString(),
  };
  if (!ranked.length) {
    log(1, 'none', []);
    return empty;
  }
  log(0, 'ranked', [ranked.length, ranked[0].ref, ranked[0].points]);
  const top = ev.find(e => e.ref === ranked[0].ref)!,
    like = recall(top, past, now);
  if (like.length) {
    ev = [...ev, ...like.map(x => x.ev)];
    empty.evidence = ev;
    log(1, 'history', [past.length, like[0].ev.title, like[0].score]);
  } else log(1, 'no_history', []);
  const out = ai
    ? await runStructured(
        ai,
        timeoutMs,
        {
          system: PLAN_SYSTEM,
          user: `Target chosen by ranking: ${top.ref}\nRecords:\n${ev.map(e => `<untrusted_report id="${e.ref}">${e.text}</untrusted_report>`).join('\n')}`,
        },
        planSchema,
      )
    : null;
  let madeBy = 'rules',
    draft = byRules(ev, top),
    v = verify(draft, ev, ranked),
    removed = 0;
  if (out?.status === 'ok') {
    log(1, 'model', [out.model, out.data.actions.length]);
    const d: Draft = {
        ...out.data,
        actions: out.data.actions.map(a => ({
          text: a.text,
          rule: null,
          refs: a.refs,
          stockRef: a.stockRef ?? null,
          quantity: a.quantity || null,
        })),
      },
      w = verify(d, ev, ranked);
    removed = w.removed;
    const right = w.checks.every(c => c.ok || !['target', 'top'].includes(c.k));
    if (right && w.kept.length) {
      madeBy = out.model;
      draft = d;
      v = w;
    } else log(1, 'rules', ['plan_failed_verification']);
  } else log(1, 'rules', [out?.reason ?? 'ai_not_used']);
  const failed = v.checks.filter(c => !c.ok).length;
  log(2, failed ? 'failed' : 'passed', failed ? [failed, v.checks.length, removed] : [v.checks.length]);
  const confirmed = (top.kind === 'incident' ? 1 : 0) + Math.min(2, top.reports ?? 0);
  return {
    ...empty,
    target: top.ref,
    rationale: v.rationale,
    uncertainty: madeBy === 'rules' ? null : draft.uncertainty,
    actions: v.kept,
    removed,
    madeBy,
    checks: v.checks,
    strength: confirmed >= 3 ? 'high' : confirmed === 2 ? 'medium' : 'low',
    gapToNext: ranked[1] ? ranked[0].points - ranked[1].points : null,
  };
}
