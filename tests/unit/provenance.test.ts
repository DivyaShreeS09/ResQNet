import { describe, it, expect } from 'vitest';
import {
  displayState,
  evaluateFreshness,
  validateCoordinates,
  validateRecordForIngest,
  available,
  unavailableList,
} from '../../src/shared/provenance';

const now = new Date('2026-12-10T10:00:00Z');
const base = {
  sourceId: '11111111-1111-4111-8111-111111111111',
  recordType: 'rainfall_observation',
  payload: { mm: 1.2 },
  schemaVersion: '1',
};

describe('freshness', () => {
  it('has no universal threshold: a record without expiresAt is unknown, never current', () => {
    expect(evaluateFreshness({}, now)).toBe('unknown');
    expect(evaluateFreshness({ expiresAt: null }, now)).toBe('unknown');
  });
  it('derives stale/current from the record own expiry', () => {
    expect(evaluateFreshness({ expiresAt: '2026-12-10T10:00:01Z' }, now)).toBe('current');
    expect(evaluateFreshness({ expiresAt: '2026-12-10T09:59:59Z' }, now)).toBe('stale');
  });
  it('stale outranks verified in what the UI displays', () => {
    expect(displayState({ verification: 'verified', expiresAt: '2026-12-10T09:00:00Z' }, now)).toBe('stale');
    expect(displayState({ verification: 'verified', expiresAt: '2026-12-10T11:00:00Z' }, now)).toBe(
      'verified',
    );
    expect(displayState({ verification: 'quarantined' }, now)).toBe('quarantined');
    expect(displayState({ verification: 'conflicting' }, now)).toBe('conflicting');
  });
});

describe('coordinates', () => {
  it('accepts a point in India', () => expect(validateCoordinates(13.08, 80.27)).toEqual([]));
  it('flags non-numeric, out of range, null island, outside India and swapped', () => {
    expect(validateCoordinates('13', 80)[0].code).toBe('coordinates_not_numeric');
    expect(validateCoordinates(95, 80)[0].code).toBe('coordinates_out_of_range');
    expect(validateCoordinates(0, 0).map(i => i.code)).toContain('coordinates_null_island');
    expect(validateCoordinates(51.5, -0.1).map(i => i.code)).toContain('coordinates_outside_india');
    expect(validateCoordinates(80.27, 13.08).map(i => i.code)).toEqual(
      expect.arrayContaining(['coordinates_outside_india', 'coordinates_possibly_swapped']),
    );
  });
});

describe('ingest validation (quarantine decision)', () => {
  it('accepts a well-formed record', () =>
    expect(validateRecordForIngest({ ...base, observedAt: '2026-12-10T09:50:00+05:30' }, now).ok).toBe(true));
  it('rejects timestamps without an explicit offset', () => {
    const r = validateRecordForIngest({ ...base, observedAt: '2026-12-10T09:50:00' }, now);
    expect(r.ok).toBe(false);
  });
  it('rejects future observations, observed-after-published and inverted expiry', () => {
    const f = validateRecordForIngest({ ...base, observedAt: '2026-12-10T12:00:00Z' }, now);
    expect(f.ok === false && f.reasons).toContain('observed_in_future');
    const p = validateRecordForIngest(
      { ...base, observedAt: '2026-12-10T09:00:00Z', publishedAt: '2026-12-10T08:00:00Z' },
      now,
    );
    expect(p.ok === false && p.reasons).toContain('observed_after_published');
    const e = validateRecordForIngest(
      { ...base, observedAt: '2026-12-10T09:00:00Z', expiresAt: '2026-12-10T08:00:00Z' },
      now,
    );
    expect(e.ok === false && e.reasons).toContain('expires_before_observed');
  });
  it('rejects invalid point geometry', () => {
    const r = validateRecordForIngest(
      { ...base, geometry: { type: 'Point', coordinates: [13.08, 80.27] } },
      now,
    ); // [lat,lng] swapped
    expect(r.ok === false && r.reasons).toContain('coordinates_possibly_swapped');
  });
  it('rejects unknown fields and missing required fields', () => {
    expect(validateRecordForIngest({ ...base, injected: 1 }, now).ok).toBe(false);
    expect(validateRecordForIngest({ recordType: 'x' }, now).ok).toBe(false);
  });
});

describe('API envelope', () => {
  it('never turns missing data into an empty-but-fine answer', () => {
    expect(available([], undefined, 'nothing').availability).toBe('no_data');
    expect(available([1]).availability).toBe('available');
    expect(unavailableList('db').availability).toBe('unavailable');
  });
});
