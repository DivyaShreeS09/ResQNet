import fs from 'node:fs';
import { expect, it } from 'vitest';
import { classOf } from '../../src/shared/resources';
import { HAZARD_NOW, HAZARDS } from '../../src/shared/hazards';

const app = fs.readFileSync('src/dashboard/DashboardApp.tsx', 'utf8'),
  pages = new Set(
    [
      ...app.matchAll(/group: '(\w+)',\s+(?:tab|key): '([\w-]+)'|(?:tab|key): '([\w-]+)',\s+group: '(\w+)'/g),
    ].map(m => (m[1] ? `${m[1]}/${m[2]}` : `${m[4]}/${m[3]}`)),
  );
it('sends every old address and every link to a page that exists', () => {
  expect(pages.size).toBeGreaterThan(40);
  const files = fs
    .readdirSync('src', { recursive: true, encoding: 'utf8' })
    .filter(f => /\.tsx?$/.test(f) && !/backend|ta\.ts/.test(f))
    .map(f => fs.readFileSync(`src/${f}`, 'utf8'))
    .join('\n');
  const router = fs.readFileSync('src/lib/router.tsx', 'utf8'),
    moved = [...router.slice(router.indexOf('MOVED')).matchAll(/:\s*'([a-z]+\/[a-z0-9-]+)'/g)].map(m => m[1]),
    links = [...files.matchAll(/['"`]\/app\/([a-z]+\/[a-z0-9-]+)/g)].map(m => m[1]);
  expect(moved.length).toBeGreaterThan(30);
  expect([...new Set([...moved, ...links])].filter(x => !pages.has(x))).toEqual([]);
});
it('gives every hazard a stated degree of knowledge', () => {
  expect(HAZARDS.filter(h => !HAZARD_NOW[h.key]).map(h => h.key)).toEqual([]);
});
it('sorts free-text resource kinds, so that food is never asked for its fuel or crew', () => {
  const want = {
    boat: 'inflatable boat',
    pump: 'pump truck',
    vehicle: 'ambulance',
    people: 'medical team',
    medical: 'oxygen',
    food: 'drinking water',
    other: 'tarpaulin',
  };
  for (const [c, kind] of Object.entries(want)) expect([kind, classOf(kind)]).toEqual([kind, c]);
  expect(classOf('water tanker')).toBe('vehicle');
});
