import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { API_URL, admin } from '../helpers/env';
import { createDb, type Db } from '../../src/backend/db/db.js';
import { placeNamed, read, together } from '../../src/backend/services/question.js';

let db: Db;
beforeAll(() => {
  db = createDb(API_URL);
});
afterAll(() => db.close());
const at = { lat: 13.08, lng: 80.27 },
  named = (q: string) => db.withContext({ kind: 'service' }, c => placeNamed(c, q, at));
describe('the place a question names', () => {
  it('moves to one named town or village, and stays when there are none, two, or it is the name of a road', async () => {
    await admin(async c => {
      const s = (await c.query('SELECT id FROM data_sources LIMIT 1')).rows[0];
      void s;
      await c.query(
        `INSERT INTO osm_places (id, kind, name, search, weight, location) VALUES ('t/1','locality','Testpakkam','testpakkam',70,ST_SetSRID(ST_MakePoint(80.0,12.7),4326)) ON CONFLICT DO NOTHING`,
      );
    });
    try {
      expect(await named('rain in Madurai')).toMatchObject({ name: 'Madurai' });
      expect(await named('ராமநாதபுரத்தில் மழை')).toMatchObject({ name: 'Ramanathapuram' });
      expect(await named('Is there a hospital near Testpakkam?')).toMatchObject({
        name: 'Testpakkam',
        lat: 12.7,
      });
      for (const q of [
        'rain here',
        'the road from Salem to Erode',
        'traffic on Madurai Road',
        'rain in Chennai',
      ])
        expect(await named(q), q).toBeNull();
    } finally {
      await admin(c => c.query(`DELETE FROM osm_places WHERE id='t/1'`));
    }
  });
});
describe('the model that reads a question', () => {
  const stub = (answers: Record<string, unknown>, name = 'ollama') => {
    const seen: string[] = [];
    let warmed = 0;
    return {
      seen,
      warmed: () => warmed,
      ai: {
        name,
        model: 'stub',
        warm: async () => {
          warmed++;
        },
        generateJson: async (p: { system: string; user: string }, signal: AbortSignal) => {
          seen.push(p.user);
          const a = answers[p.system.includes('trouble') ? 'trouble' : 'read'];
          if (a === 'slow')
            await new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('aborted'))));
          return JSON.stringify(a);
        },
      },
    };
  };
  it('adds a call for help, never removes one, and can only use names from the fixed lists', async () => {
    const s = stub({
        trouble: { trouble: true },
        read: { labels: ['past', 'made_up'], about: ['flood', 'bank account'] },
      }),
      r = await read(s.ai as never, 'the wall fell on the child <b>now</b>');
    expect(r).toEqual({ about: ['flood'], ours: true, kinds: ['urgent'] });
    expect(s.seen.join()).not.toContain('<b>');
    expect(together([], r)).toEqual(['urgent']);
    expect(together(['urgent'], { about: [], ours: true, kinds: [] })).toEqual(['urgent']);
    expect(together(['outside'], { about: ['rain'], ours: true, kinds: [] })).toEqual([]);
    expect(together([], { about: ['rain'], ours: false, kinds: ['outside'] })).toEqual([]);
    expect(together([], { about: [], ours: false, kinds: ['outside'] })).toEqual(['outside']);
  });
  it('a plain search is not a call for help, but an accident told as a past event still is', async () => {
    const kinds = async (label: string) =>
      (await read(
        stub({ trouble: { trouble: true }, read: { labels: [label], about: ['hospital'] } }).ai as never,
        'x y z',
      ))!.kinds;
    expect(await kinds('lookup')).toEqual([]);
    expect(await kinds('past')).toEqual(['urgent']);
    expect(await kinds('emergency')).toEqual(['urgent']);
  });
  it('sends nothing to a model outside this computer', async () => {
    const s = stub({ trouble: { trouble: true } }, 'gemini');
    expect(await read(s.ai as never, 'help')).toBeNull();
    expect(s.seen).toEqual([]);
  });
  it('a slow model leaves the word rules in charge, and is loaded for the next question', async () => {
    const s = stub({ trouble: 'slow', read: 'slow' });
    expect(await read(s.ai as never, 'is it safe', 60)).toBeNull();
    expect(s.warmed()).toBeGreaterThan(0);
    expect(together(['safe'], null)).toEqual(['safe']);
  });
  it('lets six wait and turns the seventh away at once', async () => {
    const s = stub({ trouble: 'slow', read: 'slow' }),
      six = Array.from({ length: 6 }, () => read(s.ai as never, 'x', 200)),
      t = performance.now();
    expect(await read(s.ai as never, 'x', 200)).toBeNull();
    expect(performance.now() - t).toBeLessThan(100);
    await Promise.all(six);
  });
});
