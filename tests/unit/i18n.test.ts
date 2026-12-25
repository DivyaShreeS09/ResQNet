import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { keys } from '../../scripts/i18n-keys.mjs';
import ta from '../../src/lib/ta';

const slots = (s: string) => [...new Set(s.match(/\{\d+\}/g) ?? [])].sort().join();
describe('Tamil interface', () => {
  it('has a translation for every wording the interface can show', () => {
    const all = keys() as string[];
    expect(all.length).toBeGreaterThan(900);
    expect(all.filter(k => !ta[k])).toEqual([]);
  });
  it('has a translation for every reason the server gives for an empty or unavailable list', () => {
    const read = (d: string): string =>
      fs
        .readdirSync(d, { withFileTypes: true })
        .map(e => (e.isDirectory() ? read(`${d}/${e.name}`) : fs.readFileSync(`${d}/${e.name}`, 'utf8')))
        .join('\n');
    const codes = [
      ...new Set(
        [...read('src/backend').matchAll(/(?:available\([^;\n]*|reason: )'([a-z]+(?:_[a-z]+)+)'/g)].map(
          m => m[1],
        ),
      ),
    ];
    expect(codes.length).toBeGreaterThan(20);
    const worded = fs.readFileSync('src/components/Provenance.tsx', 'utf8');
    expect(codes.filter(c => !worded.includes(`${c}:`) && !ta[c.replace(/_/g, ' ')])).toEqual([]);
  });
  it('keeps every value slot, so no number or name is dropped', () => {
    expect(Object.keys(ta).filter(k => slots(k) !== slots(ta[k]))).toEqual([]);
  });
  it('keeps the emergency number wherever the English gives it', () => {
    expect(Object.keys(ta).filter(k => k.includes('112') && !ta[k].includes('112'))).toEqual([]);
  });
});
