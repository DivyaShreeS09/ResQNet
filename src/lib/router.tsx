import { useEffect, useState } from 'react';

/** Addresses of the earlier menu. Old links and bookmarks still open the right page. */
const MOVED: Record<string, string> = {
  cascading: 'research/cascading',
  operations: 'respond/incidents',
  'operations/incidents': 'respond/incidents',
  'operations/reports': 'respond/queue',
  'operations/recovery': 'recover/needs',
  'operations/notifications': 'respond/notices',
  map: 'maps/map',
  weather: 'hazards/weather',
  resources: 'respond/fleet',
  'resources/fleet': 'respond/fleet',
  'resources/inventory': 'respond/inventory',
  'resources/allocation': 'respond/allocation',
  'resources/centres': 'respond/centres',
  shelters: 'prepare/shelters',
  hospitals: 'prepare/hospitals',
  authority: 'respond/authority',
  simulation: 'research/simulation',
  'simulation/engine': 'research/simulation',
  'simulation/response': 'research/response',
  'simulation/cyclone': 'research/cyclone',
  'simulation/knowledge': 'research/knowledge',
  report: 'respond/report',
  'report/new': 'respond/report',
  'report/ready': 'prepare/ready',
  'report/mine': 'respond/mine',
  ready: 'prepare/ready',
  settings: 'you/settings',
  account: 'you/account',
  twin: 'maps/twin',
  analytics: 'data/sensors',
  history: 'hazards/timeline',
  'history/timeline': 'hazards/timeline',
  'history/events': 'hazards/events',
  'history/hydrology': 'hazards/hydrology',
  'history/records': 'hazards/records',
  'history/climate': 'hazards/climate',
  satellite: 'maps/satellite',
  'satellite/pictures': 'maps/satellite',
  'satellite/studies': 'maps/water',
  'satellite/model': 'research/model',
  assistant: 'research/agents',
  'assistant/agents': 'research/agents',
  'assistant/ask': 'research/ask',
  'assistant/brief': 'research/brief',
  'data/hazards': 'hazards/register',
  'data/admin': 'admin/people',
  'data/audit': 'admin/audit',
};
const settle = () => {
  const m = /^\/app\/(.+?)\/?$/.exec(window.location.pathname),
    to = m && Object.hasOwn(MOVED, m[1]) && MOVED[m[1]];
  if (to) window.history.replaceState(null, '', `/app/${to}${window.location.search}`);
};
settle();
/** Addresses look like /app/<workspace>/<page>, so the back button, reload and shared links all work. */
export const go = (to: string) => {
  window.history.pushState(null, '', to);
  settle();
  window.dispatchEvent(new PopStateEvent('popstate'));
};
export function usePath(): string[] {
  const [p, set] = useState(window.location.pathname);
  useEffect(() => {
    const f = () => {
      settle();
      set(window.location.pathname);
    };
    window.addEventListener('popstate', f);
    return () => window.removeEventListener('popstate', f);
  }, []);
  return p.split('/').filter(Boolean);
}
