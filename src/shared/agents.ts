/** The three-agent command pipeline: wording and contracts. */
export const AGENTS = ['Agent 1: Evidence', 'Agent 2: Planning', 'Agent 3: Verification'] as const;
export const FACTORS = {
  priority: 'Priority set by staff: {0}',
  life: 'People may be in direct danger ({0})',
  unassigned: 'Nobody is assigned',
  reports: '{0} citizen reports are linked',
  waiting: 'Open for {0} hours',
  reported: 'Citizen gave the severity as {0}; nobody has checked it',
} as const;
type Factor = keyof typeof FACTORS;
export const CHECKS = {
  target: 'The chosen target is a record that was supplied',
  top: 'The target is the highest-ranked record',
  cited: 'Every action cites supplied records',
  numbers: 'Every number appears in a cited record',
  stock: 'Quantities are within free stock',
  wording: 'Nothing claims safety, dispatch or official status',
  place: 'The target has a known place',
} as const;
export type Check = keyof typeof CHECKS;
export const STEPS = {
  read: 'Read {0} records: {1} incidents, {2} unread reports, {3} official alerts, {4} relief centres, {5} stock records.',
  gaps: '{0} records have no place on the map; {1} centres have not reported free places.',
  ranked: 'Ranked {0} records. Highest: {1} with {2} points.',
  history: 'Compared the target with {0} past events. Closest: {1} (match {2} out of 1).',
  no_history: 'No past event on record matches this kind of target.',
  model: '{0} wrote a plan with {1} actions.',
  rules: 'Fixed rules wrote the plan ({0}).',
  passed: 'All {0} checks passed.',
  failed: '{0} of {1} checks failed; {2} actions were removed.',
  none: 'There is nothing to act on.',
} as const;
type Step = keyof typeof STEPS;
export const RULE_ACTIONS = {
  assign: 'Assign a responsible person to {0}.',
  stock: 'Set aside {0} {1} for {2}.',
  check: 'Phone the reporter of {0} and check it.',
  centre: 'Ask {0} whether it can receive people.',
  history: 'Read what was recorded about {0} before deciding.',
} as const;
type RuleAction = keyof typeof RULE_ACTIONS;
export const PRESETS = ['normal', 'moderate', 'flood'] as const;
export type Preset = (typeof PRESETS)[number];
export interface Evidence {
  ref: string;
  id: string | null;
  kind: 'incident' | 'report' | 'alert' | 'centre' | 'stock' | 'history';
  title: string;
  text: string;
  hazard?: string;
  priority?: string;
  assigned?: boolean;
  reports?: number;
  hours?: number;
  lat?: number | null;
  lng?: number | null;
  free?: number | null;
  unit?: string;
  stockKind?: string;
  areaId?: string | null;
}
export interface Ranked {
  ref: string;
  points: number;
  factors: { k: Factor; v: (string | number)[]; pts: number }[];
}
export interface PlanAction {
  text: string;
  rule: { k: RuleAction; v: (string | number)[] } | null;
  refs: string[];
  stockRef: string | null;
  quantity: number | null;
}
export interface CommandPlan {
  mode: 'live' | 'drill';
  evidence: Evidence[];
  ranked: Ranked[];
  target: string | null;
  rationale: string | null;
  uncertainty: string | null;
  actions: PlanAction[];
  removed: number;
  madeBy: string;
  checks: { k: Check; ok: boolean }[];
  strength: 'low' | 'medium' | 'high';
  gapToNext: number | null;
  stream: { agent: 0 | 1 | 2; k: Step; v: (string | number)[]; ms: number }[];
  at: string;
}

/** The analysis agents: names, checks and contracts. Findings are templates with values, so the screen can show them in the reader's language. */
export const ANALYSTS = {
  weather: { name: 'Weather and water agent', job: 'Reads the weather model, past rain and river flow' },
  place: { name: 'Place agent', job: 'Finds the address, ground height and places nearby' },
  network: { name: 'Infrastructure agent', job: 'Looks at roads, power, water and telephone sites' },
  history: { name: 'History agent', job: 'Looks for past disasters and storms like this' },
  supply: { name: 'Resource agent', job: 'Counts relief centres, free places and stock' },
  reports: { name: 'Citizen report agent', job: 'Groups reports and looks for repeats' },
  check: {
    name: 'Checking agent',
    job: 'Tests every finding, looks for conflicts and says what is not known',
  },
} as const;
export type Analyst = keyof typeof ANALYSTS;
export const NATURE = {
  model: 'Computer model',
  map: 'Volunteer map',
  record: 'Record',
  staff: 'Entered by staff',
  citizen: 'Citizen report, unchecked',
  computed: 'Worked out here',
  satellite: 'Satellite',
} as const;
export interface Finding {
  id: string;
  agent: Analyst;
  k: string;
  v: (string | number)[];
  source: string;
  nature: keyof typeof NATURE;
  at: string | null;
  url?: string | null;
  weight: number;
}
export interface Tool {
  name: string;
  ok: boolean;
  ms: number;
  note: string | null;
}
export interface AgentRun {
  agent: Analyst;
  state: 'done' | 'partial' | 'failed' | 'skipped';
  ms: number;
  tools: Tool[];
  findings: Finding[];
  gaps: string[];
}
export interface Verdict {
  checks: { k: string; ok: boolean; n?: number }[];
  conflicts: { k: string; v: (string | number)[]; ids: string[] }[];
  limits: string[];
}
export type AnalysisEvent =
  | {
      type: 'plan';
      place: { lat: number; lng: number; name: string; moved?: boolean };
      agents: { agent: Analyst; why: string }[];
      refused: string[];
      read?: boolean;
    }
  | ({ type: 'agent' } & AgentRun)
  | ({ type: 'check' } & Verdict)
  /** Written by fixed rules from the findings named in `ids`: what they mean at this place, and what a person can do. */
  | { type: 'meaning'; means: { k: string; v: (string | number)[]; ids: string[] }[]; does: string[] }
  | {
      type: 'answer';
      by: string;
      statements: { text: string; ids: string[] }[];
      removed: { reason: string }[];
      reason: string | null;
    }
  | { type: 'end'; ms: number };
export const fill = (k: string, v: (string | number)[]) =>
  k.replace(/\{(\d+)\}/g, (_, i) => String(v[+i] ?? ''));
