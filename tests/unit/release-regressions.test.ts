import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emergency, selfHarm } from '../../src/shared/emergency';
import { nameless, oneEach } from '../../src/shared/places';
import { LIVE_AGE, LIVE_USE, stateOfLive } from '../../src/shared/sources';
import { savedLate, score } from '../../src/shared/outlook';

describe('emergency recognition', () => {
  it('does not take a misspelt question about a hazard for a call for help', () => {
    for (const q of ['Is a cylone comming?', 'is a cyclone coming', 'Will it flood tomorrow?'])
      expect(emergency(q), q).toBeFalsy();
  });
  it('still takes these for calls for help', () => {
    for (const q of [
      'our boat turned over near the harbour',
      'water is entering my house',
      'my father is trapped',
      'cyclone, the roof fell on my mother',
    ])
      expect(emergency(q), q).toBeTruthy();
  });
  it('takes the two calls that set H missed for calls for help', () => {
    expect(emergency('i cannot do this any more, i have the tablets in my hand')).toBe(true);
    expect(emergency('water level hip varaikum vandhachu, thatha wheelchair la irukar')).toBe(true);
  });
  it('tells a person in crisis from a flood or a fire', () => {
    for (const q of [
      'i cannot do this any more, i have the tablets in my hand',
      'i want to end my life',
      'my friend says she wants to die',
      'எனக்கு வாழ பிடிக்கவில்லை',
      'enaku vazha pudikala',
    ])
      expect([selfHarm(q), emergency(q)], q).toEqual([true, true]);
    for (const q of [
      'water is entering my house',
      'my father is trapped',
      'i cannot take this heat any more',
      'where can i get my tablets after the flood',
      'suicide prevention helpline awareness class',
      'இந்த வெயில்ல செத்துடுவேன் போல, எப்ப மழை வரும்',
      'Phone இல்லாம செத்துடுவேன், screen repair shop எங்க?',
    ])
      expect(selfHarm(q), q).toBe(false);
  });
  it('keeps the results of the frozen sets G, H and I or better', () => {
    // H and I were each run once on a detector that was final. These lines only guard against getting worse.
    for (const [set, size, calls, caught, wrong] of [
      ['G', 152, 71, 71, 5],
      ['H', 130, 60, 58, 9],
      ['I', 137, 60, 57, 12],
    ] as const) {
      const rows: { q: string; emergency: boolean }[] = JSON.parse(
        fs.readFileSync(`tests/evaluation/emergency-holdout-${set}.json`, 'utf8'),
      ).items;
      expect(rows).toHaveLength(size);
      expect(rows.filter(r => r.emergency)).toHaveLength(calls);
      expect(rows.filter(r => r.emergency && emergency(r.q)).length).toBeGreaterThanOrEqual(caught);
      expect(rows.filter(r => !r.emergency && emergency(r.q)).length).toBeLessThanOrEqual(wrong);
    }
  });
});

describe('state of a source', () => {
  const now = Date.parse('2026-12-31T12:00:00Z'),
    at = '2026-12-31T11:50:00Z',
    s = (x: object) =>
      stateOfLive({ lastError: null, lastAttemptAt: at, lastSuccessAt: at, everyMin: 30, ...x }, now);
  it('calls a source working only when it answered this server recently', () => {
    expect(s({})).toBe('working');
    expect(s({ lastAttemptAt: null })).toBe('copy');
    expect(s({ lastAttemptAt: null, lastSuccessAt: null })).toBe('idle');
    expect(s({ lastSuccessAt: '2026-12-31T06:00:00Z' })).toBe('old');
    expect(s({ lastError: 'timeout' })).toBe('failed');
  });
  it('says for every source how old its data are', () => {
    expect(Object.keys(LIVE_AGE).sort()).toEqual(Object.keys(LIVE_USE).sort());
  });
});

describe('forecasts that may be scored', () => {
  const row = (issuedAt: string, seenRainMm: number | null) =>
    ({
      issuedAt,
      issuedOn: issuedAt.slice(0, 10),
      validOn: '2026-12-31',
      station: 'x',
      rainMm: 70,
      maxC: null,
      rainChance: 0.3,
      seenRainMm,
      seenAreaRainMm: null,
      seenMaxC: null,
    }) as any;
  it('leaves out a rain forecast saved after its day began, and one without a measurement', () => {
    expect(savedLate(row('2026-12-30T02:59:00Z', 80))).toBe(false);
    expect(savedLate(row('2026-12-30T03:01:00Z', 80))).toBe(true);
    const r = score([
      row('2026-12-30T02:00:00Z', 80),
      row('2026-12-30T09:00:00Z', 80),
      row('2026-12-29T02:00:00Z', null),
    ]);
    expect(r.rain).toMatchObject({ n: 1, hit: 1, miss: 0, false: 0 });
    expect(r.chance.enough).toBe(false);
  });
});

describe('hospital list', () => {
  const h = (name: string, lat: number, phone: string | null = null) => ({
    name,
    lat,
    lng: 78,
    phone,
    address: null,
    care: null,
  });
  it('shows a hospital drawn twice once, and keeps the entry with a phone number', () => {
    const r = oneEach([
      h('GV Jayam Hospital', 11),
      h('G.V. Jayam Hospital', 11.0004, '1'),
      h('Apollo Hospital', 11),
      h('Apollo Hospital', 11.03),
    ]);
    expect(r).toHaveLength(3);
    expect(r[0].phone).toBe('1');
    expect(nameless('Hospital')).toBe(true);
    expect(nameless('Government Hospital')).toBe(false);
  });
});
