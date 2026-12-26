import { Router, raw } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, requireScope, requireTechnical } from '../auth.js';
import { auditIn } from '../audit.js';
import { HttpError, notFound, wrap, badRequest, forbidden } from '../errors.js';
import { available } from '../../shared/provenance.js';
import { idParam, uuid, lat, lng, clampInt, type Deps } from './shared.js';
import type { Queryable } from '../db.js';
import { runSource, storeObservation, type SourceConfig } from '../ingest/pipeline.js';
import {
  previewImport,
  commitImport,
  rollbackImport,
  ImportError,
  type ImportKind,
  type ImportFormat,
} from '../ingest/importer.js';
import { validateObservation, errorsOf, stableHash, OBS_TYPES } from '../ingest/quality.js';

const NOTICE =
  'Official alert relayed verbatim from the issuing authority. ResQNet has not independently verified it and is not the issuer. Follow instructions from official channels; in an emergency call 112.';

const MADE_UP = /\(made up\)$/;
/** Coverage is measured per dataset and per district. A boundary alone never implies readiness. */
async function computeCoverage(q: Queryable, expectedDistricts: number, detail: boolean) {
  const districts = (
    await q.query(`
    SELECT a.id, a.name, a.official_code AS "officialCode", a.code_system AS "codeSystem", a.verification, (a.geom IS NOT NULL) AS "hasGeometry", a.valid_from AS "validFrom", a.boundary_version AS "boundaryVersion",
           (SELECT count(*)::int FROM facilities f WHERE f.verification='verified' AND f.area_id IN (SELECT id FROM admin_areas c WHERE c.id = a.id OR app.area_covers(a.id, c.id))) AS "verifiedFacilities",
           (SELECT count(*)::int FROM public_active_alerts p WHERE a.id = ANY(p.area_ids)) AS "activeOfficialAlerts"
    FROM admin_areas a WHERE a.level='district' AND a.valid_to IS NULL AND a.verification <> 'quarantined' ORDER BY a.name`)
  ).rows;
  const datasets = (
    await q.query(`
    SELECT d.id, d.key, d.name, d.record_type AS "recordType", d.hazards, s.id AS "sourceId", s.organisation, s.classification, s.licence, s.access_status AS "accessStatus", s.enabled, s.freshness_window_seconds AS "freshnessWindowSeconds",
           count(r.id) FILTER (WHERE r.verification='verified')::int AS "verifiedRecords", count(r.id)::int AS "totalRecords",
           count(r.id) FILTER (WHERE r.verification='quarantined')::int AS "quarantinedRecords",
           max(r.observed_at) AS "latestObservedAt", max(r.ingested_at) AS "latestIngestedAt",
           count(r.id) FILTER (WHERE r.expires_at IS NOT NULL AND r.expires_at < now())::int AS "expiredRecords",
           count(r.id) FILTER (WHERE r.expires_at IS NULL)::int AS "unknownFreshnessRecords"
    FROM dataset_definitions d JOIN data_sources s ON s.id = d.source_id LEFT JOIN data_records r ON r.dataset_id = d.id
    WHERE s.is_synthetic = false GROUP BY d.id, s.id ORDER BY d.name`)
  ).rows;
  const byDistrict = (
    await q.query(`
    SELECT a.id AS "areaId", d.key, d.record_type AS "recordType", count(r.id)::int AS records, max(r.observed_at) AS "latestObservedAt"
    FROM admin_areas a JOIN dataset_definitions d ON true JOIN data_sources s ON s.id=d.source_id AND s.is_synthetic=false
    LEFT JOIN data_records r ON r.dataset_id=d.id AND r.verification='verified' AND r.licence IN ('open_licence_confirmed','permission_granted') AND r.area_id IS NOT NULL AND (r.area_id = a.id OR app.area_covers(a.id, r.area_id))
    WHERE a.level='district' AND a.valid_to IS NULL GROUP BY a.id, d.id`)
  ).rows;
  const verifiedBoundaries = districts.filter(
    (x: any) => x.verification === 'verified' && x.hasGeometry && !MADE_UP.test(x.name),
  ).length; // practice areas have boxes that somebody invented; they are never counted as verified
  const out: any = {
    expectedDistricts,
    districtsKnown: districts.length,
    districtsWithVerifiedBoundary: verifiedBoundaries,
    readinessNote:
      'A verified boundary says only that the district can be located. It says nothing about hazard data, facilities or alert coverage; see per-dataset figures.',
    districts: districts.map((d: any) => ({
      ...d,
      datasets: byDistrict
        .filter((b: any) => b.areaId === d.id)
        .map((b: any) => ({
          key: b.key,
          recordType: b.recordType,
          verifiedRecords: b.records,
          latestObservedAt: b.latestObservedAt,
          status: b.records ? 'has_verified_records' : 'no_verified_records',
        })),
    })),
    datasets,
    hazards: Object.entries(
      datasets.reduce(
        (m: Record<string, { datasets: number; withVerifiedRecords: number }>, d: any) => {
          for (const h of d.hazards.length ? d.hazards : ['unclassified']) {
            m[h] ??= { datasets: 0, withVerifiedRecords: 0 };
            m[h].datasets++;
            if (d.verifiedRecords > 0) m[h].withVerifiedRecords++;
          }
          return m;
        },
        {} as Record<string, { datasets: number; withVerifiedRecords: number }>,
      ),
    ).map(([hazard, v]) => ({
      hazard,
      datasets: (v as any).datasets,
      withVerifiedRecords: (v as any).withVerifiedRecords,
    })),
  };
  if (detail) {
    out.sources = (await q.query('SELECT * FROM source_health ORDER BY organisation, name')).rows;
    out.facilityRegistry = (
      await q.query(`SELECT count(*)::int AS total, count(*) FILTER (WHERE verification='verified')::int AS verified, count(*) FILTER (WHERE verification='unverified')::int AS unverified,
        count(*) FILTER (WHERE location IS NULL)::int AS "addressOnly", count(*) FILTER (WHERE area_id IS NULL)::int AS "noAreaAttribution", count(registered_capacity)::int AS "withRegisteredCapacity",
        count(capacity_available)::int AS "withLiveAvailability", count(operational_status)::int AS "withKnownOperationalStatus" FROM facilities`)
    ).rows[0];
    out.evidenceStages = (
      await q.query(`SELECT count(*)::int AS discovered, count(access_verified_at)::int AS "accessVerified", count(licence_checked_at)::int AS "licenceChecked",
        count(*) FILTER (WHERE licence IN ('open_licence_confirmed','permission_granted'))::int AS "licenceAllowsUse", count(downloaded_at)::int AS downloaded, count(schema_validated_at)::int AS "schemaValidated",
        count(quality_validated_at)::int AS "qualityValidated", count(imported_at)::int AS imported, count(approved_at)::int AS approved, count(blocked_reason)::int AS blocked FROM dataset_evidence`)
    ).rows[0];
    out.quarantine = (
      await q.query(
        `SELECT count(*) FILTER (WHERE status='open')::int AS open, count(*)::int AS total FROM ingest_quarantine`,
      )
    ).rows[0];
    out.openQualityIssues = (
      await q.query(
        `SELECT code, count(*)::int AS n FROM data_quality_issues WHERE resolved_at IS NULL GROUP BY code ORDER BY n DESC LIMIT 20`,
      )
    ).rows;
    out.blockedSources = (
      await q.query(
        `SELECT organisation, name, access_status AS "accessStatus", licence, required_approval AS "requiredApproval" FROM data_sources WHERE is_synthetic=false AND (access_status <> 'dataset_accessible' OR licence NOT IN ('open_licence_confirmed','permission_granted')) ORDER BY organisation, name`,
      )
    ).rows;
  }
  return out;
}

