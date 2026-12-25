import { z } from 'zod';
import { createHash } from 'node:crypto';
import { validateCoordinates } from '../../shared/provenance.js';

/** Record types for official weather/hydrology datasets. Observation, forecast and modelled estimates are distinct types on purpose. */
export const OBS_TYPES = {
  rainfall_observation: { canonical: 'mm', nonNegative: true, basisAllowed: ['station', 'gridded'] },
  rainfall_forecast: { canonical: 'mm', nonNegative: true, basisAllowed: ['forecast'] },
  temperature_observation: { canonical: 'degC', nonNegative: false, basisAllowed: ['station', 'gridded'] },
  wind_observation: { canonical: 'm/s', nonNegative: true, basisAllowed: ['station'] },
  river_level: { canonical: 'm', nonNegative: false, basisAllowed: ['station'] }, // gauge datum may be negative
  river_discharge: { canonical: 'm3/s', nonNegative: true, basisAllowed: ['station'] }, // gauge-derived only
  river_discharge_modelled: { canonical: 'm3/s', nonNegative: true, basisAllowed: ['modelled'] }, // never substituted for gauge data
  reservoir_storage: { canonical: 'mcm', nonNegative: true, basisAllowed: ['station'] },
  dam_release: { canonical: 'm3/s', nonNegative: true, basisAllowed: ['station'] },
  coastal_water_level: { canonical: 'm', nonNegative: false, basisAllowed: ['station'] },
} as const;
export type ObsType = keyof typeof OBS_TYPES;

// factor to canonical unit; temperature handled separately
const FACTORS: Record<string, Record<string, number>> = {
  mm: { mm: 1, cm: 10, in: 25.4 },
  m: { m: 1, cm: 0.01, ft: 0.3048 },
  'm/s': { 'm/s': 1, 'km/h': 1 / 3.6, kn: 0.514444, knots: 0.514444 },
  'm3/s': { 'm3/s': 1, cumecs: 1, cusecs: 0.0283168466, cusec: 0.0283168466 },
  mcm: { mcm: 1, tmc: 28.3168466, m3: 1e-6, tmcft: 28.3168466 },
};
export function normalizeValue(
  type: ObsType,
  value: number,
  unit: string,
): { value: number; unit: string } | { error: 'unit_unknown' | 'unit_missing' } {
  const t = OBS_TYPES[type];
  if (!unit?.trim()) return { error: 'unit_missing' };
  const u = unit.trim().toLowerCase().replace('°', '').replace('³', '3');
  if (type === 'temperature_observation') {
    if (u === 'c' || u === 'degc') return { value, unit: 'degC' };
    if (u === 'f' || u === 'degf') return { value: ((value - 32) * 5) / 9, unit: 'degC' };
    if (u === 'k') return { value: value - 273.15, unit: 'degC' };
    return { error: 'unit_unknown' };
  }
  const f = FACTORS[t.canonical]?.[u];
  return f == null ? { error: 'unit_unknown' } : { value: value * f, unit: t.canonical };
}

const observationSchema = z
  .object({
    type: z.enum(Object.keys(OBS_TYPES) as [ObsType, ...ObsType[]]),
    stationRef: z.string().min(1).max(120),
    value: z.number().finite(),
    unit: z.string().min(1).max(20),
    basis: z.enum(['station', 'gridded', 'forecast', 'modelled']),
    observedAt: z.string().datetime({ offset: true }).optional(), // required for observations; forecasts use validFrom/validTo
    validFrom: z.string().datetime({ offset: true }).optional(),
    validTo: z.string().datetime({ offset: true }).optional(),
    publishedAt: z.string().datetime({ offset: true }).optional(),
    lng: z.number().min(-180).max(180).optional(),
    lat: z.number().min(-90).max(90).optional(),
  })
  .strict();
type Observation = z.infer<typeof observationSchema>;

export interface Issue {
  code: string;
  severity: 'info' | 'warning' | 'error';
  detail?: string;
}
export const errorsOf = (i: Issue[]) => i.filter(x => x.severity === 'error');

/** Future timestamps are errors unless the source is documented to publish forward-dated values (skew tolerance set per source). */
export function checkTimes(
  t: { observedAt?: string | null; publishedAt?: string | null; expiresAt?: string | null },
  now: Date,
  futureSkewSeconds = 300,
): Issue[] {
  const out: Issue[] = [];
  const ms = (s?: string | null) => (s ? Date.parse(s) : NaN);
  for (const [k, v] of Object.entries(t))
    if (v != null && Number.isNaN(ms(v))) out.push({ code: `invalid_timestamp:${k}`, severity: 'error' });
  if (ms(t.observedAt) > now.getTime() + futureSkewSeconds * 1000)
    out.push({ code: 'observed_in_future', severity: 'error' });
  if (ms(t.publishedAt) > now.getTime() + futureSkewSeconds * 1000)
    out.push({ code: 'published_in_future', severity: 'error' });
  if (ms(t.observedAt) > ms(t.publishedAt) + 300_000)
    out.push({ code: 'observed_after_published', severity: 'error' });
  if (ms(t.expiresAt) <= ms(t.observedAt)) out.push({ code: 'expiry_before_observation', severity: 'error' });
  return out;
}

