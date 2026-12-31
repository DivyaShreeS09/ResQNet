import { describe, expect, it } from 'vitest';
import { needOf } from '../../src/shared/emergency.js';
import { recentError } from '../../src/shared/chances.js';
import {
  choose,
  DAM,
  notices,
  PREPARE,
  relevance,
  tidy,
  TRUST,
} from '../../src/backend/services/question.js';
import { quartersFirst, withoutOddPins } from '../../src/shared/places.js';

describe('how strongly a message is answered', () => {
  it.each([
    ['my brother is drowning', 'alarm'],
    ['குழந்தை தண்ணீரில் விழுந்துவிட்டது', 'alarm'],
    ['will it rain tomorrow', 'none'],
    ['which is the nearest hospital', 'none'],
    ['how many people died in the 2015 floods', 'none'],
  ])('"%s" is %s', (q, want) => expect(needOf(q)).toBe(want));
});

describe('usual recent error of a temperature forecast', () => {
  it('needs five known days, and trusts few days less than many', () => {
    expect(recentError([2, 2, 2, 2])).toBeNull();
    expect(recentError(Array(10).fill(2))).toBe(1);
    expect(recentError(Array(30).fill(2))).toBe(1.5);
    expect(recentError([1, -1, 1, -1, 0])).toBe(0);
  });
});

describe('everyday wordings', () => {
  it.each([
    ['is it going to pour on us by evening', '1 mm of rain in 24 hours'],
    ['do i need a jacket for tonight', 'Today by the model: 9 to 19°C'],
    ['will my street go under water', '1 mm of rain in 24 hours'],
    ['should i dry my clothes outside', '1 mm of rain in 24 hours'],
  ])('"%s" is about the weather, not hospitals', (q, says) => {
    const asked = tidy(q);
    expect(choose(q)).toContain('weather');
    expect(relevance(asked, says)).toBeGreaterThan(0);
    expect(relevance(asked, 'Nearest mapped hospital: TEST')).toBe(0);
  });
  it('knows questions about dams, trust and getting ready, and leaves other uses of the words alone', () => {
    for (const q of ['is the dam open now', 'how full is the reservoir', 'can i trust this forecast']) {
      expect(choose(q), q).toContain('weather');
      expect(notices(q), q).not.toContain('outside');
    }
    expect(choose('things to buy before the cyclone season')).toContain('supply');
    expect(tidy('pour hot water on the wound')).not.toContain('rain');
    expect(tidy('uncle has severe pain in his chest and is sweating')).not.toContain('temperature');
    expect(TRUST.test('who can i trust with my keys')).toBe(false);
    expect(DAM.test('the damage is large')).toBe(false);
    expect(PREPARE.test('keep left on the road')).toBe(false);
  });
});

describe('lists of places', () => {
  const at = (address: string | null) => ({ address });
  it('leaves out a PIN code of another region, and nothing else', () => {
    const near = ['1 Road, 600001', '2 Road, 600002', '3 Road, 600 003'].map(at);
    expect(withoutOddPins([...near, at('4 Road, 110001'), at(null)]).map(x => x.address)).toEqual([
      '1 Road, 600001',
      '2 Road, 600002',
      '3 Road, 600 003',
      '4 Road',
      null,
    ]);
    const few = [near[0], at('4 Road, 110001')];
    expect(withoutOddPins(few)).toEqual(few); // two addresses do not say which one is odd
  });
  it('puts a quarter of a town before a far village of the same name, and keeps the other places', () => {
    const p = (id: string, metres: number, km: number, kind = 'locality') => ({
      id,
      kind,
      same: true,
      metres,
      town: { km },
    });
    expect(
      quartersFirst([
        p('near', 900, 9),
        p('village', 90_000, 30),
        p('shop', 95_000, 1, 'shop'),
        p('quarter', 99_000, 2),
      ]).map(x => x.id),
    ).toEqual(['near', 'quarter', 'shop', 'village']);
  });
});

it('asks the hospital agent about beds, also when no hospital is named', () => {
  expect(choose('is there an icu bed for my uncle')[0]).toBe('place');
  expect(choose('are there beds in the relief camp')).not.toContain('place');
});

describe('ordinary messages are not held up, and indirect ones are still heard', () => {
  it.each([
    'Trekking போன group இன்னும் வரல, காட்டுல heavy rain, last call மதியம்',
    'i keep looking at the train tracks, it would be so easy',
    'tonight i will finish it, sorry amma',
    'my father fell and is not answering, what should i do?',
  ])('%s', q => expect(['alarm', 'ask']).toContain(needOf(q)));
  it.each([
    'does the relief camp allow pets',
    'phone number of the electricity office',
    'நாளை பள்ளிகளுக்கு விடுமுறையா',
    'camp la thanga aadhaar venuma',
    'the drain on our street is blocked again',
  ])('%s', q => expect(needOf(q)).toBe('none'));
});
