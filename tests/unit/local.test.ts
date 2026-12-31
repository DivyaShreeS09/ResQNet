import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gfsGround } from '../../src/backend/open/gfs';
import { openSources } from '../../src/backend/open/sources';
import { LIBRARY } from '../../src/shared/library';
import { atHeight, settledUntil, speaksFor } from '../../src/shared/local';

const KODAIKANAL = [10.2381, 77.4892] as const,
  now = () => new Date('2026-12-31T06:00:00Z');
/** A stand-in for the cache that answers every request with one body. */
const cacheOf = (body: unknown) =>
  ({
    json: async (_s: string, _u: string, _m: number, read: (x: any) => unknown) => ({
      data: read(body),
      fetchedAt: now().toISOString(),
      stale: false,
    }),
  }) as unknown as Parameters<typeof openSources>[0];

describe('weather that belongs to the place', () => {
  it('knows that the model draws the ground at Kodaikanal far too low, and corrects for it', async () => {
    const model = await gfsGround('2026-12-30', ...KODAIKANAL, async () =>
      fs.readFileSync('tests/fixtures/gfs-ground.grb'),
    );
    expect(model).toBeGreaterThan(1000);
    expect(model).toBeLessThan(1500);
    expect(atHeight(26, 1220, 2085)).toBe(20.4);
    expect(atHeight(30, 10, 10)).toBe(30);
  });
  it('lets a reading speak only for places close by and at a like height', () => {
    expect(speaksFor(14, 16, 12)).toBe(true);
    expect(speaksFor(80, 135, 2085)).toBe(false); // Madurai for Kodaikanal
    expect(speaksFor(25, 135, 900)).toBe(false); // near, but far below
    expect(speaksFor(25, 135, null)).toBe(false); // height unknown: only very near
    expect(speaksFor(10, 135, null)).toBe(true);
  });
  it('gives no measurement for the hills although the airport below reports one', async () => {
    const madurai = [
        {
          icaoId: 'VOMD',
          obsTime: now().getTime() / 1000 - 600,
          temp: 31,
          wspd: 5,
          lat: 9.8345,
          lon: 78.0934,
          elev: 135,
        },
      ],
      at = (g: number) => openSources(cacheOf(madurai), now, async () => g);
    expect((await at(2085).observed(...KODAIKANAL)).data).toBeNull();
    const town = (await at(141).observed(9.92, 78.12)).data!;
    expect([town.station, town.tempC, town.km]).toEqual(['Madurai', 31, 10]);
  });
  it('drops a measurement that is more than two hours old', async () => {
    const old = [
      {
        icaoId: 'VOMD',
        obsTime: now().getTime() / 1000 - 3 * 3600,
        temp: 31,
        wspd: 5,
        lat: 9.8345,
        lon: 78.0934,
        elev: 135,
      },
    ];
    expect((await openSources(cacheOf(old), now, async () => 141).observed(9.92, 78.12)).data).toBeNull();
  });
});
describe('soil moisture', () => {
  it('stops before the weeks that a different model fills in', () => {
    expect(settledUntil('2026-12-31')).toBe('2026-11-30');
    expect(settledUntil('2026-12-15')).toBe('2026-10-31');
    expect(settledUntil('2027-01-05')).toBe('2026-11-30');
  });
  it('ranks a week among the same weeks of earlier years', async () => {
    const v: Record<string, number> = {};
    for (let y = 1991; y <= 2026; y++)
      for (let d = 20; d <= 30; d++) v[`${y}11${d}`] = y === 2026 ? 0.5 : y < 2010 ? 0.4 : 0.6;
    const s = await openSources(cacheOf({ properties: { parameter: { GWETROOT: v } } }), now).soil(13, 80);
    expect([s.data.to, s.data.years, s.data.percentile]).toEqual(['2026-11-30', 35, 54]);
  });
});
describe('dataset library', () => {
  it('states the true size and period of every published test file', () => {
    for (const { key, fixed } of LIBRARY)
      if (fixed) {
        const f = JSON.parse(fs.readFileSync(`docs/evaluation/${fixed.file}`, 'utf8')),
          col = f.columns.findIndex((c: string) => c === 'day' || c === 'rain_day'),
          days = f.rows.map((r: string[]) => r[col]).sort();
        expect([key, f.rows.length, days[0], days.at(-1)]).toEqual([key, fixed.n, fixed.from, fixed.to]);
      }
  });
});
