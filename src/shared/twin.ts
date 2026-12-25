import { z } from 'zod';

/** A hypothetical scenario drawn by a person. It is kept in the simulation schema and never touches operational records. */
const at = { lat: z.number().min(12.76).max(13.35), lng: z.number().min(79.95).max(80.39) }; // the mapped terrain window around Chennai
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
