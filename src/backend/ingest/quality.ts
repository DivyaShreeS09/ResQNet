import { createHash } from 'node:crypto';
import { OBS_TYPES, normalizeValue, observationSchema, type ObsType } from './records.js';
import { validateCoordinates } from '../../shared/provenance.js';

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

export function checkPoint(lng?: number, lat?: number): Issue[] {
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
