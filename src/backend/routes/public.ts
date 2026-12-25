import { Router } from 'express';
import { wrap, badRequest } from '../errors.js';
import { available, unavailableList } from '../../shared/provenance.js';
import { clampInt, uuid, type Deps } from './shared.js';

export function publicRoutes(d: Deps): Router {
  const r = Router();

  r.get('/health', (_req, res) => {
    res.json({ status: 'ok', time: d.now().toISOString() });
  });

  r.get(
    '/ready',
    wrap(async (_req, res) => {
      const database = await d.db.ping();
      const auth = Boolean(d.config.auth.issuer && (d.config.auth.jwksUrl || d.config.auth.jwtSecret));
      const ready = database && auth;
      res.status(ready ? 200 : 503).json({ ready, checks: { database, auth } });
    }),
  );

  // Everything the browser needs to know; contains no secrets (the anon key is public by design).
  r.get('/config/public', (_req, res) => {
    const a = d.config.auth;
    res.json({
      success: true,
      mode: 'operational',
      environment: d.config.env,
      auth: a.publicUrl
        ? { enabled: true, url: a.publicUrl, anonKey: a.publicAnonKey ?? null }
        : { enabled: false },
      training: d.config.training,
      demo: d.config.demo,
      features: {
        simulation: d.config.simulationEnabled,
        ai: d.ai ? d.ai.name : 'none',
        routing: Boolean(d.routing),
        reach: Boolean(d.routing?.reach),
        openData: d.config.openData.enabled,
        sms: d.providers.sms.name !== 'disabled',
        cellBroadcast: d.providers.cell_broadcast.name !== 'disabled',
        push: d.providers.push.name !== 'disabled',
      },
      notice:
        'ResQNet is an independent development project. It is not affiliated with, endorsed by, or authorised by any government body and issues no official alerts. In an emergency call 112.',
    });
  });

  r.get(
    '/areas',
    wrap(async (req, res) => {
      const level = typeof req.query.level === 'string' ? req.query.level : null;
      const parent = typeof req.query.parentId === 'string' ? req.query.parentId : null;
      if (parent && !uuid.safeParse(parent).success) throw badRequest('parentId must be a UUID');
      const rows = await d.db.withContext({ kind: 'anon' }, q =>
        q.query(
          `SELECT id, level, parent_id AS "parentId", name, name_local AS "nameLocal", code_system AS "codeSystem",
              official_code AS "officialCode", verification, (geom IS NOT NULL) AS "hasBoundary"
       FROM admin_areas WHERE ($1::admin_level IS NULL OR level = $1::admin_level) AND ($2::uuid IS NULL OR parent_id = $2::uuid)
       ORDER BY name LIMIT 500`,
          [level, parent],
        ),
      );
      res.json(available(rows.rows, undefined, 'no_administrative_areas_loaded'));
    }),
  );

  r.get(
    '/facilities',
    wrap(async (req, res) => {
      const kind = typeof req.query.kind === 'string' ? req.query.kind : null;
      const rows = await d.db.withContext({ kind: 'anon' }, q =>
        q.query(
          `SELECT id, kind, name, area_id AS "areaId", ST_Y(location) AS lat, ST_X(location) AS lng, verification,
              operational_status AS "operationalStatus", capacity_total AS "capacityTotal",
              capacity_available AS "capacityAvailable", capacity_as_of AS "capacityAsOf", source_id AS "sourceId", updated_at AS "updatedAt"
       FROM public_facilities WHERE ($1::facility_kind IS NULL OR kind = $1::facility_kind) ORDER BY name LIMIT 500`,
          [kind],
        ),
      );
      res.json(available(rows.rows, undefined, 'no_verified_facilities_loaded'));
    }),
  );

  r.get(
    '/reports/public',
    wrap(async (_req, res) => {
      const rows = await d.db.withContext({ kind: 'anon' }, q =>
        q.query(
          `SELECT id, hazard_type AS "hazardType", status, public_summary AS "summary", area_id AS "areaId",
              ST_Y(approx_location) AS lat, ST_X(approx_location) AS lng, created_at AS "createdAt"
       FROM public_reports ORDER BY created_at DESC LIMIT 200`,
        ),
      );
      res.json({
        ...available(rows.rows, undefined, 'no_human_verified_reports'),
        locationPrecision: 'approximate_1km_grid',
      });
    }),
  );

  // Observations (weather, gauges, alerts, hazard boundaries) from ingested, licence-cleared sources only.
  r.get(
    '/observations',
    wrap(async (req, res) => {
      const type = typeof req.query.type === 'string' ? req.query.type.slice(0, 80) : null;
      const limit = clampInt(req.query.limit, 100, 1, 500);
      let rows;
      try {
        rows = await d.db.withContext({ kind: 'anon' }, q =>
          q.query(
            `SELECT id, source_id AS "sourceId", source_url AS "sourceUrl", record_type AS "recordType", payload,
                ST_AsGeoJSON(geom)::jsonb AS geometry, area_id AS "areaId", geographic_coverage AS "geographicCoverage",
                spatial_resolution AS "spatialResolution", observed_at AS "observedAt", published_at AS "publishedAt",
                ingested_at AS "ingestedAt", expires_at AS "expiresAt", verification, schema_version AS "schemaVersion",
                licence, quality_flags AS "qualityFlags", missing_fields AS "missingFields"
         FROM public_data_records WHERE ($1::text IS NULL OR record_type = $1) ORDER BY observed_at DESC NULLS LAST LIMIT $2`,
            [type, limit],
          ),
        );
      } catch {
        return void res.status(503).json(unavailableList('database_unavailable'));
      }
      // freshness is derived per record by the client with displayState(); the server never labels "current".
      res.json({
        ...available(rows.rows, undefined, 'no_source_ingested'),
        freshnessNote:
          'Evaluate each record with its own expiresAt; records without expiresAt have unknown freshness.',
      });
    }),
  );

  return r;
}
