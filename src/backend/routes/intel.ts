import { Router } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { gzip as gzipCb } from 'node:zlib';
import { promisify } from 'node:util';
import { z } from 'zod';
import { requireAuth, requirePermission } from '../auth.js';
import { wrap } from '../errors.js';
import { HAZARDS } from '../../shared/hazards.js';
import type { Deps } from './shared.js';
import { createTiles } from '../services/tiles.js';

/** Off the main thread, so other visitors are not kept waiting. */
const gzip = promisify(gzipCb);
const INTEL_NOTICE =
  'Historical and supplementary information for analysis. Not a warning, forecast or current situation report. Records from NASA, NOAA, USGS, Copernicus and OpenStreetMap are not Government of India observations.';
const KINDS = ['earthquake', 'cyclone_position', 'tsunami_observation', 'fire_detection'] as const;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

/** Openly licensed map layers for everyone. Served from this machine (BASEMAP_DIR); no tile server is contacted. */
export function basemapRoutes(mapsDir?: string, mapsUrl?: string): Router {
  const tiles = createTiles(mapsDir, mapsUrl);
  const r = Router();
  const cache = new Map<string, Buffer>();
  r.get(
    '/basemap/tiles/info',
    wrap(async (_req, res) => {
      const i = await tiles.info();
      if (!i)
        return void res.json({
          success: true,
          availability: 'unavailable',
          reason: 'This map layer is not installed on this server.',
          data: null,
        });
      res.set('Cache-Control', 'public, max-age=3600, s-maxage=3600').json({ success: true, data: i });
    }),
  );
  r.get(
    '/basemap/tiles/:z/:x/:y',
    wrap(async (req, res) => {
      const p = z
        .object({
          z: z.coerce.number().int().min(0).max(14),
          x: z.coerce.number().int().min(0),
          y: z.coerce.number().int().min(0),
        })
        .parse(req.params);
      const b = await tiles.tile(p.z, p.x, p.y);
      if (!b)
        return void res.status(404).json({
          success: false,
          availability: 'unavailable',
          reason: 'This map layer is not installed on this server.',
        });
      res
        .type('application/x-protobuf')
        .set('Cache-Control', 'public, max-age=604800, s-maxage=604800')
        .set('Content-Encoding', 'gzip')
        .send(await gzip(b)); // an empty tile is a real answer: nothing is mapped there
    }),
  );
  r.get(
    '/basemap/:layer',
    wrap(async (req, res) => {
      const layer = z
        .enum([
          'states',
          'coast',
          'rivers',
          'lakes',
          'places',
          'osm-roads',
          'osm-waterways',
          'osm-waterbodies',
          'osm-districts',
          'osm-rail',
          'osm-footprints',
          'osm-infrastructure',
          'terrain',
          'terrain-grid.bin',
          'terrain-hillshade.png',
          'satellite',
          'satellite-chennai.webp',
          'satellite-chennai-detail.webp',
        ])
        .parse(req.params.layer);
      const dir = process.env.BASEMAP_DIR;
      let body = cache.get(layer);
      if (!body && dir) {
        try {
          body = await gzip(
            await fs.readFile(path.join(dir, layer.includes('.') ? layer : `${layer}.geojson`)),
          );
          cache.set(layer, body);
        } catch {
          /* reported below */
        }
      }
      if (!body) {
        res.status(404).json({
          success: false,
          availability: 'unavailable',
          reason: 'This map layer is not installed on this server.',
        });
        return;
      }
      // Every browser that can run the app accepts gzip; the layers are only stored compressed.
      res
        .type(
          layer.endsWith('.png')
            ? 'image/png'
            : layer.endsWith('.webp')
              ? 'image/webp'
              : layer.endsWith('.bin')
                ? 'application/octet-stream'
                : 'application/json',
        )
        .set({ 'Content-Encoding': 'gzip', 'Cache-Control': 'public, max-age=86400, s-maxage=86400' })
        .send(body);
    }),
  );
  return r;
}

