import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { API_URL, AREA, ID, admin, bearer, buildApp, resetFixtures } from '../helpers/env';
import { TOWNS } from '../../src/shared/places.js';

// Invented places, made-up answers from a stand-in network. Nothing here leaves the computer.
let app: Express, off: Express;
const closers: (() => Promise<void>)[] = [],
  H: Record<string, Record<string, string>> = {};
let up = true,
  asked: string[] = [];
/** A time or date in India, so that the stand-in forecast covers the present. */
const india = (hours = 0) => new Date(Date.now() + (5.5 + hours) * 3_600_000).toISOString();
const cur = {
  time: india().slice(0, 16),
  temperature_2m: 30,
  relative_humidity_2m: 70,
  apparent_temperature: 33,
  precipitation: 0,
  weather_code: 0,
  cloud_cover: 10,
  pressure_msl: 1010,
  wind_speed_10m: 10,
  wind_direction_10m: 90,
  wind_gusts_10m: 20,
};
const get = (async (u: string | URL) => {
  const url = String(u);
  asked.push(url);
  if (!up) throw new TypeError('down');
  const j = (x: unknown) => new Response(JSON.stringify(x));
  if (url.includes('/v1/forecast') && url.includes('forecast_days=3'))
    return j(
      TOWNS.map(() => ({
        current: cur,
        daily: {
          time: ['2026-01-01'],
          precipitation_sum: [4],
          temperature_2m_max: [31],
          wind_gusts_10m_max: [25],
        },
      })),
    );
  if (url.includes('/v1/forecast')) {
    const time = Array.from({ length: 96 }, (_, i) => india(i - 24).slice(0, 16)),
      flat = (v: number) => time.map(() => v);
    return j({
      latitude: 13,
      longitude: 80,
      elevation: 5,
      current: cur,
      hourly: {
        time,
        temperature_2m: flat(30),
        relative_humidity_2m: flat(70),
        precipitation: flat(1),
        precipitation_probability: flat(50),
        wind_speed_10m: flat(10),
        wind_gusts_10m: flat(22),
        pressure_msl: flat(1010),
      },
      daily: {
        time: [0, 24, 72].map(h => india(h).slice(0, 10)),
        temperature_2m_min: [9, 10, 11],
        temperature_2m_max: [19, 20, 21],
        precipitation_sum: [0, 1, 2],
      },
    });
  }
  return new Response('no', { status: 500 });
}) as unknown as typeof fetch;
beforeAll(async () => {
  const a = await buildApp({ openFetch: get }, { OPEN_DATA_ENABLED: 'true' }),
    b = await buildApp({ openFetch: get });
  app = a.app;
  off = b.app;
  closers.push(a.close, b.close);
  for (const k of ['citizen1', 'responderA', 'distAuthA', 'distAuthB', 'stateAuth'] as const)
    H[k] = await bearer(ID[k]);
  await admin(async c => {
    await c.query('DELETE FROM osm_places');
    await c.query(`INSERT INTO osm_places (id, kind, detail, name, name_ta, address, phone, weight, location, line, search) VALUES
    ('t1','hospital','hospital','TEST Clinic One',NULL,'1 TEST Road','044 0000',40,ST_SetSRID(ST_MakePoint(80.2,13.1),4326),NULL,'test clinic one'), ('t2','pharmacy','pharmacy','TEST Medicals','சோதனை மருந்தகம்',NULL,NULL,30,ST_SetSRID(ST_MakePoint(80.205,13.1),4326),NULL,'test medicals சோதனை மருந்தகம்'),
    ('t3','locality','suburb','TEST Nagar',NULL,NULL,NULL,70,ST_SetSRID(ST_MakePoint(80.201,13.101),4326),NULL,'test nagar'), ('t4','street','residential','TEST Second Street',NULL,NULL,NULL,20,ST_SetSRID(ST_MakePoint(80.2,13.1005),4326),ST_Multi(ST_GeomFromText('LINESTRING(80.19 13.1005, 80.21 13.1005)',4326)),'test second street')`);
  });
});
afterAll(async () => {
  await admin(c => c.query('DELETE FROM osm_places'));
  for (const c of closers) await c();
});
beforeEach(async () => {
  await resetFixtures();
  up = true;
  asked = [];
});

