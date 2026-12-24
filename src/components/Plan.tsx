import React from 'react';
import { nice, t } from '../lib/i18n';
import { AGENTS, FACTORS, RULE_ACTIONS, STEPS, type CommandPlan, type PlanAction, type Ranked } from '../shared/agents';

const word = (v: (string | number)[]) => v.map(x => (typeof x === 'string' && /^[a-z_]+$/.test(x) ? nice(x) : x));
export const factorText = (f: Ranked['factors'][number]) => t(FACTORS[f.k], word(f.v));
export const actionText = (a: PlanAction) => (a.rule ? t(RULE_ACTIONS[a.rule.k], word(a.rule.v)) : a.text);
export const STRENGTH = { low: 'Low', medium: 'Medium', high: 'High' } as const;
const TAG = ['border-info text-info', 'border-warning text-warning', 'border-safe text-safe'];
/** What each agent did, in order, with the time it took. */
export const AgentStream = ({ plan }: { plan: CommandPlan }) => <ol className="space-y-2" data-testid="agent-stream">{plan.stream.map((s, i) => <li key={i} className="border border-op-border bg-bg p-3 text-sm"><p className="mb-1 flex flex-wrap items-center gap-2"><span className={`micro border px-1.5 py-0.5 text-[11px]! ${TAG[s.agent]}`}>{t(AGENTS[s.agent])}</span><span className="ml-auto font-mono text-xs text-text-muted">{s.ms < 1000 ? `${s.ms} ms` : `${(s.ms / 1000).toFixed(1)} s`}</span></p>{t(STEPS[s.k], word(s.v))}</li>)}</ol>;
