import { describe, it, expect } from 'vitest';
import { parseHydroLine, RAIN_REVIEW_MM } from '../../src/backend/ingest/hydro';

// SYNTHETIC rows in the published column layout. Station names, codes and values are invented for tests.
const RAIN_H =
  'SlNo,Station,Agency,State LGD Code,State,District LGD Code,District,Tehsil,Block,Village,River,Basin,Tributary,Subtributary,SubSubtributary,Local River,Latitude,Longitude,Data Acquisition Time,Telemetry Hourly Rainfall (mm)'.split(
    ',',
  );
const RWL_H =
  'SlNo,Station,Agency,State LGD Code,State,District LGD Code,District,Tehsil,Block,Village,River,Basin,Tributary,Subtributary,SubSubtributary,Local River,Latitude,Longitude,Is_DischargeDataAvailable,RL_of_zeroGauge,MeanSeaLevel,Data Acquisition Time,River Water Level Telemetry Hourly (meter)'.split(
    ',',
  );
const NOW = new Date('2026-12-15T06:00:00Z');
const rain = (over: Partial<Record<string, string>> = {}) => {
  const b: Record<string, string> = {
    SlNo: '1',
    Station: 'Test Gauge ',
    Agency: 'TEST',
    'State LGD Code': '33',
    State: 'Tamil Nadu',
    'District LGD Code': '999',
    District: 'Testdistrict',
    Tehsil: '-',
    Block: '-',
    Village: '-',
    River: '-',
    Basin: '-',
    Tributary: '-',
    Subtributary: '-',
    SubSubtributary: '-',
    'Local River': '-',
    Latitude: '13.0',
    Longitude: '80.2',
    'Data Acquisition Time': '21-02-2026 16:00',
    'Telemetry Hourly Rainfall (mm)': '10.5',
    ...over,
  };
  return RAIN_H.map(h => b[h]).join(',');
};

describe('NWDP telemetry line parser', () => {
  it('keeps the published wall-clock time verbatim (no timezone conversion) and trims the station identity', () => {
    const p = parseHydroLine('rainfall_mm', RAIN_H, rain(), NOW);
    expect(p.ok).toBe(true);
    if (p.ok !== true) return;
    expect(p.row.observedLocal).toBe('2026-02-21T16:00:00');
    expect(p.row.station).toBe('Test Gauge');
    expect(p.row.stationKey).toBe('test gauge|999');
    expect(p.row.tehsil).toBeNull();
    expect(p.row.river).toBeNull(); // "-" is a missing-value marker, not a value
    expect(p.row.value).toBe(10.5);
    expect(p.row.flags).toEqual([]);
  });
  it.each([
    ['column count', 'a,b,c', 'column_count_mismatch'],
    [
      'calendar-impossible date',
      rain({ 'Data Acquisition Time': '31-02-2026 10:00' }),
      'timestamp_not_a_calendar_time',
    ],
    ['hour 24', rain({ 'Data Acquisition Time': '01-02-2026 24:00' }), 'timestamp_not_a_calendar_time'],
    [
      'ISO format instead of the published one',
      rain({ 'Data Acquisition Time': '2026-02-21 16:00' }),
      'timestamp_format',
    ],
    [
      'later than retrieval plus the maximum UTC offset',
      rain({ 'Data Acquisition Time': '16-12-2026 00:00' }),
      'observed_after_retrieval',
    ],
    ['latitude out of range', rain({ Latitude: '130' }), 'coordinates_out_of_range'],
    ['missing coordinates', rain({ Latitude: '', Longitude: '' }), 'coordinates_missing'],
    ['null island', rain({ Latitude: '0', Longitude: '0' }), 'coordinates_null_island'],
    ['non-numeric value', rain({ 'Telemetry Hourly Rainfall (mm)': 'n/a' }), 'value_not_numeric'],
    ['empty value is MISSING, never zero', rain({ 'Telemetry Hourly Rainfall (mm)': '' }), 'value_missing'],
    ['negative rainfall', rain({ 'Telemetry Hourly Rainfall (mm)': '-1' }), 'impossible_negative_rainfall'],
    ['no district code', rain({ 'District LGD Code': '-' }), 'missing_district_lgd_code'],
    ['no station name', rain({ Station: '  ' }), 'missing_station'],
  ])('rejects: %s', (_n, line, reason) => {
    const p = parseHydroLine('rainfall_mm', RAIN_H, line, NOW);
    expect(p.ok).toBe(false);
    if (p.ok === false) expect(p.reasons).toContain(reason);
  });
  it('a timestamp within +14 h of retrieval is accepted (the timezone is unknown, so only the impossible is rejected)', () => {
    expect(
      parseHydroLine('rainfall_mm', RAIN_H, rain({ 'Data Acquisition Time': '15-12-2026 19:00' }), NOW).ok,
    ).toBe(true);
  });
  it('flags, but does not reject or alter, off-the-hour timestamps and implausible readings', () => {
    const a = parseHydroLine(
      'rainfall_mm',
      RAIN_H,
      rain({ 'Data Acquisition Time': '21-02-2026 16:30' }),
      NOW,
    );
    expect(a.ok && a.row.flags).toEqual(['timestamp_not_on_the_hour']);
    const b = parseHydroLine(
      'rainfall_mm',
      RAIN_H,
      rain({ 'Telemetry Hourly Rainfall (mm)': String(RAIN_REVIEW_MM + 1) }),
      NOW,
    );
    expect(b.ok && b.row.flags).toEqual(['implausible_rainfall_needs_review']);
    expect(b.ok && b.row.value).toBe(RAIN_REVIEW_MM + 1); // value untouched
  });
  it('river rows carry the gauge fields exactly as published, without interpreting the datum', () => {
    const b: Record<string, string> = {
      ...Object.fromEntries(RWL_H.map(h => [h, '-'])),
      SlNo: '1',
      Station: 'Test Bridge',
      'District LGD Code': '999',
      'State LGD Code': '33',
      Latitude: '9.4',
      Longitude: '78.3',
      Is_DischargeDataAvailable: 'No',
      RL_of_zeroGauge: '0',
      MeanSeaLevel: '30.43',
      'Data Acquisition Time': '01-01-2026 00:00',
      'River Water Level Telemetry Hourly (meter)': '30.43',
    };
    const p = parseHydroLine('river_water_level_m', RWL_H, RWL_H.map(h => b[h]).join(','), NOW);
    expect(p.ok && p.row.gauge).toEqual({
      isDischargeDataAvailable: 'No',
      rlOfZeroGauge: '0',
      meanSeaLevel: '30.43',
    });
  });
});