export function dataPublicRoutes(d: Deps): Router {
  const r = Router();

  r.get(
    '/sources',
    wrap(async (_req, res) => {
      const rows = await d.db.withContext({ kind: 'anon' }, q =>
        q.query(`SELECT * FROM public_data_sources ORDER BY organisation, name LIMIT 500`),
      );
      res.json({
        ...available(rows.rows, undefined, 'no_sources_registered'),
        note: 'Source accessibility is not dataset availability. See accessStatus and licence for each source.',
      });
    }),
  );

  r.get(
    '/alerts/active',
    wrap(async (req, res) => {
      const areaId = typeof req.query.areaId === 'string' ? req.query.areaId : null;
      if (areaId && !uuid.safeParse(areaId).success) throw badRequest('areaId must be a UUID');
      const rows = await d.db.withContext({ kind: 'anon' }, q =>
        q.query(
          `SELECT id, identifier, sender, sent_at AS "sentAt", event, category, urgency, severity, certainty, effective_at AS "effectiveAt", onset_at AS "onsetAt", expires_at AS "expiresAt",
              headline, description, instruction, language, area_desc AS "areaDesc", geocodes, area_ids AS "areaIds", ST_AsGeoJSON(polygon)::json AS polygon, source_id AS "sourceId", source_url AS "sourceUrl", last_seen_at AS "lastSeenAt"
       FROM public_active_alerts WHERE ($1::uuid IS NULL OR $1::uuid = ANY(area_ids)) ORDER BY sent_at DESC LIMIT 200`,
          [areaId],
        ),
      );
      const connected = rows.rowCount
        ? true
        : (
            await d.db.withContext({ kind: 'anon' }, q =>
              q.query(
                `SELECT EXISTS (SELECT 1 FROM public_data_sources WHERE enabled AND classification = 'official_warning') AS on`,
              ),
            )
          ).rows[0].on;
      res.json({
        ...available(
          rows.rows,
          undefined,
          connected ? 'no_active_official_alerts_in_ingested_sources' : 'no_official_alert_feed_is_connected',
        ),
        connected,
        relayedOfficialAlerts: true,
        verifiedByResQNet: false,
        notice: NOTICE,
        caveat:
          'Absence of alerts here does NOT mean there is no hazard: only alerts from enabled, licence-cleared sources that ResQNet has ingested can appear, and the source may be delayed or down.',
      });
    }),
  );

  r.get(
    '/areas/lookup',
    wrap(async (req, res) => {
      const la = lat.safeParse(Number(req.query.lat)),
        lo = lng.safeParse(Number(req.query.lng));
      if (!la.success || !lo.success) throw badRequest('lat and lng are required and must be within India');
      const rows = await d.db.withContext({ kind: 'anon' }, q =>
        q.query('SELECT * FROM app.areas_at_point($1,$2)', [lo.data, la.data]),
      );
      if (!rows.rowCount)
        return void res.json({
          success: true,
          availability: 'no_data',
          reason: 'no_verified_boundary_covers_this_point',
          data: [],
          note: 'No verified administrative boundary is loaded for this location. That is a coverage gap, not a statement about the location.',
        });
      const deepest = rows.rows[0].depth;
      const atDeepest = rows.rows.filter((x: any) => x.depth === deepest);
      res.json({
        success: true,
        availability: 'available',
        ambiguous: atDeepest.length > 1,
        data: rows.rows,
        note:
          atDeepest.length > 1
            ? 'Overlapping boundaries at the same level: the area is ambiguous and must not be auto-selected.'
            : undefined,
      });
    }),
  );

  // Verified, current boundaries as GeoJSON. Display simplification is optional, explicit and labelled; stored geometry is never altered.
  r.get(
    '/areas/geojson',
    wrap(async (req, res) => {
      const level = typeof req.query.level === 'string' ? req.query.level : 'district';
      if (!['state', 'district', 'taluk', 'urban_local_body', 'ward', 'village'].includes(level))
        throw badRequest('invalid level');
      const parent = typeof req.query.parentId === 'string' ? req.query.parentId : null;
      if (parent && !uuid.safeParse(parent).success) throw badRequest('parentId must be a UUID');
      const bbox = typeof req.query.bbox === 'string' ? req.query.bbox.split(',').map(Number) : null;
      if (bbox && (bbox.length !== 4 || bbox.some(n => !Number.isFinite(n))))
        throw badRequest('bbox must be minLng,minLat,maxLng,maxLat');
      const tol = Math.min(Math.max(Number(req.query.simplify ?? 0) || 0, 0), 0.05);
      const rows = await d.db.withContext({ kind: 'anon' }, q =>
        q.query(
          `SELECT a.id, a.name, a.level, a.official_code AS "officialCode", a.code_system AS "codeSystem", a.boundary_version AS "boundaryVersion", a.valid_from AS "validFrom",
              s.organisation AS "sourceOrganisation", s.name AS "sourceName", s.website AS "sourceWebsite", s.licence,
              ST_AsGeoJSON(CASE WHEN $4::float8 > 0 THEN ST_SimplifyPreserveTopology(a.geom, $4) ELSE a.geom END, 6)::json AS geometry
       FROM admin_areas a LEFT JOIN public_data_sources s ON s.id = a.source_id
       WHERE a.level = $1::admin_level AND a.verification = 'verified' AND a.valid_to IS NULL AND a.geom IS NOT NULL
         AND ($2::uuid IS NULL OR a.parent_id = $2::uuid) AND ($3::float8[] IS NULL OR a.geom && ST_MakeEnvelope($3[1],$3[2],$3[3],$3[4],4326))
       ORDER BY a.name LIMIT 500`,
          [level, parent, bbox, tol],
        ),
      );
      res.json({
        type: 'FeatureCollection',
        availability: rows.rowCount ? 'available' : 'no_data',
        reason: rows.rowCount ? undefined : 'no_verified_boundaries_loaded',
        displaySimplification:
          tol > 0
            ? {
                tolerance_degrees: tol,
                note: 'Display only; not for legal or operational boundary decisions.',
              }
            : null,
        features: rows.rows.map((x: any) => ({
          type: 'Feature',
          id: x.id,
          geometry: x.geometry,
          properties: {
            name: x.name,
            level: x.level,
            officialCode: x.officialCode,
            codeSystem: x.codeSystem,
            boundaryVersion: x.boundaryVersion,
            validFrom: x.validFrom,
            source: `${x.sourceOrganisation ?? 'unknown'}${x.sourceName ? ' - ' + x.sourceName : ''}`,
            licence: x.licence,
          },
        })),
      });
    }),
  );

  /** Where each dataset actually is in the acquisition pipeline. Stages are independent: "downloaded" never implies "approved". */
  r.get(
    '/evidence',
    wrap(async (_req, res) => {
      const rows = await d.db.withContext({ kind: 'anon' }, q =>
        q.query('SELECT * FROM public_dataset_evidence ORDER BY authority, title LIMIT 500'),
      );
      res.json({
        ...available(rows.rows, undefined, 'no_datasets_discovered'),
        note: 'A dataset appearing here has been discovered, not approved. Only rows with approved = true are cleared for the use shown in approvedFor.',
      });
    }),
  );

  r.get(
    '/coverage',
    wrap(async (_req, res) => {
      const out = await d.db.withContext({ kind: 'service' }, q =>
        computeCoverage(q, d.config.expectedDistricts, false),
      );
      res.json({ success: true, ...out });
    }),
  );
  return r;
}

