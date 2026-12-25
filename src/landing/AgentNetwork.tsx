import React, { useState, useSyncExternalStore } from 'react';
import { t } from '../lib/i18n';
import { AGENTS, CHECKS } from '../shared/agents';

interface Node {
  k: string;
  name: string;
  x: number;
  y: number;
  r: number;
  tone: string;
  does: string;
  takes: string;
  gives: string;
}
/** The parts that exist in the code and what passes between them. Positions are for reading only. */
const NODES: Node[] = [
  {
    k: 'records',
    name: 'Stored records',
    x: 90,
    y: 230,
    r: 34,
    tone: 'var(--color-text-muted)',
    does: 'Incidents, citizen reports, relief centres, stock and past events. Each keeps its source and time.',
    takes: 'Entries by staff and citizens, and published files',
    gives: 'Only what your role may read',
  },
  {
    k: 'evidence',
    name: AGENTS[0],
    x: 290,
    y: 130,
    r: 44,
    tone: 'var(--color-brand)',
    does: 'Gathers the open records in your area, notes what is missing and ranks them with fixed points.',
    takes: 'Incidents, unread reports, alerts, centres and stock',
    gives: 'A ranked list, with the reason for every point',
  },
  {
    k: 'planning',
    name: AGENTS[1],
    x: 500,
    y: 230,
    r: 44,
    tone: 'var(--color-gold)',
    does: 'Suggests actions for the first record. A local language model may write them; without it, fixed rules do.',
    takes: 'The ranked list and the closest past event',
    gives: 'Actions that cite the records behind them',
  },
  {
    k: 'verify',
    name: AGENTS[2],
    x: 710,
    y: 130,
    r: 44,
    tone: 'var(--color-safe)',
    does: `Runs ${Object.keys(CHECKS).length} checks on every plan and removes any action that fails.`,
    takes: 'The plan and the records it cites',
    gives: 'A checked plan, and a list of what was removed',
  },
  {
    k: 'history',
    name: 'Historical matching',
    x: 390,
    y: 380,
    r: 38,
    tone: 'var(--color-info)',
    does: 'Compares a scenario with past events on record by hazard, area and conditions, and shows the score.',
    takes: 'A scenario or an incident, and dated events',
    gives: 'The closest events, what matches and what does not',
  },
  {
    k: 'cascade',
    name: 'Cascading AI',
    x: 620,
    y: 380,
    r: 38,
    tone: 'var(--color-critical)',
    does: 'Follows one failure to the next: power, hospitals, roads, relief centres. Every link can be opened and read.',
    takes: 'A chosen hazard, place and strength',
    gives: 'What is affected, when, and what each response would save',
  },
  {
    k: 'person',
    name: 'A person decides',
    x: 900,
    y: 230,
    r: 46,
    tone: 'var(--color-text)',
    does: 'Reads the evidence, then approves, changes or rejects. Nothing is sent to an emergency service.',
    takes: 'The checked plan and the analysis',
    gives: 'A decision, kept with name and time',
  },
];
const LINKS: [string, string][] = [
  ['records', 'evidence'],
  ['evidence', 'planning'],
  ['planning', 'verify'],
  ['verify', 'person'],
  ['records', 'history'],
  ['history', 'planning'],
  ['history', 'cascade'],
  ['cascade', 'person'],
];
const by = Object.fromEntries(NODES.map(n => [n.k, n]));
const narrow = matchMedia('(max-width: 52rem)'),
  watch = (f: () => void) => {
    narrow.addEventListener('change', f);
    return () => narrow.removeEventListener('change', f);
  };
export default function AgentNetwork() {
  const tall = useSyncExternalStore(watch, () => narrow.matches),
    [cx, cy]: ['x' | 'y', 'x' | 'y'] = tall ? ['y', 'x'] : ['x', 'y']; // a phone shows the same drawing from top to bottom
  const [at, setAt] = useState('evidence');
  const n = by[at];
  return (
    <div className="grid items-center gap-8 lg:grid-cols-[1.7fr_1fr]">
      <div role="group" aria-label={t('How evidence moves between the agents')}>
        <div className={`net relative ${tall ? 'mx-auto mb-10 max-w-sm' : ''}`}>
          <svg viewBox={tall ? '0 0 480 1000' : '0 0 1000 480'} aria-hidden className="block w-full">
            {LINKS.map(([a, b]) => {
              const p = by[a],
                q = by[b],
                m = (p.x + q.x) / 2,
                d = tall
                  ? `M${p.y} ${p.x}C${p.y} ${m} ${q.y} ${m} ${q.y} ${q.x}`
                  : `M${p.x} ${p.y}C${m} ${p.y} ${m} ${q.y} ${q.x} ${q.y}`,
                hot = at === a || at === b;
              return (
                <g key={a + b}>
                  <path d={d} className={`net-link ${hot ? 'hot' : ''}`} />
                  {hot && <path d={d} className="net-flow" />}
                </g>
              );
            })}
            {NODES.map(x => (
              <g key={x.k}>
                <circle
                  cx={x[cx]}
                  cy={x[cy]}
                  r={x.r + 9}
                  fill="none"
                  stroke={x.tone}
                  strokeWidth={at === x.k ? 2.5 : 1}
                  strokeDasharray={at === x.k ? undefined : '3 7'}
                  opacity={at === x.k ? 1 : 0.6}
                />
                <circle
                  cx={x[cx]}
                  cy={x[cy]}
                  r={x.r}
                  fill="var(--color-surface)"
                  stroke={x.tone}
                  strokeWidth="2"
                />
                <circle cx={x[cx]} cy={x[cy]} r={x.r - 12} fill={x.tone} opacity=".16" />
                <circle cx={x[cx]} cy={x[cy]} r="6" fill={x.tone} />
              </g>
            ))}
          </svg>
          {NODES.map(x => (
            <button
              key={x.k}
              aria-pressed={at === x.k}
              onClick={() => setAt(x.k)}
              onMouseEnter={() => setAt(x.k)}
              className="net-node"
              style={
                {
                  left: `${x[cx] / (tall ? 4.8 : 10)}%`,
                  top: `${x[cy] / (tall ? 10 : 4.8)}%`,
                  '--r': `${x.r + 12}px`,
                } as React.CSSProperties
              }
            >
              <span>{t(x.name)}</span>
            </button>
          ))}
        </div>
      </div>
      <div aria-live="polite" className="border-l-2 pl-6" style={{ borderColor: n.tone }}>
        <h3 className="text-2xl font-semibold tracking-tight">{t(n.name)}</h3>
        <p className="mt-3">{t(n.does)}</p>
        <dl className="mt-5 space-y-3 text-sm">
          <div>
            <dt className="font-semibold text-text-muted">{t('Takes in')}</dt>
            <dd>{t(n.takes)}</dd>
          </div>
          <div>
            <dt className="font-semibold text-text-muted">{t('Gives')}</dt>
            <dd>{t(n.gives)}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}