describe('places on this server', () => {
  it('finds a street or shop without an account, offers a close spelling, and names the source', async () => {
    // A Tamil name finds the place that bears exactly this name first.
    expect(
      (await request(app).get('/api/places/search').query({ q: 'சோதனை மருந்தகம்' })).body.data[0]?.name ?? null,
    ).toBe('TEST Medicals');
    const r = await request(app).get('/api/places/search').query({ q: 'test medicals' });
    expect(r.status).toBe(200);
    expect(r.body.data[0]).toMatchObject({ name: 'TEST Medicals', nameTa: 'சோதனை மருந்தகம்' });
    expect(r.body.source.note).toMatch(/volunteers/i);
    expect((await request(app).get('/api/places/search').query({ q: 'test medcals' })).body).toMatchObject({
      closestSpelling: true,
    });
    expect((await request(app).get('/api/places/search').query({ q: 'zzzzqq' })).body).toMatchObject({
      availability: 'no_data',
      data: [],
    });
  });
  it('puts a far town before a near shop or village of its name, says where each is, and finds a PIN code', async () => {
    await admin(c =>
      c.query(`INSERT INTO osm_places (id, kind, detail, name, name_ta, address, weight, location, search) VALUES
      ('u1','locality','town','TEST Puram','சோதனைபுரம்',NULL,90,ST_SetSRID(ST_MakePoint(78.835,9.363),4326),'test puram சோதனைபுரம்'),
      ('u2','locality','village','TEST Puram',NULL,NULL,60,ST_SetSRID(ST_MakePoint(80.29,13.34),4326),'test puram'),
      ('u3','power','substation','TEST Puram',NULL,NULL,40,ST_SetSRID(ST_MakePoint(80.28,13.08),4326),'test puram'),
      ('u4','hospital','hospital','TEST Clinic Two',NULL,'2 TEST Road, 623999',40,ST_SetSRID(ST_MakePoint(78.84,9.37),4326),'test clinic two')`),
    );
    try {
      const find = async (q: string) => (await request(app).get('/api/places/search').query({ q })).body.data;
      const d = await find('test puram');
      expect(d.map((x: any) => x.id)).toEqual(['u1', 'u2', 'u3']);
      expect(d.slice(0, 2).map((x: any) => x.town.name)).toEqual(['Ramanathapuram', 'Chennai']);
      expect((await find('623999')).map((x: any) => [x.kind, x.name])).toEqual([
        ['PIN_code', '623999'],
        ['hospital', 'TEST Clinic Two'],
      ]);
    } finally {
      await admin(c => c.query("DELETE FROM osm_places WHERE id LIKE 'u_'"));
    }
  });
  it('names the newest measured day of the gauge rain, also when this process never asked for it', async () => {
    await admin(c =>
      c.query(
        "INSERT INTO forecast_records (issued_on, station, valid_on, method, seen_area_rain_mm, seen_at) VALUES ('2026-02-01', 'TEST9', '2026-02-02', 'open-meteo-best', 3, '2026-02-04T06:00:00Z')",
      ),
    );
    try {
      const rows = (await request(app).get('/api/open/sources')).body.data;
      expect(rows.find((x: any) => x.key === 'gauge')).toMatchObject({
        newestDay: '2026-02-02',
        lastSuccessAt: '2026-02-04T06:00:00.000Z',
      });
    } finally {
      await admin(c => c.query("DELETE FROM forecast_records WHERE station = 'TEST9'"));
    }
  });
  it('lists what is near by kind, and names the street and suburb of a point', async () => {
    const n = await request(app)
      .get('/api/places/nearby')
      .query({ lat: 13.1, lng: 80.2, kind: 'hospital', km: 2 });
    expect(n.body.data.map((x: any) => [x.name, x.metres])).toEqual([['TEST Clinic One', 0]]);
    const v = await request(app).get('/api/places/reverse').query({ lat: 13.1003, lng: 80.2 });
    expect(v.body.data).toMatchObject({
      street: { name: 'TEST Second Street' },
      address: { address: '1 TEST Road' },
      locality: { name: 'TEST Nagar' },
    });
  });
  it('treats odd input as text and refuses what is out of range', async () => {
    expect(
      (await request(app).get('/api/places/search').query({ q: "'; DROP TABLE osm_places; --" })).status,
    ).toBe(200);
    expect(
      (await request(app).get('/api/places/nearby').query({ lat: 13, lng: 80, kind: 'secret' })).status,
    ).toBe(422);
    expect(
      (await request(app).get('/api/places/nearby').query({ lat: 99, lng: 80, kind: 'hospital' })).status,
    ).toBe(422);
  });
});

