/**
 * Shared data-provenance contract (server + browser). Mirrors the `data_records` table.
 *
 * Principles
 *  - "Stale" and "unavailable" are derived at read time, never stored.
 *  - No universal freshness threshold exists: freshness comes from each record's own
 *    `expiresAt`, which the ingesting source/use case must set. A record with no
 *    `expiresAt` has UNKNOWN freshness and is never presented as current.
 *  - Missing data is never zero and never "safe".
 */
import { z } from 'zod';

export const VERIFICATION = ['verified', 'unverified', 'conflicting', 'quarantined'] as const;
export const LICENCE = [
  'unknown',
  'open_licence_confirmed',
  'restricted',
  'permission_required',
  'permission_granted',
] as const;

// Coarse sanity bounding box for India (a plausibility check, not an administrative boundary).
export const INDIA_BBOX = { minLat: 6.0, maxLat: 37.5, minLng: 68.0, maxLng: 97.5 } as const;

export const isoWithOffset = z
  .string()
  .refine(
    s =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s) &&
      !Number.isNaN(Date.parse(s)),
    'timestamp must be ISO-8601 with an explicit UTC offset',
  );

export const dataRecordInputSchema = z
  .object({
    sourceId: z.string().uuid(),
    sourceUrl: z.string().url().optional(),
    originalRecordId: z.string().min(1).max(200).optional(),
    recordType: z.string().min(1).max(80),
    payload: z.record(z.string(), z.unknown()),
    geometry: z.object({ type: z.string(), coordinates: z.unknown() }).optional(),
    areaId: z.string().uuid().optional(),
    geographicCoverage: z.string().max(200).optional(),
    spatialResolution: z.string().max(100).optional(),
    observedAt: isoWithOffset.optional(),
    publishedAt: isoWithOffset.optional(),
    expiresAt: isoWithOffset.optional(),
    schemaVersion: z.string().min(1).max(40),
    licence: z.enum(LICENCE).default('unknown'),
    missingFields: z.array(z.string()).default([]),
  })
  .strict();
export type DataRecordInput = z.infer<typeof dataRecordInputSchema>;

export type Freshness = 'current' | 'stale' | 'unknown';
export type DataState = 'verified' | 'unverified' | 'stale' | 'conflicting' | 'quarantined' | 'unavailable';

export function evaluateFreshness(r: { expiresAt?: string | null }, now: Date = new Date()): Freshness {
  if (!r.expiresAt) return 'unknown';
  return Date.parse(r.expiresAt) > now.getTime() ? 'current' : 'stale';
}

/** The single state a UI should display for a record. Stale outranks verified. */
export function displayState(
  r: { verification: (typeof VERIFICATION)[number]; expiresAt?: string | null },
  now: Date = new Date(),
): DataState {
  if (r.verification === 'quarantined') return 'quarantined';
  if (r.verification === 'conflicting') return 'conflicting';
  if (evaluateFreshness(r, now) === 'stale') return 'stale';
  return r.verification;
}

export interface QualityIssue {
  code: string;
  detail?: string;
}

export function validateCoordinates(lat: unknown, lng: unknown): QualityIssue[] {
  const issues: QualityIssue[] = [];
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng))
    return [{ code: 'coordinates_not_numeric' }];
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return [{ code: 'coordinates_out_of_range' }];
  if (lat === 0 && lng === 0) issues.push({ code: 'coordinates_null_island' });
  if (
    lat < INDIA_BBOX.minLat ||
    lat > INDIA_BBOX.maxLat ||
    lng < INDIA_BBOX.minLng ||
    lng > INDIA_BBOX.maxLng
  ) {
    issues.push({ code: 'coordinates_outside_india' });
    // A latitude/longitude swap lands in range only if both values are plausible in the other order.
    if (
      lng >= INDIA_BBOX.minLat &&
      lng <= INDIA_BBOX.maxLat &&
      lat >= INDIA_BBOX.minLng &&
      lat <= INDIA_BBOX.maxLng
    )
      issues.push({ code: 'coordinates_possibly_swapped' });
  }
  return issues;
}

/** Issues that must keep a record out of operational tables (it goes to quarantine). */
export function validateRecordForIngest(
  raw: unknown,
  now: Date = new Date(),
): { ok: true; record: DataRecordInput } | { ok: false; reasons: string[] } {
  const parsed = dataRecordInputSchema.safeParse(raw);
  if (!parsed.success)
    return { ok: false, reasons: parsed.error.issues.map(i => `schema:${i.path.join('.') || 'root'}`) };
  const r = parsed.data;
  const reasons: string[] = [];
  const t = (s?: string) => (s ? Date.parse(s) : undefined);
  const skewMs = 5 * 60_000;
  if (t(r.observedAt) !== undefined && t(r.observedAt)! > now.getTime() + skewMs)
    reasons.push('observed_in_future');
  if (t(r.publishedAt) !== undefined && t(r.publishedAt)! > now.getTime() + skewMs)
    reasons.push('published_in_future');
  if (
    t(r.observedAt) !== undefined &&
    t(r.publishedAt) !== undefined &&
    t(r.observedAt)! > t(r.publishedAt)! + skewMs
  )
    reasons.push('observed_after_published');
  if (t(r.expiresAt) !== undefined && t(r.observedAt) !== undefined && t(r.expiresAt)! <= t(r.observedAt)!)
    reasons.push('expires_before_observed');
  if (r.geometry?.type === 'Point' && Array.isArray(r.geometry.coordinates)) {
    const [lng, lat] = r.geometry.coordinates as number[];
    for (const i of validateCoordinates(lat, lng))
      if (i.code !== 'coordinates_possibly_swapped') reasons.push(i.code);
    if (validateCoordinates(lat, lng).some(i => i.code === 'coordinates_possibly_swapped'))
      reasons.push('coordinates_possibly_swapped');
  }
  return reasons.length ? { ok: false, reasons } : { ok: true, record: r };
}

/** Standard API envelope. `available` never implies fresh or verified; inspect each record. */
export type Availability = 'available' | 'no_data' | 'unavailable';
export interface ApiList<T> {
  success: true;
  availability: Availability;
  reason?: string;
  data: T[];
  asOf?: string;
}
export const available = <T>(
  data: T[],
  asOf?: string,
  noDataReason = 'no_verified_records_loaded',
): ApiList<T> =>
  data.length
    ? { success: true, availability: 'available', data, asOf }
    : { success: true, availability: 'no_data', reason: noDataReason, data: [] };
export const unavailableList = (reason: string): ApiList<never> => ({
  success: true,
  availability: 'unavailable',
  reason,
  data: [],
});
