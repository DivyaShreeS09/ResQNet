import { z } from 'zod';

/** Cascading impact: wording, controls and contracts shared by the engine and the screen. Every number here is a stated assumption or a control, never a measurement. */
export const DISASTERS = ['flood', 'cyclone', 'earthquake', 'wildfire', 'landslide', 'tsunami'] as const;
export type Disaster = (typeof DISASTERS)[number];
export interface Control {
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  start: number;
}
export const DISASTER_LABELS: Record<Disaster, string> = {
  flood: 'Flood and urban inundation',
  cyclone: 'Cyclone and storm surge',
  earthquake: 'Earthquake',
  wildfire: 'Wildfire and urban fire',
  landslide: 'Landslide and debris flow',
  tsunami: 'Tsunami and coastal inundation',
};
export const CONTROLS: Record<Disaster, [Control, Control]> = {
  flood: [
    { label: 'Rainfall rate', unit: 'mm/h', min: 20, max: 200, step: 5, start: 110 },
    { label: 'Chembarambakkam release', unit: 'm³/s', min: 0, max: 3500, step: 50, start: 800 },
  ],
  cyclone: [
    { label: 'Sustained wind speed', unit: 'km/h', min: 60, max: 260, step: 5, start: 130 },
    { label: 'Storm surge height', unit: 'm', min: 0.5, max: 10, step: 0.5, start: 2 },
  ],
  earthquake: [
    { label: 'Magnitude', unit: 'M', min: 4, max: 8, step: 0.1, start: 6.5 },
    { label: 'Distance to the source', unit: 'km', min: 5, max: 200, step: 5, start: 20 },
  ],
  wildfire: [
    { label: 'Radius already burning', unit: 'm', min: 100, max: 3000, step: 100, start: 600 },
    { label: 'Wind gusts', unit: 'km/h', min: 0, max: 200, step: 10, start: 40 },
  ],
  landslide: [
    { label: 'Soil saturation', unit: '%', min: 0, max: 100, step: 5, start: 80 },
    { label: 'Slope that starts to move', unit: '°', min: 5, max: 40, step: 1, start: 18 },
  ],
  tsunami: [
    { label: 'Wave height at the coast', unit: 'm', min: 1, max: 12, step: 0.5, start: 4 },
    { label: 'Time until it arrives', unit: 'min', min: 10, max: 240, step: 10, start: 60 },
  ],
};
export const FRAMES = [0, 30, 60, 180, 360, 720, 1440] as const;
export const ASSET_LABELS = {
  hospital: 'Hospital',
  police: 'Police station',
  fire_station: 'Fire station',
  power_substation: 'Power substation',
  power_plant: 'Power plant',
  relief: 'Possible relief centre',
  road: 'Main road',
  bridge: 'Bridge',
  station: 'Railway or metro station',
  telecom: 'Telephone exchange',
  water: 'Water pumping',
  drain: 'Storm drain pumps',
  hazard: 'Hazard area',
} as const;
export type AssetKind = keyof typeof ASSET_LABELS;
export const STATUS_LABELS = {
  OPERATIONAL: 'Operational',
  AT_RISK: 'At risk',
  DISRUPTED: 'Disrupted',
  CRITICAL: 'Critical',
  FAILED: 'Failed',
} as const;
export type AssetStatus = keyof typeof STATUS_LABELS;
export const LEVELS = ['Primary', 'Secondary', 'Tertiary'] as const;
export const DEPENDENCIES = {
  power: {
    label: 'Power supply',
    basis: 'Assumed: each place is fed by its nearest mapped substation. The real network is not published.',
  },
  feed: {
    label: 'Bulk power',
    basis:
      'Assumed: the nearest mapped plant helps to feed the substation. A grid has other feeds, so losing it is a risk, not a failure.',
  },
  access: { label: 'Road access', basis: 'Assumed: people reach the place by its nearest main road.' },
  telecom: {
    label: 'Telephone link',
    basis:
      'Assumed: the nearest mapped telephone site serves the area, or one site without a known position when none is mapped.',
  },
  water: {
    label: 'Water supply',
    basis:
      'Assumed: the nearest mapped water works serves the area, or one station without a known position when none is mapped.',
  },
  drainage: {
    label: 'Storm drainage',
    basis: 'Assumed: without pumps, water stays on the lowest main road.',
  },
  crossing: { label: 'River crossing', basis: 'The road crosses the Adyar here on the map.' },
} as const;
export type Dependency = keyof typeof DEPENDENCIES;
/** Reasons, by code. The engine returns the code and its values; the screen words it in the reader's language. */
export const WHY = {
  pond: 'Modelled rain water collects on this ground ({0} m above sea level).',
  road_pond: '{0}% of this road inside the area is on ground where modelled water collects.',
  surge: 'On ground of {0} m that joins the sea at this height.',
  wind: 'Wind at or above {0} km/h is assumed to bring down overhead supply.',
  shake: 'Estimated shaking intensity is {0} at this distance.',
  fire: 'Inside the assumed fire reach of {0} m.',
  slope: 'Next to ground steeper than {0} degrees.',
  forced: 'Switched off by you in this scenario.',
  power: 'Loses power from {0}. Backup is assumed to last {1} hours.',
  feed: 'Its nearest plant, {0}, is out.',
  access: 'Its main road, {0}, is blocked.',
  telecom: 'The telephone link is lost.',
  water: 'The water supply stops; stored water is assumed to last {1} hours.',
  drainage: 'Storm drain pumps have no power.',
  crossing: 'The bridge on {0} is blocked.',
} as const;
export type Why = keyof typeof WHY;
export const STRATEGIES = {
  substation: {
    title: 'Keep {0} running',
    actions: [
      'Put flood barriers or pumps at the substation',
      'Ask the electricity board to plan another feed',
      'Keep a repair crew nearby',
    ],
    pro: 'Stops the loss before it spreads to every place that depends on it.',
    con: 'Needs heavy equipment and the electricity board. One site is protected, not all.',
  },
  generators: {
    title: 'Take generators and fuel to hospitals',
    actions: [
      'Check fuel at each hospital',
      'Move generators before roads close',
      'Agree on a refuelling plan for the next day',
    ],
    pro: 'Buys {1} more hours for hospitals wherever the power fails.',
    con: 'Does not restore water, telephones or roads.',
  },
  road: {
    title: 'Keep {0} open',
    actions: [
      'Place pumps at the lowest stretch',
      'Send traffic police to the junctions',
      'Clear stopped vehicles early',
    ],
    pro: 'Keeps ambulances and supplies moving.',
    con: 'Has little effect on power, water or telephones.',
  },
  combined: {
    title: 'Protect {0} and take generators to hospitals',
    actions: [
      'Protect the substation first',
      'Send generators to hospitals fed by other substations',
      'Review after six hours',
    ],
    pro: 'Covers the largest source of failures and the places it cannot cover.',
    con: 'Uses the most people and equipment.',
  },
} as const;
export type StrategyKey = keyof typeof STRATEGIES;
export const CASCADE_ASSUMPTIONS = [
  'This is a hypothetical exercise. It is not a forecast and gives no probability.',
  'Links between places are assumptions, because the real power, water and telephone networks are not published.',
  'Ground heights include roofs and trees and can be wrong by several metres.',
  'Rain is assumed to last six hours. Drains are assumed to carry 25 mm/h, half blocked.',
  'Telephones are assumed to run 4 hours on batteries and water tanks to last 12 hours in hospitals.',
  'Nothing is repaired during the 24 hours shown.',
] as const;
const at = { lat: z.number().min(12.76).max(13.35), lng: z.number().min(79.95).max(80.39) };
const ids = z.array(z.string().min(1).max(60)).max(40);
export const cascadeSchema = z
  .object({
    hazard: z.enum(DISASTERS),
    a: z.number(),
    b: z.number(),
    at: z.object(at).strict(),
    radiusKm: z.number().min(1).max(8),
    offline: ids,
    protect: ids,
    backupHours: z.number().min(0).max(72),
  })
  .strict()
  .refine(
    v =>
      CONTROLS[v.hazard].every((c, i) => {
        const x = i ? v.b : v.a;
        return x >= c.min && x <= c.max;
      }),
    { message: 'A control is outside its range' },
  );
