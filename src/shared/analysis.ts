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
