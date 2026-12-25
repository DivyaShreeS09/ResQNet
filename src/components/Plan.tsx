import { Brain, FileSearch, ShieldCheck } from 'lucide-react';
import { nice, t } from '../lib/i18n';
import {
  AGENTS,
  FACTORS,
  RULE_ACTIONS,
  STEPS,
  type CommandPlan,
  type PlanAction,
  type Ranked,
} from '../shared/agents';

const word = (v: (string | number)[]) =>
  v.map(x => (typeof x === 'string' && /^[a-z_]+$/.test(x) ? nice(x) : x));
export const factorText = (f: Ranked['factors'][number]) => t(FACTORS[f.k], word(f.v));
export const actionText = (a: PlanAction) => (a.rule ? t(RULE_ACTIONS[a.rule.k], word(a.rule.v)) : a.text);
export const STRENGTH = { low: 'Low', medium: 'Medium', high: 'High' } as const;
/** One colour and one sign for each agent, the same wherever it appears. */
export const AGENT_LOOK = [
  { icon: FileSearch, ink: 'text-info', edge: 'border-info' },
  { icon: Brain, ink: 'text-warning', edge: 'border-warning' },
  { icon: ShieldCheck, ink: 'text-safe', edge: 'border-safe' },
] as const;
/** What each agent did, in order, with the time it took. */
export const AgentStream = ({ plan }: { plan: CommandPlan }) => (
  <ol
    className="relative before:absolute before:bottom-4 before:left-[13px] before:top-2 before:w-px before:bg-op-border"
    data-testid="agent-stream"
  >
    {plan.stream.map((s, i) => {
      const { icon: Icon, ink, edge } = AGENT_LOOK[s.agent];
      return (
        <li key={i} className="relative pb-5 pl-10 text-sm last:pb-1">
          <span
            aria-hidden
            className={`absolute left-0 top-0 grid h-7 w-7 place-items-center rounded-full border bg-surface ${ink} ${edge}`}
          >
            <Icon size={14} />
          </span>
          <p className="mb-0.5 flex min-h-7 flex-wrap items-center gap-2">
            <span className={`micro ${ink}`}>{t(AGENTS[s.agent])}</span>
            <span className="ml-auto font-mono text-xs text-text-muted">
              {s.ms < 1000 ? `${s.ms} ms` : `${(s.ms / 1000).toFixed(1)} s`}
            </span>
          </p>
          {t(STEPS[s.k], word(s.v))}
        </li>
      );
    })}
  </ol>
);