const srcBody = z
  .object({
    organisation: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    classification: z.enum([
      'official_observation',
      'official_forecast',
      'official_warning',
      'official_reference',
      'official_historical',
      'agency_submission',
      'citizen_reported',
      'third_party_observation',
      'third_party_modelled',
    ]),
    website: z.string().url().max(300).optional(),
    datasetUrl: z.string().url().max(500).optional(),
    description: z.string().max(600).optional(),
    accessMethod: z
      .enum([
        'rest_api',
        'rss',
        'atom',
        'cap_xml',
        'sachet_index',
        'csv',
        'json',
        'geojson',
        'gis_archive',
        'manual_import',
        'none',
      ])
      .optional(),
    authRequired: z.boolean().optional(),
    credentialEnv: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]{2,63}$/)
      .optional(),
    geographicCoverage: z.string().max(300).optional(),
    temporalCoverage: z.string().max(300).optional(),
    accessStatus: z
      .enum([
        'unverified',
        'homepage_only',
        'dataset_accessible',
        'requires_credentials',
        'requires_approval',
        'blocked',
        'retired',
      ])
      .optional(),
    accessVerifiedOn: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    accessEvidence: z.string().max(600).optional(),
    licence: z
      .enum(['unknown', 'open_licence_confirmed', 'restricted', 'permission_required', 'permission_granted'])
      .optional(),
    licenceNote: z.string().max(600).optional(),
    updateCadenceNote: z.string().max(300).optional(),
    requiredApproval: z.string().max(400).optional(),
    contactChannel: z.string().max(300).optional(),
    knownLimitations: z.string().max(800).optional(),
    allowedHosts: z
      .array(z.string().regex(/^[a-z0-9.-]+$/))
      .max(10)
      .optional(),
    pollIntervalSeconds: z.number().int().min(60).max(86400).optional(),
    freshnessWindowSeconds: z.number().int().min(1).optional(),
    rawRetention: z.enum(['hash_only', 'store_raw']).optional(),
    enabled: z.boolean().optional(),
  })
  .strict();