function checkPoint(lng?: number, lat?: number): Issue[] {
  if (lng == null || lat == null) return [];
  return validateCoordinates(lat, lng).map(i => ({
    code: i.code,
    severity: 'error' as const,
    detail: i.detail,
  }));
}

export interface ObsOutcome {
  ok: boolean;
  issues: Issue[];
  normalized?: {
    type: ObsType;
    stationRef: string;
    value: number;
    unit: string;
    originalValue: number;
    originalUnit: string;
    basis: string;
    observedAt?: string;
    validFrom?: string;
    validTo?: string;
    publishedAt?: string;
    lng?: number;
    lat?: number;
  };
}

/** Validates one weather/hydrology observation. `bounds` come from the dataset definition; none are invented here. */
export function validateObservation(
  raw: unknown,
  ctx: { now: Date; bounds?: { min?: number; max?: number } | null; futureSkewSeconds?: number },
): ObsOutcome {
  const p = observationSchema.safeParse(raw);
  if (!p.success)
    return {
      ok: false,
      issues: p.error.issues.slice(0, 5).map(i => ({
        code: `schema:${i.path.join('.') || 'root'}`,
        severity: 'error' as const,
        detail: i.message.slice(0, 120),
      })),
    };
  const o = p.data,
    def = OBS_TYPES[o.type],
    issues: Issue[] = [];
  if (!(def.basisAllowed as readonly string[]).includes(o.basis))
    issues.push({
      code: 'basis_not_allowed_for_type',
      severity: 'error',
      detail: `${o.type} cannot be ${o.basis}`,
    });
  if (o.basis === 'forecast') {
    if (!o.validFrom || !o.validTo) issues.push({ code: 'forecast_missing_validity', severity: 'error' });
  } else if (!o.observedAt) issues.push({ code: 'observation_missing_time', severity: 'error' }); // never fabricated
  issues.push(
    ...checkTimes({ observedAt: o.observedAt, publishedAt: o.publishedAt }, ctx.now, ctx.futureSkewSeconds),
  );
  issues.push(...checkPoint(o.lng, o.lat));
  const n = normalizeValue(o.type, o.value, o.unit);
  if ('error' in n) {
    issues.push({ code: n.error, severity: 'error', detail: o.unit });
    return { ok: false, issues };
  }
  if (def.nonNegative && n.value < 0) issues.push({ code: 'impossible_negative_value', severity: 'error' });
  if (o.type === 'temperature_observation' && (n.value < -90 || n.value > 60))
    issues.push({ code: 'outside_earth_surface_extremes', severity: 'error' });
  if (ctx.bounds?.min != null && n.value < ctx.bounds.min)
    issues.push({ code: 'below_dataset_bound', severity: 'error' });
  if (ctx.bounds?.max != null && n.value > ctx.bounds.max)
    issues.push({ code: 'above_dataset_bound', severity: 'error' });
  if (!ctx.bounds) issues.push({ code: 'no_dataset_bounds_defined', severity: 'info' });
  const ok = errorsOf(issues).length === 0;
  return {
    ok,
    issues,
    normalized: ok
      ? {
          type: o.type,
          stationRef: o.stationRef,
          value: n.value,
          unit: n.unit,
          originalValue: o.value,
          originalUnit: o.unit,
          basis: o.basis,
          observedAt: o.observedAt,
          validFrom: o.validFrom,
          validTo: o.validTo,
          publishedAt: o.publishedAt,
          lng: o.lng,
          lat: o.lat,
        }
      : undefined,
  };
}

/** Same station + time + type but different value => both are kept and flagged `conflicting`; neither silently wins. */
export function isConflict(
  existing: { value: number } | null,
  incoming: { value: number },
  tolerance = 0,
): boolean {
  return !!existing && Math.abs(existing.value - incoming.value) > tolerance;
}

export const stableHash = (v: unknown): string =>
  createHash('sha256')
    .update(JSON.stringify(sortKeys(v)))
    .digest('hex');
function sortKeys(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v as Record<string, unknown>)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, x]) => [k, sortKeys(x)]),
    );
  return v;
}
/** Structural fingerprint (key names + value types) for schema-change detection. */
export function schemaFingerprint(sample: unknown): string {
  const shape = (v: unknown): unknown =>
    Array.isArray(v)
      ? [v.length ? shape(v[0]) : 'empty']
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([k, x]) => [k, shape(x)]),
          )
        : v === null
          ? 'null'
          : typeof v;
  return createHash('sha256')
    .update(JSON.stringify(shape(sample)))
    .digest('hex')
    .slice(0, 16);
}
export function isStale(
  expiresAt: string | null | undefined,
  observedAt: string | null | undefined,
  windowSeconds: number | null | undefined,
  now: Date,
): 'stale' | 'current' | 'unknown' {
  if (expiresAt) return Date.parse(expiresAt) < now.getTime() ? 'stale' : 'current';
  if (observedAt && windowSeconds)
    return now.getTime() - Date.parse(observedAt) > windowSeconds * 1000 ? 'stale' : 'current';
  return 'unknown';
}
