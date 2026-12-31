import { describe, expect, it } from 'vitest';
import { needOf } from '../../src/shared/emergency.js';
import { recentError } from '../../src/shared/chances.js';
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
