import { describe, expect, it } from 'vitest';
import {
  outlook,
  placeUrl,
  rainLevel,
  riverLevel,
  SKILL,
  type PlaceForecast,
} from '../../src/shared/outlook';

const time = ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27', '2026-12-28'];
const make = (rain: (number | null)[], more: object = {}) =>
  ({
    lat: 13,
    lng: 80,
    elevationM: 5,
    current: { time: '2026-12-26T09:00' },
    hourly: {
      time: ['2026-12-26T08:00', '2026-12-26T14:00'],
      temperature_2m: [45, 34],
      relative_humidity_2m: [10, 70],
      wind_speed_10m: [5, 12],
    },
    daily: {
      time,
      precipitation_sum: rain,
      temperature_2m_max: [50, 30, 31, 36, 33],
      wind_gusts_10m_max: [99, 20, 25, 70, 30],
      weather_code: [95, 0, 0, 95, 0],
      ...more,
    },
  }) as unknown as PlaceForecast;
describe('what may happen at a place', () => {
  it('looks only at today and later; days gone by count as rain already fallen', () => {
    const o = outlook(make([80, 10, 5, 40, 2]));
    expect(o.rain).toMatchObject({ day: '2026-12-27', value: 40, lead: 1, level: 1, before: 90, next3: 47 });
    expect(o.heat).toMatchObject({ day: '2026-12-27', value: 36, level: 0 });
    expect(o.heat!.feels!.at).toBe('2026-12-26T14:00');
    expect(o.wind!.level).toBe(1);
    expect(o.storm).toEqual({ day: '2026-12-27' });
  });
  it('never turns a missing value into "no danger"', () => {
    const o = outlook(
      make([null, null, null, null, null], {
        temperature_2m_max: [],
        wind_gusts_10m_max: [],
        weather_code: undefined,
      }),
    );
    expect([o.rain, o.heat, o.wind, o.storm]).toEqual([null, null, null, null]);
    expect(outlook(make([0, 0, 1, null, 3])).rain!.next3).toBeNull();
    expect(riverLevel('Unknown', 9999)).toBeNull();
  });
  it('uses the rain classes of the India Meteorological Department and rounds the place before it is sent away', () => {
    expect([34.9, 35, 64.5, 115.6].map(rainLevel)).toEqual([0, 1, 2, 3]);
    expect(placeUrl(13.08271, 80.27073)).toContain('latitude=13.1&longitude=80.25&');
  });
  it('shows no chance of rain while the test finds almost no skill', () => {
    // If this fails, the forecasts have become clearly better than the season average: then a chance may be shown.
    expect(Object.values(SKILL.rain).every(r => r.brierSkill < 0.1)).toBe(true);
    expect(SKILL.river.total.falseRises).toBeGreaterThan(SKILL.river.total.caught);
  });
});
