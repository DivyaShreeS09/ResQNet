import { describe, expect, it } from 'vitest';
import {
  fireChance,
  heatC,
  RAIN_LEADS,
  rainChance,
  STORM_LEADS,
  stormChance,
} from '../../src/shared/chances';
import {
  covers,
  outlook,
  score,
  placeUrl,
  rainLevel,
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
const rain = (issuedAt: string) => ({
  rainMm: 70,
  maxC: null,
  seenRainMm: 80,
  seenAreaRainMm: null,
  seenMaxC: null,
  validOn: '2026-12-27',
  issuedAt,
});
describe('the forecast record', () => {
  it('does not score rain that was saved after its rain day had begun', () => {
    expect(score([rain('2026-12-26T02:59:00Z')]).rain).toMatchObject({ n: 1, hit: 1 });
    expect(score([rain('2026-12-26T10:14:00Z')]).rain.n).toBe(0);
  });
});
const NINE = new Date('2026-12-26T03:30:00Z'); // 09:00 in India
describe('whether a forecast still covers the present', () => {
  const f = {
    current: { time: '2026-12-26T09:00' },
    hourly: { time: ['2026-12-26T00:00', '2026-12-28T23:00'] },
    daily: { time: ['2026-12-26', '2026-12-28'] },
  };
  it('goes by the times inside the forecast, not by when it was fetched', () => {
    expect(covers(f, NINE)).toBe(true);
    expect(covers(f, new Date('2026-12-26T09:30:00Z'))).toBe(true); // 15:00, six hours on
    expect(covers(f, new Date('2026-12-26T09:31:00Z'))).toBe(false);
    expect(covers({ ...f, daily: { time: ['2026-12-25'] } }, NINE)).toBe(false);
    expect(covers({ ...f, hourly: { time: ['2026-12-26T08:00'] } }, NINE)).toBe(false);
  });
});
describe('what may happen at a place', () => {
  it('counts days from the clock in India, and says nothing once a forecast has run out', () => {
    const f = make([80, 10, 5, 40, 2]);
    expect(outlook(f, new Date('2026-12-26T19:00:00Z')).today).toBe('2026-12-27');
    const gone = outlook(f, new Date('2027-01-02T00:00:00Z'));
    expect([gone.rain, gone.heat, gone.wind]).toEqual([null, null, null]);
  });
  it('looks only at today and later; days gone by count as rain already fallen', () => {
    const o = outlook(make([80, 10, 5, 40, 2]), NINE);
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
      NINE,
    );
    expect([o.rain, o.heat, o.wind, o.storm]).toEqual([null, null, null, null]);
    expect(outlook(make([0, 0, 1, null, 3]), NINE).rain!.next3).toBeNull();
  });
  it('uses the rain classes of the India Meteorological Department and rounds the place before it is sent away', () => {
    expect([34.9, 35, 64.5, 115.6].map(rainLevel)).toEqual([0, 1, 2, 3]);
    expect(placeUrl(13.08271, 80.27073)).toContain('latitude=13.1&longitude=80.25&');
  });
  it('gives a chance only for days on which the test beat the season average for certain', () => {
    for (const k of RAIN_LEADS) expect(SKILL.rain[k as 1].brierSkill90[0]).toBeGreaterThan(0);
    for (const k of STORM_LEADS) expect(SKILL.storm[k as 1].brierSkill90[0]).toBeGreaterThan(0);
    for (const h of Object.values(SKILL.heat)) expect(h.skill90[0]).toBeGreaterThan(0);
    expect(SKILL.fire.brierSkill90[0]).toBeGreaterThan(0);
    expect([rainChance(5, 90, '2026-11-20'), stormChance(2, 5, 900, '2026-05-02')]).toEqual([null, null]);
    expect(SKILL.river.events.fp).toBeGreaterThan(SKILL.river.events.tp);
  });
  it('raises the chance with more rain and gives none when an input is missing', () => {
    expect(rainChance(1, 120, '2026-11-20')!).toBeGreaterThan(5 * rainChance(1, 10, '2026-11-20')!);
    expect(heatC('IN020040900', 1, 36, null, '2026-05-02')).toBeNull();
    expect(heatC('IN020040900', 1, 36, { day: '2026-04-30', maxC: 38 }, '2026-05-02')).toBeGreaterThan(35);
    const w = {
      rain: Array(30).fill(0),
      humidity: Array(7).fill(20),
      maxC: Array(7).fill(36),
      windKmh: Array(7).fill(15),
    };
    const dry = fireChance(2, '2026-03-10', w, { week: 40, yesterday: 9 })!;
    expect(dry).toBeGreaterThan(
      fireChance(2, '2026-10-10', { ...w, rain: Array(30).fill(9) }, { week: 0, yesterday: 0 })!,
    );
    expect(fireChance(2, '2026-03-10', { ...w, rain: [1] }, { week: 0, yesterday: 0 })).toBeNull();
  });
});