const COLS: Record<string, string> = {
  organisation: 'organisation',
  name: 'name',
  classification: 'classification',
  website: 'website',
  datasetUrl: 'dataset_url',
  description: 'description',
  accessMethod: 'access_method',
  authRequired: 'auth_required',
  credentialEnv: 'credential_env',
  geographicCoverage: 'geographic_coverage',
  temporalCoverage: 'temporal_coverage',
  accessStatus: 'access_status',
  accessVerifiedOn: 'access_verified_on',
  accessEvidence: 'access_evidence',
  licence: 'licence',
  licenceNote: 'licence_note',
  updateCadenceNote: 'update_cadence_note',
  requiredApproval: 'required_approval',
  contactChannel: 'contact_channel',
  knownLimitations: 'known_limitations',
  allowedHosts: 'allowed_hosts',
  pollIntervalSeconds: 'poll_interval_seconds',
  freshnessWindowSeconds: 'freshness_window_seconds',
  rawRetention: 'raw_retention',
  enabled: 'enabled',
};
const pgFail = (e: unknown): never => {
  const x = e as { code?: string; message?: string; constraint?: string };
  if (x.code === '23514')
    throw new HttpError(422, 'constraint_violation', `Rejected by data rule: ${x.constraint ?? 'check'}`);
  if (x.code === '23505') throw new HttpError(409, 'duplicate', 'Already exists');
  throw e;
};

