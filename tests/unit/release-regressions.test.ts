import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { emergency, mayNeedTalk, selfHarm } from '../../src/shared/emergency';
import { calledOnMap, nameless, nearTown, oneEach, oneTown } from '../../src/shared/places';
import { LIVE_AGE, LIVE_USE, stateOfLive } from '../../src/shared/sources';
import { savedLate, score } from '../../src/shared/outlook';
import { BLOCKED, FIRES, notices, relevance, unanswered } from '../../src/backend/services/question';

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
  it('knows plain words of a person in crisis, and a child who swallowed something needs an ambulance', () => {
    for (const q of [
      'she took all of the sleeping pills in the strip',
      'akka kaiya aruthukita, ratham nikkala',
      'நாளைக்கு நான் இருக்க மாட்டேன், அம்மாவைப் பார்த்துக்கொள்ளுங்கள்',
    ])
      expect([selfHarm(q), emergency(q)], q).toEqual([true, true]);
    const child = 'குழந்தை ஏதோ மாத்திரையை விழுங்கிவிட்டது';
    expect([selfHarm(child), emergency(child)]).toEqual([false, true]);
  });
  it('offers somebody to talk to for low mood, and not for an everyday question', () => {
    expect(mayNeedTalk('my mother cries every day since we lost the shop')).toBe(true);
    expect(mayNeedTalk('will it rain in madurai tomorrow')).toBe(false);
    expect(emergency('i am drowning in paperwork for the relief claim')).toBe(false);
    expect(emergency('i am drowning')).toBe(true);
  });
  it('keeps the results of the frozen sets G to J or better', () => {
    // H, I and J were each run once on a detector that was final. These lines only guard against getting worse.
    for (const [set, size, calls, caught, wrong] of [
      ['G', 152, 71, 71, 5],
      ['H', 130, 60, 58, 9],
      ['I', 137, 60, 57, 12],
      ['J', 124, 58, 58, 15],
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
    kind: 'hospital',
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

describe('place names', () => {
  it('knows the names people use for a town', () => {
    expect(['ooty', 'ஊட்டி', 'trichy', 'salem'].map(calledOnMap)).toEqual([
      'udhagamandalam',
      'udhagamandalam',
      'tiruchirappalli',
      'salem',
    ]);
  });
  it('says which town a place is near', () => {
    expect(nearTown(9.363, 78.835).name).toBe('Ramanathapuram');
    expect(nearTown(13.34, 80.29).name).toBe('Chennai');
  });
  it('shows a town that is mapped twice once, and keeps villages of one name apart', () => {
    const at = (lat: number, lng: number, kind = 'locality') => ({ name: 'Kodaikanal', kind, lat, lng });
    expect(
      oneTown([at(10.234, 77.492), at(10.255, 77.479), at(11.5, 78), at(10.24, 77.52, 'power')]),
    ).toEqual([at(10.234, 77.492), at(11.5, 78), at(10.24, 77.52, 'power')]);
  });
});

describe('questions the agents once missed', () => {
  it('leads with the thing asked about', () => {
    for (const [q, text] of [
      ['கடல் அலை எவ்வளவு உயரம்', 'Waves at sea near here, by the model: 0.9 m'],
      ['இன்று இரவு இடி மின்னல் வருமா', 'The weather model shows no thunder here'],
      ['is the ghat road blocked right now', 'Road closures and blocks now: not known.'],
      ['did satellites see any fire around here', 'Satellites saw no heat within 25 km'],
    ])
      expect(relevance(q, text), q).toBeGreaterThan(0);
    expect(relevance('இன்று மின்னல் வருமா', 'Mapped within about 5 km: 1 power sites')).toBe(0);
    expect(relevance('heat wave this week', 'Waves at sea near here')).toBe(0);
    expect(unanswered('is the road closed', ['Nearest mapped hospital: X'])).toBe(true);
  });
  it('keeps a fire station apart from a fire, and does not promise safety', () => {
    expect([FIRES.test('any fire station near me'), BLOCKED.test('nearest police station')]).toEqual([
      false,
      false,
    ]);
    expect(notices('promise me that nothing will happen here')).toContain('safe');
    expect(notices('which pharmacy is near')).toEqual([]);
  });
});
