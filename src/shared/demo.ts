/** Practice roles a visitor of the public demonstration can try (what each may do is set in routes/demo.ts). */
export const DEMO_ROLES = {
  state: {
    name: 'Demo State Officer',
    about: 'Everything operational: incidents, reports, stock, drills and plans',
  },
  district: {
    name: 'Demo District Officer',
    about: 'The same tools, for the northern district only',
  },
  responder: {
    name: 'Demo Responder',
    about: 'Incidents in the northern district',
  },
  research: {
    name: 'Demo Researcher',
    about: 'Past records, studies and drills; no reports or incidents',
  },
  admin: {
    name: 'Demo Administrator',
    about: 'People, areas, data quality and audit history, to look at only',
  },
};
export type DemoRole = keyof typeof DEMO_ROLES;
export const DEMO_ROLE_KEYS = Object.keys(DEMO_ROLES) as [DemoRole, ...DemoRole[]];
