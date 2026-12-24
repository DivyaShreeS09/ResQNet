import { z } from 'zod';

/** Record types for official weather/hydrology datasets. Observation, forecast and modelled estimates are distinct types on purpose. */
export const OBS_TYPES = {
  rainfall_observation:   { canonical: 'mm',  nonNegative: true,  basisAllowed: ['station', 'gridded'] },
  rainfall_forecast:      { canonical: 'mm',  nonNegative: true,  basisAllowed: ['forecast'] },
  temperature_observation:{ canonical: 'degC', nonNegative: false, basisAllowed: ['station', 'gridded'] },
  wind_observation:       { canonical: 'm/s', nonNegative: true,  basisAllowed: ['station'] },
  river_level:            { canonical: 'm',   nonNegative: false, basisAllowed: ['station'] },     // gauge datum may be negative
  river_discharge:        { canonical: 'm3/s', nonNegative: true, basisAllowed: ['station'] },     // gauge-derived only
  river_discharge_modelled:{ canonical: 'm3/s', nonNegative: true, basisAllowed: ['modelled'] },   // never substituted for gauge data
  reservoir_storage:      { canonical: 'mcm', nonNegative: true,  basisAllowed: ['station'] },
  dam_release:            { canonical: 'm3/s', nonNegative: true, basisAllowed: ['station'] },
  coastal_water_level:    { canonical: 'm',   nonNegative: false, basisAllowed: ['station'] },
} as const;
export type ObsType = keyof typeof OBS_TYPES;

// factor to canonical unit; temperature handled separately
const FACTORS: Record<string, Record<string, number>> = {
  mm: { mm: 1, cm: 10, in: 25.4 }, m: { m: 1, cm: 0.01, ft: 0.3048 }, 'm/s': { 'm/s': 1, 'km/h': 1 / 3.6, kn: 0.514444, knots: 0.514444 },
  'm3/s': { 'm3/s': 1, cumecs: 1, cusecs: 0.0283168466, cusec: 0.0283168466 }, mcm: { mcm: 1, tmc: 28.3168466, m3: 1e-6, tmcft: 28.3168466 },
};
export function normalizeValue(type: ObsType, value: number, unit: string): { value: number; unit: string } | { error: 'unit_unknown' | 'unit_missing' } {
  const t = OBS_TYPES[type]; if (!unit?.trim()) return { error: 'unit_missing' };
  const u = unit.trim().toLowerCase().replace('°', '').replace('³', '3');
  if (type === 'temperature_observation') {
    if (u === 'c' || u === 'degc') return { value, unit: 'degC' }; if (u === 'f' || u === 'degf') return { value: (value - 32) * 5 / 9, unit: 'degC' };
    if (u === 'k') return { value: value - 273.15, unit: 'degC' }; return { error: 'unit_unknown' };
  }
  const f = FACTORS[t.canonical]?.[u]; return f == null ? { error: 'unit_unknown' } : { value: value * f, unit: t.canonical };
}

export const observationSchema = z.object({
  type: z.enum(Object.keys(OBS_TYPES) as [ObsType, ...ObsType[]]),
  stationRef: z.string().min(1).max(120),
  value: z.number().finite(),
  unit: z.string().min(1).max(20),
  basis: z.enum(['station', 'gridded', 'forecast', 'modelled']),
  observedAt: z.string().datetime({ offset: true }).optional(),          // required for observations; forecasts use validFrom/validTo
  validFrom: z.string().datetime({ offset: true }).optional(),
  validTo: z.string().datetime({ offset: true }).optional(),
  publishedAt: z.string().datetime({ offset: true }).optional(),
  lng: z.number().min(-180).max(180).optional(), lat: z.number().min(-90).max(90).optional(),
}).strict();
export type Observation = z.infer<typeof observationSchema>;
