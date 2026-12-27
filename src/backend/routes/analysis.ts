import { Router } from 'express';
import { z } from 'zod';
import { requireAuth, requirePermission, userMay } from '../auth.js';
import { wrap } from '../errors.js';
import { allocate, analyse, driveTimes, type Need, type Store } from '../services/analysis.js';
import { loadTwin } from '../services/twinData.js';
import { lat, lng, userCtx, type Deps } from './shared.js';

export function analysisRoutes(d: Deps): Router {
  const r = Router();
  const anyArea = async (req: import('express').Request, p: string) =>
    Boolean(req.principal) &&
    (await d.db.withContext(userCtx(req), q => q.query('SELECT app.has_any_permission($1) AS ok', [p])))
      .rows[0].ok === true;
  /** Open to everyone. Visitors get findings from public sources in fixed wording; staff also get their own records and may let the local model word the answer. A model on this computer may also sort the question; it writes nothing. Answers come one JSON object a line. */
  r.post(
    '/ask',
    wrap(async (req, res) => {
      const b = z
        .object({
          question: z.string().trim().min(3).max(400),
          lat,
          lng,
          name: z.string().trim().max(120).default(''),
          useModel: z.boolean().default(false),
        })
        .strict()
        .parse(req.body);
      const id = req.principal?.id,
        [ai, reports, stock, intel, hydrology] = await Promise.all([
          anyArea(req, 'ai.use'),
          anyArea(req, 'reports.read'),
          anyArea(req, 'resources.read'),
          anyArea(req, 'intel.read'),
          id ? userMay(d.db, id, 'hydrology.validation.read', null) : false,
        ]);
      res.set({
        'Content-Type': 'application/x-ndjson; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Accel-Buffering': 'no',
      });
      const service = <T>(f: (q: any) => Promise<T>) => d.db.withContext({ kind: 'service' }, f);
      if (id)
        await d.audit.record({
          actorId: id,
          action: 'ai.analysis',
          outcome: 'success',
          requestId: req.requestId,
          meta: { model: b.useModel && ai },
        }); // the question itself is not kept
      await analyse(
        b,
        {
          open: d.open?.src ?? null,
          service,
          caller: f => (id ? d.db.withContext(userCtx(req), f) : service(f)),
          routing: d.routing,
          twin: await loadTwin(),
          now: d.now,
          may: { reports, stock, hydrology: Boolean(hydrology), intel },
        },
        b.useModel && ai ? d.ai : null,
        d.config.ai.timeoutMs,
        e => {
          res.write(`${JSON.stringify(e)}\n`);
        },
        d.ai,
      );
      res.end();
    }),
  );
  r.use(requireAuth);
  r.get(
    '/allocation',
    requirePermission('resources.read', d.audit),
    requirePermission('incidents.read', d.audit),
    wrap(async (req, res) => {
      const x = await d.db.withContext(userCtx(req), async q => ({
        needs: (
          await q.query(
            `SELECT 'INC-' || number AS ref, title, hazard_type AS hazard, priority, ST_Y(location) AS lat, ST_X(location) AS lng, area_id AS "areaId" FROM incidents WHERE status <> 'closed' ORDER BY created_at LIMIT 60`,
          )
        ).rows as Need[],
        stores: (
          await q.query(
            `SELECT r.id, r.kind, r.label, r.unit, (r.quantity - app.allocated(r.id))::int AS free, ST_Y(r.location) AS lat, ST_X(r.location) AS lng, r.area_id AS "areaId", r.crew, r.supply_pct AS "supplyPct", r.status_as_of AS "statusAsOf", r.status, r.details FROM resources r WHERE r.quantity - app.allocated(r.id) > 0 LIMIT 500`,
          )
        ).rows as Store[],
      }));
      const drives = await driveTimes(d.routing, x.needs, x.stores);
      res.json({
        success: true,
        advisory: true,
        /** Incidents whose stock was timed on mapped streets; the others use the straight line. */
        timed: drives.size,
        incidents: x.needs.length,
        stock: x.stores.length,
        data: allocate(x.needs, x.stores, Date.now(), drives),
      });
    }),
  );
  r.get(
    '/figures',
    requirePermission('reports.read', d.audit),
    wrap(async (req, res) => {
      const x = await d.db.withContext(userCtx(req), async q => ({
        total: (
          await q.query(
            `SELECT count(*)::int n, count(*) FILTER (WHERE location IS NULL AND location_text IS NULL)::int "noPlace", count(*) FILTER (WHERE location IS NOT NULL)::int "onMap", count(*) FILTER (WHERE duplicate_of IS NOT NULL)::int repeats, count(*) FILTER (WHERE incident_id IS NOT NULL)::int linked, count(*) FILTER (WHERE status='submitted')::int unread FROM reports`,
          )
        ).rows[0],
        kinds: (
          await q.query(`SELECT hazard_type AS k, count(*)::int n FROM reports GROUP BY 1 ORDER BY 2 DESC`)
        ).rows,
        days: (
          await q.query(
            `SELECT to_char(d,'YYYY-MM-DD') AS day, (SELECT count(*)::int FROM reports r WHERE r.created_at >= d AND r.created_at < d + interval '1 day') n FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), interval '1 day') d`,
          )
        ).rows,
        groups: (
          await q.query(
            `SELECT count(*)::int n, avg(lat)::float lat, avg(lng)::float lng, array_agg(DISTINCT hazard_type) kinds, max(created_at) AS newest FROM (SELECT hazard_type, created_at, ST_Y(location) lat, ST_X(location) lng, ST_ClusterDBSCAN(location, 0.0045, 2) OVER () c FROM reports WHERE location IS NOT NULL AND status NOT IN ('dismissed','resolved')) x WHERE c IS NOT NULL GROUP BY c ORDER BY 1 DESC LIMIT 20`,
          )
        ).rows,
      }));
      res.json({ success: true, data: x });
    }),
  );
  return r;
}
