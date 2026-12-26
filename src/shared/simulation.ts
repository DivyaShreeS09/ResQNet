import { z } from 'zod';

/** A hypothetical scenario drawn by a person. It is kept in the simulation schema and never touches operational records. */
/** The area with stored ground heights, around Chennai. */
export const STUDY = { s: 12.76, n: 13.35, w: 79.95, e: 80.39 };
const at = { lat: z.number().min(STUDY.s).max(STUDY.n), lng: z.number().min(STUDY.w).max(STUDY.e) };
export const ZONE_KINDS = [
  'flooded area',
  'fire',
  'chemical release',
  'building collapse',
  'power failure',
  'other',
] as const;
export const scenarioSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    waterLevelM: z.number().min(0).max(30).nullable(),
    zones: z
      .array(
        z.object({ kind: z.enum(ZONE_KINDS), radiusM: z.number().int().min(50).max(20_000), ...at }).strict(),
      )
      .max(10),
    offline: z.array(z.string().regex(/^(node|way|relation)\/\d{1,14}$/)).max(100), // mapped substations or plants switched off in the scenario
    teams: z.array(z.object({ label: z.string().trim().min(1).max(40), ...at }).strict()).max(20),
  })
  .strict()
  .refine(s => s.waterLevelM !== null || s.zones.length || s.offline.length, {
    message: 'Add a water level, a zone or a switched-off power site',
  });
export type Scenario = z.infer<typeof scenarioSchema>;

export interface PlaceHit {
  id: string;
  kind: string;
  name: string | null;
  lat: number;
  lng: number;
  groundM: number | null;
  why: string[];
}
export interface ScenarioResult {
  places: PlaceHit[];
  placeTotals: Record<string, number>;
  powerFollowOn: {
    id: string;
    kind: string;
    name: string | null;
    lat: number;
    lng: number;
    substation: string;
  }[];
  roads: { c: string; km: number }[];
  lowGround: { shareOfLand: number; km2: number; joinedToSeaKm2: number } | null;
  zones: {
    kind: string;
    radiusM: number;
    places: number;
    nearestTeam: { label: string; km: number } | null;
  }[];
  assumptions: string[];
  sources: string[];
}
export interface TwinData {
  width: number;
  height: number;
  west: number;
  north: number;
  stepDeg: number;
  grid: Int16Array; // decimetres above sea level, row 0 is the north edge
  places: { id: string; kind: string; name: string | null; lat: number; lng: number }[];
  roads: { c: string; n?: string | null; line: [number, number][] }[]; // [lng, lat]
  buildings?: { id: string; kind: string; name: string | null; lat: number; lng: number }[]; // mapped community buildings: candidates only, not designated relief centres
  sites?: { id: string; kind: string; name: string | null; lat: number; lng: number }[]; // mapped water works, telephone sites and stations
  adyar?: [number, number][][]; // the Adyar river, [lng, lat]
  radar2015?: { width: number; height: number; stepDeg: number; mask: Uint8Array }; // where radar saw new open water in November and December 2015; same corner as the terrain
}
export const SIMULATION_BANNER =
  'SIMULATION. Hypothetical scenario on real terrain and mapped places. Not a forecast, not a flood extent, not for operational decisions.';
/** Sent with every simulation answer and written into every exported file. */
export const RESEARCH_ONLY =
  'For education and research only. The model has not been validated for real emergencies. Do not use it to warn people, order an evacuation or send help.';
export const SIM_MARK = {
  mode: 'simulation',
  isSimulation: true,
  use: 'education_and_research_only',
  banner: SIMULATION_BANNER,
  restriction: RESEARCH_ONLY,
} as const;

/** Simulation Studio: controls, wording and contracts. */
export const studioSchema = z
  .object({
    rainMmHr: z.number().min(20).max(200),
    releaseM3s: z.number().min(100).max(3500),
    blockagePct: z.number().min(0).max(100),
    hours: z.number().min(1).max(12),
    highTide: z.boolean(),
    bridges: z.enum(['open', 'restricted', 'closed']),
    drainMmHr: z.number().min(0).max(100),
    channelM3s: z.number().min(100).max(3000),
  })
  .strict();
export type StudioInput = z.infer<typeof studioSchema>;
export const STUDIO_START: StudioInput = {
  rainMmHr: 110,
  releaseM3s: 1800,
  blockagePct: 80,
  hours: 3,
  highTide: true,
  bridges: 'restricted',
  drainMmHr: 25,
  channelM3s: 800,
};
export const POND_M = 0.3; // water at least this deep is counted
export const STUDIO_ASSUMPTIONS = [
  'Rain that the drains cannot carry runs to the lowest ground inside each square of about 1.2 km². Water does not flow between squares.',
  'Release above what the channel is assumed to carry is spread over the squares the Adyar crosses.',
  'High tide is assumed to stop drains in squares whose ground averages 3 m or less.',
  'Ground heights include roofs and trees and can be wrong by several metres, so the squares show where to look, not where water will be.',
  'Compared with radar pictures of the 2015 floods, the marked ground held water 2 to 3 times more often than ground picked by chance, but about 6 in 7 marked spots showed none. Use it to choose where to look first.',
  'Drain and channel capacity are your assumptions. No official figure is held.',
] as const;
export interface Tile {
  lat: number;
  lng: number;
  share: number;
  meanM: number;
}
export interface StudioResult {
  tileDeg: number;
  steps: { min: number; km2: number; tiles: Tile[] }[];
  excessMm: number;
  km2: number;
  squares: number;
  landKm2: number;
  roads: { name: string; c: string; km: number }[];
  bridges: { name: string; lat: number; lng: number }[];
  places: { kind: string; name: string | null; lat: number; lng: number }[];
  placeTotals: Record<string, number>;
  standby: {
    lat: number;
    lng: number;
    km2: number;
    station: { name: string | null; km: number } | null;
    hospital: { name: string | null; km: number } | null;
  }[];
}
export interface SensorSeries {
  id: string;
  name: string;
  lat: number;
  lng: number;
  groundM: number;
  readings: { min: number; depthM: number }[];
}

/** Matching a scenario to what has happened before. */
export const matchSchema = z
  .object({
    hazards: z.array(z.string().max(30)).min(1).max(5),
    month: z.number().int().min(1).max(12),
    windKmh: z.number().min(0).max(350).nullable(),
    area: z.string().max(60),
  })
  .strict();
export type MatchInput = z.infer<typeof matchSchema>;
export interface PastEvent {
  slug: string;
  name: string;
  startsOn: string;
  endsOn: string;
  hazards: string[];
  areas: string[];
  facts: { ref: string; statement: string }[];
  uncertainty: string;
  source: string | null;
}
export interface PastStorm {
  sid: string;
  name: string | null;
  startsOn: string;
  windKt: number | null;
  nearestKm: number;
}
export interface Match {
  slug: string;
  name: string;
  startsOn: string;
  endsOn: string;
  score: number;
  parts: { hazards: number; season: number; area: number };
  shared: string[];
  facts: PastEvent['facts'];
  uncertainty: string;
  source: string | null;
}
export interface StormMatch extends PastStorm {
  score: number;
  parts: { wind: number | null; season: number; nearness: number };
}