export type CascadeInput = z.infer<typeof cascadeSchema>;
export interface Reason {
  k: Why;
  v: (string | number)[];
}
export interface Asset {
  id: string;
  kind: AssetKind;
  name: string | null;
  lat: number;
  lng: number;
  groundM: number | null;
  assumed: boolean;
  reasons: Reason[];
  failsAt: number | null;
  disruptedAt: number | null;
  level: number | null;
  downstream: number;
  frames: AssetStatus[];
}
export interface Link {
  from: string;
  to: string;
  kind: Dependency;
  bufferMin: number;
}
export interface Impact {
  from: string | null;
  to: string;
  kind: Dependency | null;
  atMin: number;
  effect: 'FAILED' | 'DISRUPTED';
  level: number;
  priority: 1 | 2 | 3;
  reason: Reason;
}
export interface Strategy {
  key: StrategyKey;
  v: (string | number)[];
  protect: string[];
  backupHours: number;
  lossHours: number;
  avoidedHours: number;
  hospitalsFailed: number;
}
export interface CascadeResult {
  assets: Asset[];
  links: Link[];
  impacts: Impact[];
  failed: number[];
  baselineLossHours: number;
  strategies: Strategy[];
  derived: { k: 'intensity' | 'reach' | 'slope'; v: number } | null;
  chain: string[];
}

/** The four places below lie on flat ground, where no slope can move, so landslides start here instead. */
export const HILLS = { key: 'hills', name: 'Hills near Shankar Nagar, Pammal', lat: 12.96, lng: 80.11 };
/** Places the original project was built around. */
export const PLACES: { key: string; name: string; lat: number; lng: number }[] = [
  { key: 'velachery', name: 'Velachery 100ft Road', lat: 12.9785, lng: 80.2205 },
  { key: 'guindy', name: 'Guindy Station', lat: 13.0067, lng: 80.2117 },
  { key: 'kotturpuram', name: 'Kotturpuram, Adyar', lat: 13.0231, lng: 80.2411 },
  { key: 'taramani', name: 'Taramani Link Road', lat: 12.9863, lng: 80.2432 },
];
