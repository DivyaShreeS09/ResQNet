import { describe, expect, it } from 'vitest';
import { keys } from '../../scripts/i18n-keys.mjs';
import ta from '../../src/lib/ta';

const slots = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort().join();
describe('Tamil interface', () => {
  it('has a translation for every wording the interface can show', () => { const all = keys() as string[]; expect(all.length).toBeGreaterThan(900); expect(all.filter(k => !ta[k])).toEqual([]); });
  it('keeps every value slot, so no number or name is dropped', () => { expect(Object.keys(ta).filter(k => slots(k) !== slots(ta[k]))).toEqual([]); });
  it('keeps the emergency number wherever the English gives it', () => { expect(Object.keys(ta).filter(k => k.includes('112') && !ta[k].includes('112'))).toEqual([]); });
});