export function dataAdminRoutes(d: Deps): Router {
  const r = Router();
  r.use(requireAuth);
  const need = (p: string) => requirePermission(p, d.audit);
  // Jurisdiction: a permission alone is never enough for data operations; the target's scope must be covered by the caller's assignment.
  const sourceScope = async (req: any) =>
    (
      await d.db.withContext({ kind: 'service' }, q =>
        q.query('SELECT scope_area_id FROM data_sources WHERE id=$1', [idParam(req)]),
      )
    ).rows[0]?.scope_area_id ?? null;
  const batchScope = async (batchId: unknown) =>
    (typeof batchId === 'string' && uuid.safeParse(batchId).success
      ? (
          await d.db.withContext({ kind: 'service' }, q =>
            q.query('SELECT scope_area_id FROM import_batches WHERE id=$1', [batchId]),
          )
        ).rows[0]?.scope_area_id
      : null) ?? null;
  const scoped = (perm: string, resolve: (req: any) => Promise<string | null>) => [
    need(perm),
    requireScope(d.db, d.audit, perm, resolve),
  ];

  r.get(
    '/sources',
    need('datasources.manage'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext({ kind: 'service' }, q =>
        q.query(
          `SELECT s.*, h.last_attempt_at, h.last_success_at, h.failures_in_last_20, h.last_status, h.last_error_class FROM data_sources s JOIN source_health h ON h.source_id = s.id ORDER BY s.organisation, s.name LIMIT 500`,
        ),
      );
      res.json(available(rows.rows, undefined, 'no_sources_registered'));
    }),
  );
  r.post(
    '/sources',
    need('datasources.manage'),
    requireTechnical(d.db, d.audit, 'datasources.manage'),
    wrap(async (req, res) => {
      const b = srcBody.parse(req.body);
      const cols = Object.keys(b);
      try {
        const id = await d.db.withContext({ kind: 'service' }, async q => {
          const ins = await q.query(
            `INSERT INTO data_sources (${cols.map(c => COLS[c]).join(',')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(',')}) RETURNING id`,
            cols.map(c => (b as any)[c]),
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'datasource.registered',
            targetType: 'data_source',
            targetId: ins.rows[0].id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { enabled: b.enabled ?? false },
          });
          return ins.rows[0].id;
        });
        res.status(201).json({ success: true, id });
      } catch (e) {
        pgFail(e);
      }
    }),
  );
  r.patch(
    '/sources/:id',
    need('datasources.manage'),
    requireTechnical(d.db, d.audit, 'datasources.manage'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const b = srcBody.partial().strict().parse(req.body);
      const cols = Object.keys(b);
      if (!cols.length) throw badRequest('nothing to update');
      try {
        await d.db.withContext({ kind: 'service' }, async q => {
          const u = await q.query(
            `UPDATE data_sources SET ${cols.map((c, i) => `${COLS[c]} = $${i + 2}`).join(', ')} WHERE id = $1 RETURNING id`,
            [id, ...cols.map(c => (b as any)[c])],
          );
          if (!u.rowCount) throw notFound('Source');
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'datasource.updated',
            targetType: 'data_source',
            targetId: id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { fields: cols },
          });
        });
        res.json({ success: true });
      } catch (e) {
        pgFail(e);
      }
    }),
  );

  r.get(
    '/runs',
    need('datasources.manage'),
    wrap(async (req, res) => {
      const sid =
        typeof req.query.sourceId === 'string' && uuid.safeParse(req.query.sourceId).success
          ? req.query.sourceId
          : null;
      const rows = await d.db.withContext({ kind: 'service' }, q =>
        q.query(
          `SELECT id, source_id AS "sourceId", trigger, started_at AS "startedAt", finished_at AS "finishedAt", status, http_status AS "httpStatus", bytes_received AS bytes, items_seen AS seen, items_stored AS stored, items_duplicate AS duplicate, items_quarantined AS quarantined, error_class AS "errorClass", error_detail AS "errorDetail" FROM ingestion_runs WHERE ($1::uuid IS NULL OR source_id=$1) ORDER BY started_at DESC LIMIT $2`,
          [sid, clampInt(req.query.limit, 50, 1, 200)],
        ),
      );
      res.json(available(rows.rows, undefined, 'no_ingestion_runs_yet'));
    }),
  );
  r.get(
    '/health',
    need('datasources.manage'),
    wrap(async (_req, res) => {
      const rows = await d.db.withContext({ kind: 'service' }, q =>
        q.query('SELECT * FROM source_health ORDER BY organisation, name'),
      );
      res.json(available(rows.rows, undefined, 'no_sources_registered'));
    }),
  );
  r.get(
    '/coverage',
    need('datasources.manage'),
    wrap(async (_req, res) => {
      res.json({
        success: true,
        ...(await d.db.withContext({ kind: 'service' }, q =>
          computeCoverage(q, d.config.expectedDistricts, true),
        )),
      });
    }),
  );

  r.post(
    '/sources/:id/run',
    ...scoped('ingest.run', sourceScope),
    wrap(async (req, res) => {
      const id = idParam(req);
      if (!d.config.ingestDatabaseUrl)
        return void res.status(503).json({
          success: false,
          availability: 'unavailable',
          error: {
            code: 'ingest_not_configured',
            message: 'No ingestion database role is configured (INGEST_DATABASE_URL).',
          },
        });
      const out = await runSource(d.ingestDb, id, { trigger: 'manual', triggeredBy: req.principal!.id });
      await d.audit.record({
        actorId: req.principal!.id,
        action: 'ingest.run',
        targetType: 'data_source',
        targetId: id,
        outcome: out.status === 'failed' ? 'failure' : 'success',
        requestId: req.requestId,
        meta: { status: out.status, errorClass: out.errorClass },
      });
      res
        .status(out.status === 'failed' ? 502 : out.status === 'skipped_throttled' ? 429 : 200)
        .json({ success: out.status !== 'failed' && out.status !== 'skipped_throttled', ...out });
    }),
  );

  // ---- quarantine review (restricted; raw payloads never reach non-admin roles)
  r.post(
    '/quarantine/:id/reject',
    need('datasources.manage'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const { resolution } = z
        .object({ resolution: z.string().trim().min(5).max(300) })
        .strict()
        .parse(req.body);
      await d.db.withContext({ kind: 'service' }, async q => {
        const u = await q.query(
          `UPDATE ingest_quarantine SET status='rejected', reviewed_by=$2, reviewed_at=now(), resolution=$3 WHERE id=$1 AND status='open' RETURNING id`,
          [id, req.principal!.id, resolution],
        );
        if (!u.rowCount) throw notFound('Open quarantine item');
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'quarantine.rejected',
          targetType: 'quarantine',
          targetId: id,
          outcome: 'success',
          requestId: req.requestId,
        });
      });
      res.json({ success: true });
    }),
  );
  r.post(
    '/quarantine/:id/reprocess',
    need('datasources.manage'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const out = await d.db.withContext({ kind: 'service' }, async q => {
        const it = (
          await q.query('SELECT * FROM ingest_quarantine WHERE id=$1 AND status=$2 FOR UPDATE', [id, 'open'])
        ).rows[0];
        if (!it) throw notFound('Open quarantine item');
        if (!it.record_type || !(it.record_type in OBS_TYPES))
          throw new HttpError(
            422,
            'not_reprocessable',
            'Only observation records can be reprocessed automatically; correct the source and re-import',
          );
        const def = (
          await q.query(
            'SELECT id, record_type, value_bounds, schema_version FROM dataset_definitions WHERE source_id=$1 AND record_type=$2',
            [it.source_id, it.record_type],
          )
        ).rows[0];
        if (!def)
          throw new HttpError(422, 'no_dataset_definition', 'No dataset definition for this record type');
        const v = validateObservation(it.raw_payload, { now: new Date(), bounds: def.value_bounds });
        if (!v.ok || !v.normalized) {
          await q.query('UPDATE ingest_quarantine SET reason_codes=$2 WHERE id=$1', [
            id,
            errorsOf(v.issues)
              .map(i => i.code)
              .slice(0, 10),
          ]);
          return { reprocessed: false, reasons: errorsOf(v.issues).map(i => i.code) };
        }
        const src = (await q.query('SELECT * FROM data_sources WHERE id=$1', [it.source_id]))
          .rows[0] as SourceConfig;
        const o = await storeObservation(
          q,
          src,
          def,
          it.run_id,
          v.normalized,
          stableHash(v.normalized),
          new Date(),
        );
        await q.query(
          `UPDATE ingest_quarantine SET status='reprocessed', reviewed_by=$2, reviewed_at=now(), resolution=$3 WHERE id=$1`,
          [id, req.principal!.id, `reprocessed:${o}`],
        );
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'quarantine.reprocessed',
          targetType: 'quarantine',
          targetId: id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { outcome: o },
        });
        return {
          reprocessed: true,
          outcome: o,
          note: 'Stored as unverified; verification still requires a separate approval.',
        };
      });
      res.json({ success: true, ...out });
    }),
  );

  // ---- authorised manual imports (raw bytes, never JSON-wrapped; size capped here and again by the importer)
  const body = raw({ type: 'application/octet-stream', limit: '5mb' });
  const q4 = z
    .object({
      kind: z.enum(['admin_boundaries', 'facilities', 'data_records']),
      format: z.enum(['csv', 'json', 'geojson']),
      sourceId: uuid,
      filename: z.string().max(200).optional(),
      datasetVersion: z.string().max(60).optional(),
      scopeAreaId: uuid.optional(),
    })
    .strict();
  const fail = (e: unknown): never => {
    if (e instanceof ImportError) throw new HttpError(422, e.code, e.message);
    throw e;
  };
  r.post(
    '/imports/preview',
    ...scoped('data.import', async req =>
      typeof req.query.scopeAreaId === 'string' && uuid.safeParse(req.query.scopeAreaId).success
        ? req.query.scopeAreaId
        : null,
    ),
    body,
    wrap(async (req, res) => {
      const p = q4.parse(req.query);
      if (!Buffer.isBuffer(req.body) || !req.body.length)
        throw badRequest('Send the file as application/octet-stream');
      try {
        res.json({
          success: true,
          ...(await previewImport(d.db, {
            ...p,
            kind: p.kind as ImportKind,
            format: p.format as ImportFormat,
            content: req.body,
            userId: req.principal!.id,
            scopeAreaId: p.scopeAreaId ?? null,
          })),
        });
      } catch (e) {
        fail(e);
      }
    }),
  );
  r.post(
    '/imports/:id/commit',
    ...scoped('data.import', req => batchScope(req.params.id)),
    body,
    wrap(async (req, res) => {
      const id = idParam(req);
      if (!Buffer.isBuffer(req.body) || !req.body.length)
        throw badRequest('Re-send the previewed file as application/octet-stream');
      try {
        res.json({
          success: true,
          ...(await commitImport(d.db, { batchId: id, content: req.body, userId: req.principal!.id })),
          verification: 'unverified',
          note: 'Imported records are NOT public until a different authorised person verifies them.',
        });
      } catch (e) {
        fail(e);
      }
    }),
  );
  r.post(
    '/imports/:id/rollback',
    ...scoped('data.import', req => batchScope(req.params.id)),
    wrap(async (req, res) => {
      try {
        res.json({
          success: true,
          ...(await rollbackImport(d.db, { batchId: idParam(req), userId: req.principal!.id })),
        });
      } catch (e) {
        fail(e);
      }
    }),
  );
  r.get(
    '/imports',
    need('data.import'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext({ kind: 'service' }, q =>
        q.query(
          `SELECT id, source_id AS "sourceId", kind, format, filename, dataset_version AS "datasetVersion", status, created_by AS "createdBy", created_at AS "createdAt", committed_at AS "committedAt", scope_area_id AS "scopeAreaId", summary, (SELECT count(*) FROM (SELECT import_batch_id, verification FROM admin_areas UNION ALL SELECT import_batch_id, verification FROM facilities UNION ALL SELECT import_batch_id, verification FROM data_records) x WHERE x.import_batch_id = import_batches.id AND x.verification = 'unverified')::int AS waiting FROM import_batches WHERE app.user_may($1, 'data.import', scope_area_id) ORDER BY created_at DESC LIMIT 100`,
          [req.principal!.id],
        ),
      );
      res.json(available(rows.rows, undefined, 'no_imports_yet'));
    }),
  );

  // ---- verification: a different person must vouch for imported data before it becomes public
  r.post(
    '/verify',
    ...scoped('data.verify', req => batchScope(req.body?.importBatchId)),
    wrap(async (req, res) => {
      const b = z
        .object({ importBatchId: uuid, note: z.string().trim().min(10).max(400) })
        .strict()
        .parse(req.body);
      const out = await d.db.withContext({ kind: 'service' }, async q => {
        const batch = (
          await q.query('SELECT * FROM import_batches WHERE id=$1 FOR UPDATE', [b.importBatchId])
        ).rows[0];
        if (!batch || batch.status !== 'committed') throw notFound('Committed import batch');
        if (batch.created_by === req.principal!.id)
          throw forbidden('The person who imported a dataset cannot verify it');
        let verified = 0,
          blocked = 0;
        for (const t of [
          ['admin_areas', ''],
          ['facilities', ', last_verified_at = now()'],
          ['data_records', ', last_verified_at = now()'],
        ] as const) {
          const rows = (
            await q.query(`SELECT id FROM ${t[0]} WHERE import_batch_id=$1 AND verification='unverified'`, [
              batch.id,
            ])
          ).rows;
          for (const row of rows) {
            await q.query('SAVEPOINT v');
            try {
              await q.query(`UPDATE ${t[0]} SET verification='verified'${t[1]} WHERE id=$1`, [row.id]);
              verified++;
              await q.query('RELEASE SAVEPOINT v');
            } catch (e) {
              if ((e as { code?: string }).code !== '23514') throw e;
              await q.query('ROLLBACK TO SAVEPOINT v');
              blocked++;
            } // e.g. shelter without official designation
          }
        }
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'import.verified',
          targetType: 'import_batch',
          targetId: batch.id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { verified, blocked, note: b.note },
        });
        return { verified, blocked };
      });
      res.json({
        success: true,
        ...out,
        note: out.blocked
          ? 'Some rows stayed unverified because they fail a data rule (e.g. a shelter with no official designation reference).'
          : undefined,
      });
    }),
  );
  return r;
}