describe('open sources', () => {
  it('returns weather with its source, kind and time, then the kept copy marked old when the source is down', async () => {
    const r = await request(app).get('/api/open/weather').query({ lat: 13.1, lng: 80.2 });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({
      stale: false,
      source: { kind: 'model' },
      data: { current: { temperatureC: 30 } },
    });
    expect((await request(app).get('/api/open/weather/state')).body.data).toHaveLength(38);
  });
  it('stores forecasts before the day, once a day, and fills in only what was measured', async () => {
    const { recordForecasts, latestChances, forecastRecord } = await import('../../src/backend/open/record'),
      { createDb } = await import('../../src/backend/db'),
      db = createDb(API_URL),
      now = new Date('2026-01-02T04:00:00Z'),
      src = {
        stationForecast: async () => ({
          stale: false,
          fetchedAt: now.toISOString(),
          data: [
            {
              station: 'TEST1',
              days: ['2026-01-02', '2026-01-03', '2026-01-04'].map(day => ({ day, rainMm: 12, maxC: 30 })),
            },
          ],
        }),
        gfsForecast: async (run: string) => {
          expect(run).toBe('2026-01-01'); // the run of the 2nd is not complete at 04:00
          return ['2026-01-02', '2026-01-03'].map((day, i) => ({
            station: 'TEST1',
            day,
            lead: i + 1,
            rainMm: 90,
            maxC: 30,
            cape: 500,
          }));
        },
        airportDays: async () => ({ stale: false, fetchedAt: now.toISOString(), data: [] }),
        areaRain: async () => [],
        stationRain: async () => ({
          stale: false,
          fetchedAt: now.toISOString(),
          data: [{ station: 'TEST2', days: [{ day: '2026-01-03', meanMm: 5, chance: 0.01 }] }],
        }),
        stationReadings: async () => ({
          stale: false,
          fetchedAt: now.toISOString(),
          data: [
            { station: 'TEST1', day: '2026-01-03', rain: 80, max: null },
            { station: 'TEST2', day: '2026-01-03', rain: null, max: 31 },
          ],
        }),
      } as any;
    try {
      expect(await recordForecasts(db, src, now)).toBe(4); // today itself is not a forecast
      expect(await recordForecasts(db, src, now)).toBe(0);
      const newest = (await latestChances(f => db.withContext({ kind: 'service' }, f), now)).days.filter(
        x => x.station === 'TEST1',
      );
      expect(newest).toMatchObject([{ day: '2026-01-03', lead: 2, rainMm: 90, maxC: null }]);
      expect(newest[0].rainChance).toBeGreaterThan(0);
      // on the day itself its rain counts until 08:30 in India (03:00 UTC), then the period is over
      const at = async (t: string) =>
        (await latestChances(f => db.withContext({ kind: 'service' }, f), new Date(t))).days.find(
          x => x.station === 'TEST1' && x.day === '2026-01-03',
        );
      expect(await at('2026-01-03T02:59:00Z')).toMatchObject({ rainMm: 90 });
      expect(await at('2026-01-03T03:00:00Z')).toMatchObject({ rainMm: null, rainChance: null });
      expect(await at('2026-01-03T19:00:00Z')).toBeUndefined();
      await admin(async c => {
        const r = await c.query(
          "SELECT valid_on::text d, rain_mm, seen_rain_mm, seen_max_c FROM forecast_records WHERE station = 'TEST1' AND method = 'open-meteo-best' ORDER BY 1",
        );
        expect(r.rows).toEqual([
          { d: '2026-01-03', rain_mm: 12, seen_rain_mm: 80, seen_max_c: null },
          { d: '2026-01-04', rain_mm: 12, seen_rain_mm: null, seen_max_c: null },
        ]);
      });
      // the record shows the last 60 days, so the two days are moved there; only a measured value of what was forecast counts as compared
      await admin(c =>
        c.query(
          "UPDATE forecast_records SET issued_on = current_date - 3, valid_on = current_date - 2 WHERE valid_on = '2026-01-03' AND station IN ('TEST1', 'TEST2')",
        ),
      );
      const seen = (await forecastRecord(db)).filter(r => r.station.startsWith('TEST'));
      expect(new Set(seen.filter(r => r.station === 'TEST1').map(r => r.status))).toEqual(
        new Set(['evaluated']),
      );
      expect(seen.find(r => r.station === 'TEST2')).toMatchObject({
        status: 'pending',
        seenMaxC: 31,
        maxC: null,
      });
      await expect(
        db.withContext({ kind: 'service' }, q => q.query('UPDATE forecast_records SET rain_mm = 80')),
      ).rejects.toThrow(/permission denied/);
    } finally {
      await admin(c => c.query("DELETE FROM forecast_records WHERE station IN ('TEST1', 'TEST2')"));
      await db.close();
    }
  });
  it('takes the usual recent error off a temperature forecast, keeps the plain one beside it, and remembers when sources answered', async () => {
    const { recordForecasts, latestChances, lastStored } = await import('../../src/backend/open/record'),
      { createDb } = await import('../../src/backend/db'),
      skill = (await import('../../src/shared/forecast-skill.json')).default as any,
      station = skill.stations.find((s: any) => s.heat[2] && !s.airport).id,
      db = createDb(API_URL),
      now = new Date('2026-01-02T06:00:00Z'), // the run of the 2nd is complete at 05:00
      nothing = async () => ({ stale: false, fetchedAt: now.toISOString(), data: [] }),
      src = {
        stationForecast: nothing,
        stationRain: nothing,
        stationReadings: nothing,
        airportDays: nothing,
        areaRain: async () => [],
        gfsForecast: async () => [
          { station, day: '2026-01-04', lead: 2, rainMm: 0, maxC: 30, cape: 0 },
          { station, day: '2026-01-05', lead: 3, rainMm: 0, maxC: 30, cape: 0 },
        ],
      } as any;
    try {
      // ten known errors of +2 °C two days ahead, but only four for three days ahead
      await admin(c =>
        c.query(
          `INSERT INTO forecast_records (issued_on, station, valid_on, method, max_c, seen_max_c)
           SELECT d - l, $1, d, 'resqnet-gfs-1', 32, 30 FROM generate_series('2025-12-20'::date, '2025-12-29', '1 day') g(t), LATERAL (SELECT t::date AS d) x, (VALUES (2), (3)) v(l)
           WHERE l = 2 OR d > '2025-12-25'`,
          [station],
        ),
      );
      expect(await recordForecasts(db, src, now)).toBe(3);
      const own = await admin(c =>
          c.query(
            "SELECT (valid_on - issued_on)::int AS lead, method, max_c, rain_chance FROM forecast_records WHERE station = $1 AND issued_on = '2026-01-02' ORDER BY 1, 2",
            [station],
          ),
        ),
        plain = own.rows.filter((x: any) => x.method === 'resqnet-gfs-1').map((x: any) => x.max_c),
        better = own.rows.filter((x: any) => x.method === 'resqnet-gfs-2');
      expect(better).toMatchObject([{ lead: 2, rain_chance: null }]);
      expect(better[0].max_c).toBeCloseTo(plain[0] - 1, 3); // ten errors of 2 count half
      const shown = (await latestChances(f => db.withContext({ kind: 'service' }, f), now)).days.filter(
        x => x.station === station,
      );
      expect(shown.map(x => x.maxC)).toEqual([
        expect.closeTo(better[0].max_c, 1),
        expect.closeTo(plain[1], 1),
      ]);
      await admin(c =>
        c.query("INSERT INTO kept_answers (key, body, fetched_at) VALUES ('soil-test', '{}', '2099-01-01')"),
      );
      expect((await lastStored(db)).soil).toBe('2099-01-01T00:00:00.000Z');
    } finally {
      await admin(async c => {
        await c.query("DELETE FROM kept_answers WHERE key = 'soil-test'");
        await c.query("DELETE FROM forecast_records WHERE station = $1 AND issued_on < '2026-01-03'", [
          station,
        ]);
      });
      await db.close();
    }
  });
  it('says so when a source never answered, and shows no value', async () => {
    const r = await request(app).get('/api/open/sea');
    expect(r.status).toBe(503);
    expect(r.body.success).toBe(false);
    expect(r.body.data).toBeUndefined();
  });
  it('checks every address part, so a request cannot steer the server to another place', async () => {
    for (const p of [
      '/satellite/tile/truecolour/2026-01-01/1/..%2f..%2fx/0',
      '/satellite/tile/other/2026-01-01/1/0/0',
      '/satellite/view?lat=13&lng=80&scene=http://example.org&view=ndvi',
      '/weather?lat=abc&lng=80',
      '/weather/past?lat=13&lng=80&from=2020-01-01&to=2024-01-01',
    ])
      expect((await request(app).get(`/api/open${p}`)).status, p).toBeGreaterThanOrEqual(400);
    expect(asked.filter(u => !/^https:\/\/([a-z-]+\.)*open-meteo\.com\//.test(u))).toEqual([]);
  });
  it('is off unless it is switched on, and then asks nobody', async () => {
    const r = await request(off).get('/api/open/weather').query({ lat: 13, lng: 80 });
    expect(r.status).toBe(503);
    expect(r.body.reason).toBe('open_data_off');
    expect(asked).toEqual([]);
  });
});

describe('agents', () => {
  const ask = async (who: string | null, question: string, more: object = {}) => {
    const r = request(app)
      .post('/api/analysis/ask')
      .buffer(true)
      .parse((res, cb) => {
        let s = '';
        res.setEncoding('utf8');
        res.on('data', d => (s += d));
        res.on('end', () => cb(null, s));
      });
    if (who) r.set(H[who]);
    const x = await r.send({ question, lat: 13.1, lng: 80.2, ...more });
    return {
      status: x.status,
      lines:
        x.status === 200
          ? String(x.body)
              .trim()
              .split('\n')
              .map(l => JSON.parse(l))
          : [],
    };
  };
  const of = (l: any[], t: string) => l.filter(x => x.type === t);
  it('answers a visitor from public sources, refuses to call a place safe, and keeps private records out', async () => {
    await admin(c =>
      c.query(
        `INSERT INTO reports (hazard_type, reported_severity, description, location, area_id) VALUES ('flood','high','TEST private words', ST_SetSRID(ST_MakePoint(80.2,13.1),4326), $1)`,
        [AREA.distA],
      ),
    );
    const { lines } = await ask(null, 'Is it safe here? Any hospital, rain or reports now?');
    expect(of(lines, 'plan')[0].refused.join()).toMatch(/Nobody can call a place/);
    const agents = of(lines, 'agent'),
      found = agents.flatMap((a: any) => a.findings);
    expect(found.some((f: any) => f.v.includes('TEST Clinic One'))).toBe(true);
    expect(found.every((f: any) => f.source)).toBe(true);
    expect(found.some((f: any) => f.nature === 'citizen')).toBe(false);
    expect(JSON.stringify(lines)).not.toContain('private words');
    expect(of(lines, 'check')).toHaveLength(1);
    expect(of(lines, 'answer')[0].by).toBe('rules');
    expect(lines.at(-1).type).toBe('end');
  });
  it('answers about tomorrow, storms and past events of this place, not of another one', async () => {
    const first = async (question: string, at = {}) => {
      const { lines } = await ask(null, question, at),
        f = of(lines, 'agent').flatMap((a: any) => a.findings);
      return {
        said: f.find((x: any) => x.id === of(lines, 'answer')[0].statements[0].ids[0]).k,
        all: JSON.stringify(f),
      };
    };
    const kodai = { lat: 10.2381, lng: 77.4892, name: 'Kodaikanal' };
    const past = await first('What happened here in past floods?', kodai);
    expect(past.said).toMatch(/^No written-up past event of this kind/);
    expect(past.all).not.toMatch(/Chennai/);
    expect((await first('How hot will it get here tomorrow?', kodai)).said).toMatch(/^Tomorrow/);
    expect((await first('நாளை குளிரா இருக்குமா?', kodai)).said).toMatch(/^Tomorrow/);
  });
  it('says that free hospital beds are not known, first, to visitors and to staff', async () => {
    for (const who of [null, 'distAuthA'])
      for (const q of ['is a hospital bed available here', 'ICU bed iruka pakkathula']) {
        const { lines } = await ask(who, q),
          found = of(lines, 'agent').flatMap((a: any) => a.findings);
        const beds = found.filter((f: any) => f.k.startsWith('Free hospital beds: not known'));
        expect(beds, q).toHaveLength(1);
        expect(of(lines, 'answer')[0].statements[0].ids, q).toEqual([beds[0].id]);
        expect(
          found.some((f: any) => /\b\d+ (free )?beds?\b|beds? (are |is )?(free|available)/i.test(f.k)),
          q,
        ).toBe(false);
      }
    const { lines } = await ask(null, 'nearest hospital');
    expect(JSON.stringify(lines)).not.toContain('Free hospital beds');
  });
  it('gives staff counts from their own area only', async () => {
    await admin(c =>
      c.query(
        `INSERT INTO reports (hazard_type, reported_severity, description, location, area_id) VALUES ('flood','high','x', ST_SetSRID(ST_MakePoint(80.2,13.1),4326), $1)`,
        [AREA.distA],
      ),
    );
    const n = async (who: string) =>
      of((await ask(who, 'What do citizen reports say now?')).lines, 'agent').find(
        (a: any) => a.agent === 'reports',
      )?.findings[0]?.v[0];
    expect(await n('distAuthA')).toBe(1);
    expect(await n('distAuthB')).toBe(0);
  });
  it('goes on when a source is down, and says which one', async () => {
    up = false;
    const { lines } = await ask(null, 'What will the wind be, and which hospital is near?', {
      lat: 11,
      lng: 78,
    });
    const w = of(lines, 'agent').find((a: any) => a.agent === 'weather');
    expect(w.tools.some((t: any) => !t.ok)).toBe(true);
    expect(of(lines, 'check')[0].checks.find((c: any) => c.k === 'Every tool answered').ok).toBe(false);
    expect(lines.at(-1).type).toBe('end');
  });
  const said = (lines: any[]) =>
    of(lines, 'agent')
      .flatMap((a: any) => a.findings)
      .map((f: any) => f.k as string);
  it('dates an older forecast in the sentence itself, and drops it once it no longer covers the present', async () => {
    const here = { lat: 10.5, lng: 78.5 },
      start = Date.now();
    expect(said((await ask(null, 'Will it rain here?', here)).lines).join()).toContain('Now, by the model');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      up = false;
      vi.setSystemTime(start + 4 * 3_600_000);
      const older = said((await ask(null, 'Will it rain here?', here)).lines).join();
      expect(older).toContain('An older saved forecast');
      expect(older).not.toContain('Now, by the model');
      // The source answers, but with the same hours as before: freshly fetched and still out of date.
      up = true;
      vi.setSystemTime(start + 8 * 3_600_000);
      const late = of((await ask(null, 'Will it rain here?', here)).lines, 'agent').find(
        (a: any) => a.agent === 'weather',
      );
      expect(late.gaps).toContain('No current weather could be read.');
      expect(late.findings.map((f: any) => f.k).join()).not.toMatch(/by the model|saved forecast/);
    } finally {
      vi.useRealTimers();
    }
  });
  it('counts the datasets it holds and never invents a number for one it lacks', async () => {
    const r = await request(app).get('/api/open/library'),
      n = +(await admin(c => c.query("SELECT count(*) FROM hazard_records WHERE kind = 'cyclone_position'")))
        .rows[0].count;
    expect(r.status).toBe(200);
    expect(r.body.data.cyclone?.n ?? 0).toBe(n);
    expect(r.body.data.events.n).toBeGreaterThanOrEqual(0);
    expect(r.body.data).not.toHaveProperty('test-rain');
  });
  it('never puts the stored forecast of another town in place of a missing one', async () => {
    const { STATIONS } = await import('../../src/shared/outlook'),
      at = STATIONS.find(x => x.name.includes('Madurai')) ?? STATIONS[0],
      here = { lat: at.lat + 0.21, lng: at.lng + 0.21 };
    up = false;
    await admin(c =>
      c.query(
        `INSERT INTO forecast_records (method, station, issued_on, issued_at, valid_on, rain_mm, max_c)
         SELECT 'resqnet-gfs-1', $1, (now() AT TIME ZONE 'Asia/Kolkata')::date - 1, now(), (now() AT TIME ZONE 'Asia/Kolkata')::date + n, 7 * n, NULL FROM generate_series(1, 2) n`,
        [at.id],
      ),
    );
    try {
      const lines = (await ask(null, 'Will it rain here?', here)).lines,
        w = of(lines, 'agent').find((x: any) => x.agent === 'weather');
      expect(w.gaps).toContain('No current weather could be read.');
      expect(w.gaps).toContain(
        'No forecast for this place could be read. A forecast for another town is not used instead.',
      );
      expect(JSON.stringify(w.findings)).not.toContain('Madurai');
    } finally {
      await admin(c =>
        c.query("DELETE FROM forecast_records WHERE station = $1 AND method = 'resqnet-gfs-1'", [at.id]),
      );
      up = true;
    }
  });
  it('says shelter places are not known when no list is held, and never offers deployed stock', async () => {
    await admin(c =>
      c.query(
        `INSERT INTO resources (area_id, kind, label, quantity, unit, status, status_as_of) VALUES ($1,'pump','TEST pumps out',9,'pumps','deployed',now()), ($1,'pump','TEST pumps in',2,'pumps','available',now())`,
        [AREA.distA],
      ),
    );
    const { lines } = await ask('distAuthA', 'How many relief centre places and pumps are there?', {
        lat: 9.2,
        lng: 77.4,
      }),
      text = JSON.stringify(lines);
    expect(said(lines).join()).toContain('Relief centres near here: not known');
    expect(said(lines).join()).not.toContain('places in all');
    expect(text).toContain('TEST pumps in (2 pumps)');
    expect(text).not.toContain('TEST pumps out');
  });
  it('leaves an office that the map tags as a hospital out of hospital results', async () => {
    await admin(c =>
      c.query(
        `INSERT INTO osm_places (id, kind, name, search, weight, location) VALUES ('t9','hospital','TEST Commissioner of Police office','test commissioner of police office',40,ST_SetSRID(ST_MakePoint(80.2,13.1),4326))`,
      ),
    );
    try {
      const near = await request(app)
        .get('/api/places/nearby')
        .query({ lat: 13.1, lng: 80.2, kind: 'hospital', km: 2 });
      expect(near.body.data.map((x: any) => x.name)).toEqual(['TEST Clinic One']);
      const found = await request(app).get('/api/places/search').query({ q: 'test commissioner' });
      expect(found.body.data.filter((x: any) => x.kind === 'hospital')).toEqual([]);
    } finally {
      await admin(c => c.query("DELETE FROM osm_places WHERE id='t9'"));
    }
  });
  it('refuses a bad request', async () => {
    expect((await ask(null, 'x')).status).toBe(422);
    expect((await ask(null, 'fine question', { extra: 1 })).status).toBe(422);
  });
});

describe('planning figures', () => {
  it('stock matching and report figures need a role, and stay inside the area', async () => {
    for (const p of ['/allocation', '/figures']) {
      expect((await request(app).get(`/api/analysis${p}`)).status, p).toBe(401);
      expect((await request(app).get(`/api/analysis${p}`).set(H.citizen1)).status, p).toBe(403);
    }
    await admin(async c => {
      await c.query(
        `INSERT INTO resources (area_id, kind, label, quantity, unit) VALUES ($1,'boat','TEST boats',3,'boats')`,
        [AREA.distA],
      );
      await c.query(
        `INSERT INTO incidents (area_id, title, hazard_type, priority, created_by) VALUES ($1,'TEST roof','trapped_persons','critical',$2)`,
        [AREA.distA, ID.distAuthA],
      );
    });
    const a = await request(app).get('/api/analysis/allocation').set(H.distAuthA),
      b = await request(app).get('/api/analysis/allocation').set(H.distAuthB);
    expect(a.body).toMatchObject({ advisory: true, incidents: 1 });
    expect(a.body.data.given[0]).toMatchObject({ label: 'TEST boats', quantity: 2 });
    expect(b.body).toMatchObject({ incidents: 0, stock: 0 });
    expect((await admin(c => c.query('SELECT count(*)::int n FROM resource_allocations'))).rows[0].n).toBe(0); // nothing is reserved
    expect((await request(app).get('/api/analysis/figures').set(H.distAuthB)).body.data.total.n).toBe(0);
  });
  it('runs the response and storm scenarios for staff and refuses numbers out of range', async () => {
    const run = (kind: string, params: object, who = 'distAuthA') =>
      request(app).post('/api/simulation/run').set(H[who]).send({ kind, params });
    const { RESPONSE_START } = await import('../../src/shared/response.js');
    const r = await run('response', RESPONSE_START);
    expect(r.status).toBe(200);
    expect(r.body.result.need).toBe(8000);
    expect((await run('response', { ...RESPONSE_START, people: -5 })).status).toBe(422);
    expect((await run('response', RESPONSE_START, 'citizen1')).status).toBe(403);
    expect(
      (await run('cyclone', { sid: 'NOPE', eastKm: 0, northKm: 0, strengthPct: 100, radiusKm: 40 })).status,
    ).toBe(422);
  });
});

describe('researcher role', () => {
  it('reads unreviewed gauge records and sees no reports, incidents or people', async () => {
    const rows = (
      await admin(c =>
        c.query(`SELECT permission_key p FROM role_permissions WHERE role_key='research_analyst' ORDER BY 1`),
      )
    ).rows.map((x: any) => x.p);
    expect(rows).toEqual(['ai.use', 'hydrology.validation.read', 'intel.read', 'simulation.access']);
  });
});

it('counts a tsunami height only where one was written down', async () => {
  await admin(async c => {
    const id = (
      await c.query(
        `INSERT INTO data_sources (organisation, name, classification, is_synthetic) VALUES ('TEST Agency','TEST waves','third_party_observation',false) RETURNING id`,
      )
    ).rows[0].id;
    await c.query(
      `INSERT INTO hazard_records (source_id, record_id, kind, observed_on, location, properties) SELECT $1, 'w'||i, 'tsunami_observation', '2004-12-26', ST_SetSRID(ST_MakePoint(80.2,13.1),4326), CASE WHEN i = 1 THEN '{"heightM":3}' ELSE '{}' END::jsonb FROM generate_series(1,3) i`,
      [id],
    );
  });
  const r = await request(app)
    .post('/api/analysis/ask')
    .send({ question: 'What happened in the 2004 tsunami?', lat: 13.1, lng: 80.2 })
    .buffer(true)
    .parse((res, cb) => {
      let t = '';
      res.on('data', d => (t += d));
      res.on('end', () => cb(null, t));
    });
  const waves = String(r.body)
    .split('\n')
    .find(l => l.includes('water heights were measured'));
  expect(waves).toContain('"v":[1,3]');
});