export function intelRoutes(d: Deps): Router {
  const r = Router();
  r.use(requireAuth, requirePermission('intel.read', d.audit));
  const svc = (fn: (c: any) => Promise<any>): Promise<any> => d.db.withContext({ kind: 'service' }, fn);

  r.get(
    '/hazards',
    wrap(async (_req, res) => {
      const counts = await svc(c =>
        c.query(
          `SELECT h.kind, ds.organisation, ds.name AS source, ds.classification, count(*)::int AS records, min(h.observed_on)::text AS first, max(h.observed_on)::text AS last FROM hazard_records h JOIN data_sources ds ON ds.id=h.source_id GROUP BY 1,2,3,4 ORDER BY 1,3`,
        ),
      );
      res.json({ success: true, notice: INTEL_NOTICE, hazards: HAZARDS, holdings: counts.rows });
    }),
  );

  r.get(
    '/events',
    wrap(async (_req, res) => {
      const rows = await svc(c =>
        c.query(`SELECT e.slug, e.name, e.hazards, e.starts_on::text AS "startsOn", e.ends_on::text AS "endsOn", e.dates_basis AS "datesBasis", e.areas, e.facts, e.uncertainty, e.evidence, e.cyclone_sid AS "cycloneSid",
        (SELECT json_agg(json_build_object('ref', f.ref, 'organisation', f.organisation, 'title', f.title, 'url', f.url, 'authority', f.authority, 'excerpt', f.excerpt) ORDER BY f.ref) FROM hazard_event_references f WHERE f.event_id=e.id) AS refs,
        (SELECT json_agg(json_build_object('quantity', q.quantity, 'readings', q.n, 'stations', q.st)) FROM (SELECT quantity, count(*)::int n, count(DISTINCT station_id)::int st FROM hydro_observations o WHERE o.observed_local >= e.starts_on AND o.observed_local < e.ends_on + 1 GROUP BY 1) q) AS hydrology
      FROM hazard_events e ORDER BY e.starts_on DESC`),
      );
      res.json({
        success: true,
        notice: INTEL_NOTICE,
        availability: rows.rows.length ? 'available' : 'no_data',
        data: rows.rows,
      });
    }),
  );

  r.get(
    '/records',
    wrap(async (req, res) => {
      const p = z
        .object({
          kind: z.enum(KINDS),
          from: day.optional(),
          to: day.optional(),
          sid: z
            .string()
            .regex(/^[A-Z0-9]{13}$/)
            .optional(),
          limit: z.coerce.number().int().min(1).max(5000).default(2000),
        })
        .strict()
        .parse(req.query);
      const v = [p.kind, p.from ?? '0001-01-01', p.to ?? '9999-12-31', p.sid ?? null];
      const where = `h.kind=$1 AND h.observed_on BETWEEN $2 AND $3 AND ($4::text IS NULL OR h.properties->>'sid' = $4)`;
      const out = await svc(async c => ({
        total: (await c.query(`SELECT count(*)::int n FROM hazard_records h WHERE ${where}`, v)).rows[0].n,
        rows: (
          await c.query(
            `SELECT h.record_id AS id, h.observed_at AS "observedAt", h.observed_on::text AS "observedOn", ST_Y(h.location) AS lat, ST_X(h.location) AS lon, h.properties, ds.organisation AS source, (ds.classification::text LIKE 'official%') AS official
        FROM hazard_records h JOIN data_sources ds ON ds.id=h.source_id WHERE ${where} ORDER BY h.observed_on DESC, h.observed_at DESC LIMIT $5`,
            [...v, p.limit],
          )
        ).rows,
      }));
      res.json({
        success: true,
        notice: INTEL_NOTICE,
        total: out.total,
        shown: out.rows.length,
        data: out.rows,
      });
    }),
  );
  r.get(
    '/cyclones',
    wrap(async (_req, res) => {
      const rows = await svc(c =>
        c.query(`SELECT properties->>'sid' AS sid, max(properties->>'name') AS name, min(observed_on)::text AS "startsOn", max(observed_on)::text AS "endsOn", count(*)::int AS positions, max((properties->>'windNewDelhiKt')::float) AS "maxWindNewDelhiKt", max((properties->>'windUsaKt')::float) AS "maxWindUsaKt"
      FROM hazard_records WHERE kind='cyclone_position' GROUP BY 1 ORDER BY 3 DESC`),
      );
      res.json({ success: true, notice: INTEL_NOTICE, data: rows.rows });
    }),
  );
  r.get(
    '/fire-counts',
    wrap(async (_req, res) => {
      const rows = await svc(c =>
        c.query(
          `SELECT extract(year FROM observed_on)::int AS year, extract(month FROM observed_on)::int AS month, count(*)::int AS n FROM hazard_records WHERE kind='fire_detection' GROUP BY 1,2 ORDER BY 1,2`,
        ),
      );
      res.json({ success: true, notice: INTEL_NOTICE, data: rows.rows });
    }),
  );

  /** Files written by scripts/science (SCIENCE_DIR). Without them the analysis is reported as unavailable, never substituted. */
  const file = async (name: string) => {
    const dir = process.env.SCIENCE_DIR;
    if (!dir) return null;
    try {
      return await fs.readFile(path.join(dir, name));
    } catch {
      return null;
    }
  };
  r.get(
    '/science/:product',
    wrap(async (req, res) => {
      const p = z
        .enum([
          's1-flood-2015',
          's2-reservoirs-2019',
          'exposure-2015',
          'terrain',
          'climate-power',
          'ml-river-gap',
          'infrastructure',
        ])
        .parse(req.params.product);
      const b = await file(`${p}.json`);
      if (!b) {
        res.status(404).json({
          success: false,
          availability: 'unavailable',
          reason: 'This analysis has not been produced on this server.',
        });
        return;
      }
      res.json({
        success: true,
        availability: 'available',
        verification: 'unverified',
        notice: INTEL_NOTICE,
        result: JSON.parse(b.toString('utf8')),
      });
    }),
  );
  r.get(
    '/science-image/:name',
    wrap(async (req, res) => {
      const n = z
        .string()
        .regex(/^(s1|s2|terrain)-[a-z0-9-]{1,40}\.png$/)
        .parse(req.params.name);
      const b = await file(n);
      if (!b) {
        res.status(404).json({ success: false, availability: 'unavailable', reason: 'Image not present.' });
        return;
      }
      res.type('image/png').set('Cache-Control', 'private, max-age=3600').send(b);
    }),
  );
  return r;
}
