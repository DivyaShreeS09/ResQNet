import { Router, type Response } from 'express';
import { z } from 'zod';
import { HttpError, wrap } from '../errors.js';
import { createOpenCache, OPEN_SOURCES, OpenDataError, type Held } from '../open/cache.js';
import { openSources } from '../open/sources.js';
import { forecastRecord, lastStored, latestChances, newestMeasured } from '../open/record.js';
import { SCENE_ID, sentinel } from '../open/sentinel.js';
import { DAILY, VIEWS, type DailyKey, type ViewKey } from '../../shared/satellite.js';
import type { LibraryCount } from '../../shared/library.js';
import type { Deps } from './shared.js';

const at = z.object({ lat: z.coerce.number().min(6).max(37.5), lng: z.coerce.number().min(68).max(97.5) });
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine(d => !Number.isNaN(Date.parse(d)));
/** Live and past environmental data from open sources, for everyone. Every answer names its source, its time and what kind of data it is. */
export function openRoutes(d: Deps, compute: import('express').RequestHandler): Router {
  const r = Router();
  const on = d.config.openData.enabled,
    service = { kind: 'service' } as const,
    cache = createOpenCache(d.config.openData.dir, d.openFetch, undefined, {
      get: k =>
        d.db.withContext(service, async q => {
          const r = await q.query<{ fetched_at: Date; body: Buffer }>(
            'SELECT fetched_at, body FROM kept_answers WHERE key = $1',
            [k],
          );
          return r.rows[0] ? { at: r.rows[0].fetched_at.getTime(), body: r.rows[0].body } : null;
        }),
      put: (k, v) =>
        d.db.withContext(service, async q => {
          await q.query(
            'INSERT INTO kept_answers (key, fetched_at, body) VALUES ($1, $2, $3) ON CONFLICT (key) DO UPDATE SET fetched_at = excluded.fetched_at, body = excluded.body',
            [k, new Date(v.at), v.body],
          );
          await q.query(`DELETE FROM kept_answers WHERE fetched_at < now() - interval '4 days'`);
        }),
    }),
    src = openSources(cache, d.now, d.openFetch && (async () => null)), // a test never reads real ground heights
    s2 = sentinel(cache);
  const tile = (l: (typeof DAILY)[DailyKey], day: string, z: number, x: number, y: number, ttl: number) =>
    cache.raw(
      'gibs',
      `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/${l.id}/default/${day}/${l.set}/${z}/${y}/${x}.${l.ext}`,
      ttl,
      { maxBytes: 3_000_000 },
    );
  const before = (days: number) => new Date(d.now().getTime() - days * 86_400_000).toISOString().slice(0, 10);
  /** Asks the two picture sources once, so that their state is known before a visitor needs a picture. */
  const probe = async () => {
    await tile(DAILY.truecolour, before(2), 5, 23, 14, 180).catch(() => undefined);
    await s2.scenes(13.0827, 80.2707, before(30), before(0), 100).catch(() => undefined);
  };
  d.open = on ? { src, cache, probe } : null;
  r.use((_q, res, next) =>
    on
      ? next()
      : void res.status(503).json({
          success: false,
          availability: 'unavailable',
          reason: 'open_data_off',
          error: { code: 'open_data_off', message: 'Open data sources are switched off on this server.' },
        }),
  );
  const send = async <T>(res: Response, source: string, f: Promise<Held<T>>) => {
    try {
      const h = await f,
        s = OPEN_SOURCES[source];
      res.set('Cache-Control', 'public, max-age=300, s-maxage=300').json({
        success: true,
        availability: 'available',
        stale: h.stale,
        fetchedAt: h.fetchedAt,
        source: {
          name: s.name,
          kind: s.kind,
          licence: s.licence,
          attribution: s.attribution,
          url: s.url,
          limits: s.limits,
        },
        data: h.data,
      });
    } catch (e) {
      fail(e);
    }
  };
  const fail = (e: unknown): never => {
    if (e instanceof OpenDataError)
      throw new HttpError(
        e.reason.startsWith('not_found') || e.reason === 'outside_scene' ? 404 : 503,
        e.reason,
        e.reason === 'outside_scene'
          ? 'This picture does not cover the chosen place. Choose another date.'
          : e.reason.startsWith('not_found')
            ? 'The source holds nothing for this request.'
            : e.reason.startsWith('image_')
              ? 'The picture is in the catalogue, but its file could not be read. Try again, or choose a smaller area.'
              : 'The source did not answer and no earlier copy is held. Try again in a few minutes.',
      );
    throw e;
  };

  /** Requests are counted since the last start. What was stored before it still counts as the last answer. */
  r.get(
    '/sources',
    wrap(async (_q, res) => {
      const last = await lastStored(d.db).catch(() => ({}) as Record<string, string>),
        newest = await newestMeasured(d.db).catch(() => ({}) as Awaited<ReturnType<typeof newestMeasured>>);
      res.json({
        success: true,
        data: cache.health().map(h => ({
          ...h,
          lastSuccessAt: h.lastSuccessAt ?? last[h.key] ?? newest[h.key]?.at ?? null,
          newestDay: newest[h.key]?.day ?? null,
        })),
      });
    }),
  );
  /** What this server's own database holds, counted, with how many records lack their main value. */
  let counted: { at: number; data: Record<string, LibraryCount> } | null = null;
  r.get(
    '/library',
    wrap(async (_q, res) => {
      if (!counted || Date.now() - counted.at > 600_000) {
        const rows = await d.db.withContext(
          service,
          async q =>
            (
              await q.query<LibraryCount & { key: string }>(
                `SELECT CASE h.kind WHEN 'earthquake' THEN CASE WHEN s.name ILIKE 'NCS%' THEN 'quake-ncs' ELSE 'quake-usgs' END
                          WHEN 'cyclone_position' THEN 'cyclone' WHEN 'fire_detection' THEN 'fire' ELSE 'tsunami' END AS key,
                        count(*)::int AS n, min(h.observed_on)::text AS "from", max(h.observed_on)::text AS "to",
                        count(*) FILTER (WHERE CASE h.kind WHEN 'earthquake' THEN h.properties->>'magnitude' WHEN 'cyclone_position' THEN coalesce(h.properties->>'windNewDelhiKt', h.properties->>'windUsaKt')
                          WHEN 'fire_detection' THEN h.properties->>'frpMw' ELSE h.properties->>'heightM' END IS NULL)::int AS missing
                 FROM hazard_records h JOIN data_sources s ON s.id = h.source_id WHERE h.kind IN ('earthquake','cyclone_position','fire_detection','tsunami_observation') GROUP BY 1
                 UNION ALL SELECT 'events', count(*)::int, min(starts_on)::text, max(ends_on)::text, NULL FROM hazard_events
                 UNION ALL SELECT 'places', count(*)::int, NULL, NULL, count(*) FILTER (WHERE name_ta IS NULL)::int FROM osm_places
                 UNION ALL SELECT 'hospitals', count(*)::int, NULL, NULL, count(*) FILTER (WHERE address IS NULL)::int FROM osm_places WHERE kind = 'hospital'
                 UNION ALL SELECT 'forecasts', count(*)::int, min(valid_on)::text, max(valid_on)::text,
                        count(*) FILTER (WHERE coalesce(seen_area_rain_mm, seen_rain_mm, seen_max_c) IS NULL)::int FROM forecast_records`,
              )
            ).rows,
        );
        counted = { at: Date.now(), data: Object.fromEntries(rows.map(({ key, ...x }) => [key, x])) };
      }
      res.set('Cache-Control', 'public, max-age=600').json({
        success: true,
        countedAt: new Date(counted.at).toISOString(),
        data: counted.data,
      });
    }),
  );
  r.get(
    '/weather',
    wrap(async (q, res) => {
      const p = at.parse(q.query);
      await send(res, 'weather', src.weather(p.lat, p.lng));
    }),
  );
  /** Chance of heavy rain from three weather models together. */
  r.get(
    '/rain',
    wrap(async (q, res) => {
      const p = at.parse(q.query);
      await send(res, 'weather', src.rain(p.lat, p.lng));
    }),
  );
  /** NOAA's forecast for the place itself. Used when Open-Meteo does not answer, and by the agents. */
  r.get(
    '/local',
    wrap(async (q, res) => {
      const p = at.parse(q.query);
      await send(res, 'gfs', src.local(p.lat, p.lng));
    }),
  );
  /** The newest measurement of a nearby airport, or null when none is near enough to speak for the place. */
  r.get(
    '/observed',
    wrap(async (q, res) => {
      const p = at.parse(q.query);
      await send(res, 'airport', src.observed(p.lat, p.lng));
    }),
  );
  r.get(
    '/soil',
    wrap(async (q, res) => {
      const p = at.parse(q.query);
      await send(res, 'soil', src.soil(p.lat, p.lng));
    }),
  );
  r.get(
    '/air',
    wrap(async (q, res) => {
      const p = at.parse(q.query);
      await send(res, 'air', src.air(p.lat, p.lng));
    }),
  );
  /** Every forecast stored for the weather stations in the last 60 days, beside what was measured. */
  r.get(
    '/forecast-record',
    wrap(async (_q, res) => {
      res
        .set('Cache-Control', 'public, max-age=300, s-maxage=300')
        .json({ success: true, data: await forecastRecord(d.db) });
    }),
  );
  /** The latest stored chances for each station, and today's chance of fire in eight forests. Read from the record, so it answers right after a start. */
  r.get(
    '/chances',
    wrap(async (_q, res) => {
      const [stations, forests] = await Promise.all([
        latestChances(f => d.db.withContext(service, f), d.now()),
        src.forestFires().catch(() => null),
      ]);
      res.set('Cache-Control', 'public, max-age=300, s-maxage=300').json({
        success: true,
        data: { ...stations, forests: forests?.data ?? null },
      });
    }),
  );
  r.get(
    '/weather/state',
    wrap(async (_q, res) => {
      await send(res, 'weather', src.state());
    }),
  );
  r.get(
    '/weather/normal',
    wrap(async (q, res) => {
      const p = at.parse(q.query);
      await send(res, 'archive', src.normal(p.lat, p.lng));
    }),
  );
  r.get(
    '/weather/past',
    wrap(async (q, res) => {
      const p = at.extend({ from: day, to: day }).parse(q.query);
      if (
        p.from < '1950-01-01' ||
        p.to < p.from ||
        Date.parse(p.to) - Date.parse(p.from) > 370 * 86_400_000 ||
        p.to >= d.now().toISOString().slice(0, 10)
      )
        throw new HttpError(400, 'bad_range', 'Choose up to one year, between 1950 and yesterday.');
      await send(res, 'archive', src.past(p.lat, p.lng, p.from, p.to));
    }),
  );
  r.get(
    '/rivers',
    wrap(async (_q, res) => {
      await send(res, 'river', src.rivers());
    }),
  );
  r.get(
    '/sea',
    wrap(async (q, res) => {
      const p = at.partial().parse(q.query);
      await send(res, 'marine', src.sea(p.lat, p.lng));
    }),
  );
  r.get(
    '/fires',
    wrap(async (_q, res) => {
      await send(res, 'fire', src.fires());
    }),
  );
  r.get(
    '/quakes',
    wrap(async (_q, res) => {
      await send(res, 'quake', src.quakes());
    }),
  );
  r.get(
    '/alerts',
    wrap(async (_q, res) => {
      await send(res, 'gdacs', src.alerts());
    }),
  );

  r.get(
    '/satellite/tile/:layer/:day/:z/:x/:y',
    wrap(async (q, res) => {
      const p = z
          .object({
            layer: z.enum(Object.keys(DAILY) as [DailyKey, ...DailyKey[]]),
            day,
            z: z.coerce.number().int().min(0).max(12),
            x: z.coerce.number().int().min(0).max(4095),
            y: z.coerce.number().int().min(0).max(4095),
          })
          .parse(q.params),
        l = DAILY[p.layer];
      if (p.z > l.zoom || p.day < l.from)
        throw new HttpError(404, 'not_found', 'No picture at this zoom or date.');
      try {
        const old = Date.parse(p.day) < d.now().getTime() - 5 * 86_400_000,
          f = await tile(l, p.day, p.z, p.x, p.y, old ? 43_200 : 180);
        res
          .type(l.ext === 'jpg' ? 'image/jpeg' : 'image/png')
          .set({
            'Cache-Control': `public, max-age=${old ? 604800 : 3600}, s-maxage=${old ? 604800 : 3600}`,
            'X-Fetched-At': f.fetchedAt,
          })
          .send(f.body);
      } catch (e) {
        fail(e);
      }
    }),
  );
  r.get(
    '/satellite/scenes',
    wrap(async (q, res) => {
      const p = at
        .extend({ from: day, to: day, cloud: z.coerce.number().min(0).max(100).default(100) })
        .parse(q.query);
      if (p.from < '2015-07-01' || p.to < p.from)
        throw new HttpError(400, 'bad_range', 'Sentinel-2 pictures start in July 2015.');
      await send(res, 'sentinel', s2.scenes(p.lat, p.lng, p.from, p.to, p.cloud));
    }),
  );
  const km = z.coerce.number().min(4).max(60).default(20),
    id = z.string().regex(SCENE_ID),
    snap = (n: number) => Math.round(n * 1000) / 1000;
  const image = async (res: Response, f: Promise<unknown>) => {
    const s = OPEN_SOURCES.sentinel;
    try {
      res.set('Cache-Control', 'public, max-age=86400, s-maxage=86400').json({
        success: true,
        source: {
          name: s.name,
          kind: s.kind,
          licence: s.licence,
          attribution: s.attribution,
          url: s.url,
          limits: s.limits,
        },
        data: await f,
      });
    } catch (e) {
      fail(e);
    }
  };
  r.get(
    '/satellite/view',
    compute,
    wrap(async (q, res) => {
      const p = at
        .extend({ scene: id, view: z.enum(Object.keys(VIEWS) as [ViewKey, ...ViewKey[]]), km })
        .parse(q.query);
      await image(res, s2.view(p.scene, p.view, snap(p.lat), snap(p.lng), p.km));
    }),
  );
  r.get(
    '/satellite/change',
    compute,
    wrap(async (q, res) => {
      const p = at.extend({ before: id, after: id, km }).parse(q.query);
      await image(res, s2.change(p.before, p.after, snap(p.lat), snap(p.lng), p.km));
    }),
  );

  /** Records that may be shown to anyone: storms (NOAA IBTrACS, public domain) and past events written from cited public documents. */
  const svc = (fn: (c: any) => Promise<any>): Promise<any> => d.db.withContext({ kind: 'service' }, fn);
  r.get(
    '/history/cyclones',
    wrap(async (q, res) => {
      const p = q.query.lat ? at.parse(q.query) : { lat: 13.0827, lng: 80.2707 };
      const rows = await svc(c =>
        c.query(
          `SELECT properties->>'sid' AS sid, max(properties->>'name') AS name, min(observed_on)::text AS "startsOn", max(observed_on)::text AS "endsOn", max(coalesce((properties->>'windNewDelhiKt')::float,(properties->>'windUsaKt')::float)) AS "windKt", round(min(ST_Distance(location::geography, ST_SetSRID(ST_MakePoint($2,$1),4326)::geography))/1000)::int AS "nearestKm" FROM hazard_records WHERE kind='cyclone_position' GROUP BY 1 HAVING min(ST_Distance(location::geography, ST_SetSRID(ST_MakePoint(79.5,11),4326)::geography)) < 900000 ORDER BY 3 DESC`,
          [snap(p.lat), snap(p.lng)],
        ),
      );
      res.set('Cache-Control', 'public, max-age=3600, s-maxage=86400').json({
        success: true,
        availability: rows.rows.length ? 'available' : 'no_data',
        source: 'NOAA IBTrACS v04r01',
        data: rows.rows,
      });
    }),
  );
  r.get(
    '/history/cyclones/:sid',
    wrap(async (q, res) => {
      const sid = z
          .string()
          .regex(/^[A-Z0-9]{13}$/)
          .parse(q.params.sid),
        rows = await svc(c =>
          c.query(
            `SELECT observed_at AS at, ST_Y(location) AS lat, ST_X(location) AS lng, (properties->>'windNewDelhiKt')::float AS "windNewDelhiKt", (properties->>'windUsaKt')::float AS "windUsaKt" FROM hazard_records WHERE kind='cyclone_position' AND properties->>'sid'=$1 ORDER BY observed_at`,
            [sid],
          ),
        );
      if (!rows.rows.length) throw new HttpError(404, 'not_found', 'This storm is not on record.');
      res.json({ success: true, data: rows.rows });
    }),
  );
  r.get(
    '/history/events',
    wrap(async (_q, res) => {
      const rows = await svc(c =>
        c.query(
          `SELECT e.slug, e.name, e.hazards, e.starts_on::text AS "startsOn", e.ends_on::text AS "endsOn", e.areas, e.facts, e.uncertainty, e.cyclone_sid AS "cycloneSid", (SELECT json_agg(json_build_object('ref', f.ref, 'organisation', f.organisation, 'title', f.title, 'url', f.url) ORDER BY f.ref) FROM hazard_event_references f WHERE f.event_id=e.id) AS refs FROM hazard_events e ORDER BY e.starts_on DESC`,
        ),
      );
      res.json({ success: true, availability: rows.rows.length ? 'available' : 'no_data', data: rows.rows });
    }),
  );
  return r;
}
