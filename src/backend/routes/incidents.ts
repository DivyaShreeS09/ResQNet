import { Router } from 'express';
import { z } from 'zod';
import { auditIn } from '../audit.js';
import { requireAuth, requirePermission } from '../auth/middleware.js';
import { userMay } from '../auth/scope.js';
import type { Queryable } from '../db/db.js';
import { HttpError, forbidden, notFound, wrap } from '../errors.js';
import { available } from '../../shared/provenance.js';
import { HAZARD_TYPES, INCIDENT_STATUS, NOT_DISPATCH, PRIORITIES } from '../../shared/incidents.js';
import { idParam, lat, lng, userCtx, uuid, type Deps } from './shared.js';

const text = (max: number) => z.string().trim().min(1).max(max);
const createBody = z
  .object({
    reportId: uuid.optional(),
    areaId: uuid.optional(),
    title: text(160),
    hazardType: z.enum(HAZARD_TYPES),
    priority: z.enum(PRIORITIES),
    location: z.object({ lat, lng }).optional(),
    locationText: text(300).optional(),
    note: text(1000).optional(),
  })
  .strict()
  .refine(v => v.reportId || v.areaId, {
    message: 'areaId is required unless the incident is opened from a report',
    path: ['areaId'],
  });
const patchBody = z
  .object({
    version: z.number().int().min(1),
    title: text(160).optional(),
    priority: z.enum(PRIORITIES).optional(),
    status: z.enum(INCIDENT_STATUS).optional(),
    assignedTo: uuid.nullable().optional(),
    note: text(1000).optional(),
  })
  .strict()
  .refine(v => v.status !== 'closed' || v.note, { message: 'A closing note is required', path: ['note'] });

const LIST = `SELECT i.id, i.number::int, i.area_id AS "areaId", a.name AS "areaName", i.title, i.hazard_type AS "hazardType", i.priority, i.status, ST_Y(i.location) AS lat, ST_X(i.location) AS lng, i.location_text AS "locationText",
  i.assigned_to AS "assignedTo", (i.assigned_to = auth.uid()) IS TRUE AS "assignedToMe", i.created_at AS "createdAt", i.updated_at AS "updatedAt", i.closed_at AS "closedAt", i.closure_note AS "closureNote", i.version,
  (SELECT count(*)::int FROM reports r WHERE r.incident_id = i.id) AS "reportCount",
  (SELECT count(*)::int FROM resource_allocations x WHERE x.incident_id = i.id AND x.released_at IS NULL) AS "activeAllocations"
  FROM incidents i JOIN admin_areas a ON a.id = i.area_id`;
/** Colleagues are shown by the name they chose, otherwise by a short id. E-mail addresses are never listed. */
const names = (q: Queryable, ids: string[]) =>
  q.query<{ id: string; name: string }>(
    `SELECT id, coalesce(display_name, 'Staff ' || left(id::text, 8)) AS name FROM profiles WHERE id = ANY($1)`,
    [ids],
  );
const rls = (e: unknown): never => {
  const x = e as { code?: string; message?: string };
  if (x.code === '42501' || /row-level security/.test(x.message ?? ''))
    throw forbidden('You do not have authority over that area');
  if (x.code === '23503') throw new HttpError(422, 'unknown_reference', 'Unknown area');
  throw e;
};

export function incidentRoutes(d: Deps): Router {
  const r = Router();
  r.use(requireAuth);
  const need = (p: string) => requirePermission(p, d.audit);
  const announce = (type: string, i: { id: string; areaId: string; number: number }) =>
    void d.hub.publish({
      type,
      audience: 'scoped',
      permission: 'incidents.read',
      areaId: i.areaId,
      data: { id: i.id, number: i.number },
    });

  r.get(
    '/',
    need('incidents.read'),
    wrap(async (req, res) => {
      const rows = (
        await d.db.withContext(userCtx(req), q =>
          q.query(
            `${LIST} ORDER BY (i.status = 'closed'), array_position(ARRAY['critical','high','medium','low'], i.priority), i.created_at DESC LIMIT 500`,
          ),
        )
      ).rows;
      const who = new Map(
        (
          await d.db.withContext({ kind: 'service' }, q =>
            names(q, rows.map((x: any) => x.assignedTo).filter(Boolean)),
          )
        ).rows.map(x => [x.id, x.name]),
      );
      res.json({
        ...available(
          rows.map((x: any) => ({ ...x, assigneeName: x.assignedTo ? who.get(x.assignedTo) : null })),
          undefined,
          'no_incidents_in_your_jurisdiction',
        ),
        notice: NOT_DISPATCH,
      });
    }),
  );

  /** One call for the staff home page. Row security limits every count to the caller's jurisdiction. */
  r.get(
    '/summary',
    wrap(async (req, res) => {
      const row = (
        await d.db.withContext(userCtx(req), q =>
          q.query(`SELECT
      (SELECT coalesce(json_object_agg(priority, n), '{}') FROM (SELECT priority, count(*)::int n FROM incidents WHERE status <> 'closed' GROUP BY 1) x) AS "openByPriority",
      (SELECT count(*)::int FROM incidents WHERE status <> 'closed' AND assigned_to IS NULL) AS unassigned,
      (SELECT count(*)::int FROM incidents WHERE status <> 'closed' AND assigned_to = auth.uid()) AS mine,
      (SELECT count(*)::int FROM reports WHERE status = 'submitted' AND duplicate_of IS NULL AND app.has_permission('reports.read', area_id)) AS "reportsWaiting",
      (SELECT json_build_object('records', count(*)::int, 'units', coalesce(sum(quantity), 0)::int, 'allocated', coalesce(sum(app.allocated(id)), 0)::int) FROM resources) AS inventory,
      (SELECT json_build_object('records', count(*)::int, 'withSpace', count(*) FILTER (WHERE capacity_available > 0)::int, 'capacityUnknown', count(*) FILTER (WHERE capacity_available IS NULL)::int) FROM facilities WHERE kind = 'shelter' AND app.has_permission('facilities.read_detail', area_id)) AS shelters`),
        )
      ).rows[0];
      res.json({ success: true, data: row, notice: NOT_DISPATCH });
    }),
  );

  /** People who may be given an incident in this area: active staff whose own assignment covers it. */
  r.get(
    '/assignees',
    need('incidents.manage'),
    wrap(async (req, res) => {
      const areaId = uuid.parse(req.query.areaId);
      if (!(await userMay(d.db, req.principal!.id, 'incidents.manage', areaId)))
        throw forbidden('You do not have authority over that area');
      const rows = await d.db.withContext({ kind: 'service' }, q =>
        q.query(
          `SELECT DISTINCT p.id, coalesce(p.display_name, 'Staff ' || left(p.id::text, 8)) AS name, a.role_key AS role FROM profiles p JOIN user_role_assignments a ON a.user_id = p.id AND a.status = 'active'
      JOIN role_permissions rp ON rp.role_key = a.role_key AND rp.permission_key = 'incidents.manage' WHERE app.user_may(p.id, 'incidents.manage', $1) ORDER BY 2 LIMIT 200`,
          [areaId],
        ),
      );
      res.json({ success: true, data: rows.rows });
    }),
  );

  r.post(
    '/',
    need('incidents.manage'),
    wrap(async (req, res) => {
      const b = createBody.parse(req.body);
      const out = await d.db
        .withContext(userCtx(req), async q => {
          let areaId = b.areaId ?? null,
            report: any = null;
          if (b.reportId) {
            report = (
              await q.query(
                `SELECT id, area_id, incident_id, duplicate_of, location_text FROM reports WHERE id = $1 AND app.has_permission('reports.triage', area_id) FOR UPDATE`,
                [b.reportId],
              )
            ).rows[0];
            if (!report) throw notFound('Report');
            if (report.incident_id)
              throw new HttpError(409, 'already_linked', 'This report already belongs to an incident.');
            if (report.duplicate_of)
              throw new HttpError(
                409,
                'is_duplicate',
                'This report is a duplicate. Open the incident from the original report.',
              );
            if (report.area_id && areaId && areaId !== report.area_id)
              throw new HttpError(422, 'area_mismatch', 'The report is already placed in another area.');
            areaId = report.area_id ?? areaId;
            if (!areaId)
              throw new HttpError(
                422,
                'area_required',
                'This report is not matched to an area. Choose the area for the incident.',
              );
          }
          const inc = (
            await q.query(
              `INSERT INTO incidents (area_id, title, hazard_type, priority, location, location_text, created_by)
        VALUES ($1,$2,$3,$4, coalesce(CASE WHEN $5::float8 IS NOT NULL THEN ST_SetSRID(ST_MakePoint($6,$5),4326) END, (SELECT location FROM reports WHERE id = $7)), coalesce($8, $9), auth.uid()) RETURNING id, number::int, area_id AS "areaId"`,
              [
                areaId,
                b.title,
                b.hazardType,
                b.priority,
                b.location?.lat ?? null,
                b.location?.lng ?? null,
                b.reportId ?? null,
                b.locationText ?? null,
                report?.location_text ?? null,
              ],
            )
          ).rows[0];
          await q.query(
            `INSERT INTO incident_updates (incident_id, actor_id, change, note) VALUES ($1, auth.uid(), $2, $3)`,
            [
              inc.id,
              JSON.stringify({
                opened: true,
                priority: b.priority,
                ...(b.reportId ? { reportId: b.reportId } : {}),
              }),
              b.note ?? null,
            ],
          );
          if (b.reportId) {
            // an unmatched report is placed by hand here, by someone with authority over both; that is recorded
            const linked = await q.query(
              `UPDATE reports SET incident_id = $2, area_id = $3, status = CASE WHEN status IN ('submitted') THEN 'under_review' ELSE status END, triaged_by = auth.uid(), triaged_at = now() WHERE id = $1 OR duplicate_of = $1`,
              [b.reportId, inc.id, areaId],
            );
            if (!linked.rowCount) throw notFound('Report');
          }
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'incident.opened',
            targetType: 'incident',
            targetId: inc.id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { reportId: b.reportId ?? null, areaChosenByHand: Boolean(report && !report.area_id) },
          });
          return inc;
        })
        .catch(rls);
      announce('incident.opened', out);
      res.status(201).json({ success: true, id: out.id, number: out.number, notice: NOT_DISPATCH });
    }),
  );

  r.get(
    '/:id',
    need('incidents.read'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const out = await d.db.withContext(userCtx(req), async q => {
        const inc = (await q.query(`${LIST} WHERE i.id = $1`, [id])).rows[0];
        if (!inc) return null;
        return {
          inc,
          updates: (
            await q.query(
              'SELECT actor_id AS "actorId", change, note, at FROM incident_updates WHERE incident_id = $1 ORDER BY at, id',
              [id],
            )
          ).rows,
          reports: (
            await q.query(
              'SELECT id, description, status, reported_severity AS severity, created_at AS "createdAt", duplicate_of AS "duplicateOf" FROM reports WHERE incident_id = $1 ORDER BY created_at',
              [id],
            )
          ).rows,
          allocations: (
            await q.query(
              `SELECT x.id, x.quantity, x.consumed, x.allocated_at AS "allocatedAt", x.released_at AS "releasedAt", coalesce(r.label, 'Resource outside your area') AS label, r.unit FROM resource_allocations x LEFT JOIN resources r ON r.id = x.resource_id WHERE x.incident_id = $1 ORDER BY x.allocated_at`,
              [id],
            )
          ).rows,
        };
      });
      if (!out) throw notFound('Incident');
      const who = new Map(
        (
          await d.db.withContext({ kind: 'service' }, q =>
            names(
              q,
              [
                ...out.updates.map((u: any) => u.actorId),
                ...out.updates.map((u: any) => u.change.assignedTo),
                out.inc.assignedTo,
              ].filter(Boolean),
            ),
          )
        ).rows.map(x => [x.id, x.name]),
      );
      res.json({
        success: true,
        notice: NOT_DISPATCH,
        data: {
          ...out.inc,
          assigneeName: who.get(out.inc.assignedTo) ?? null,
          reports: out.reports,
          allocations: out.allocations,
          updates: out.updates.map((u: any) => ({
            at: u.at,
            note: u.note,
            actor: who.get(u.actorId),
            change: u.change.assignedTo
              ? { ...u.change, assignedTo: who.get(u.change.assignedTo) }
              : u.change,
          })),
        },
      });
    }),
  );

  r.patch(
    '/:id',
    need('incidents.manage'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const b = patchBody.parse(req.body);
      if (b.assignedTo) {
        // checked before the transaction, because it needs the server's own database role
        const area = (
          await d.db.withContext(userCtx(req), q =>
            q.query('SELECT area_id FROM incidents WHERE id = $1', [id]),
          )
        ).rows[0];
        if (!area) throw notFound('Incident');
        if (!(await userMay(d.db, b.assignedTo, 'incidents.manage', area.area_id)))
          throw new HttpError(422, 'not_assignable', 'That person has no active role covering this area.');
      }
      const out = await d.db
        .withContext(userCtx(req), async q => {
          const cur = (
            await q.query(
              `SELECT status, version, area_id AS "areaId", number::int FROM incidents WHERE id = $1 AND app.has_permission('incidents.manage', area_id) FOR UPDATE`,
              [id],
            )
          ).rows[0];
          if (!cur) throw notFound('Incident');
          if (cur.version !== b.version)
            throw new HttpError(
              409,
              'changed_meanwhile',
              'Someone else changed this incident. Reload it and try again.',
            );
          if (
            b.status === 'closed' &&
            (
              await q.query(
                'SELECT 1 FROM resource_allocations WHERE incident_id = $1 AND released_at IS NULL',
                [id],
              )
            ).rowCount
          )
            throw new HttpError(
              409,
              'allocations_open',
              'Return or use up the allocated resources before closing.',
            );
          await q.query(
            `UPDATE incidents SET title = coalesce($2, title), priority = coalesce($3, priority), status = coalesce($4, status), assigned_to = CASE WHEN $5 THEN $6::uuid ELSE assigned_to END,
        closed_at = CASE coalesce($4, status) WHEN 'closed' THEN coalesce(closed_at, now()) END, closure_note = CASE coalesce($4, status) WHEN 'closed' THEN coalesce($7, closure_note) END, version = version + 1 WHERE id = $1`,
            [
              id,
              b.title ?? null,
              b.priority ?? null,
              b.status ?? null,
              b.assignedTo !== undefined,
              b.assignedTo ?? null,
              b.status === 'closed' ? b.note : null,
            ],
          );
          if (b.status === 'closed')
            await q.query(
              `WITH done AS (UPDATE reports SET status = 'resolved' WHERE incident_id = $1 AND status NOT IN ('resolved', 'dismissed') RETURNING id) INSERT INTO report_updates (report_id, actor_id, status, note) SELECT id, auth.uid(), 'resolved', 'Incident closed' FROM done`,
              [id],
            );
          const { version: _v, note, ...change } = b;
          await q.query(
            `INSERT INTO incident_updates (incident_id, actor_id, change, note) VALUES ($1, auth.uid(), $2, $3)`,
            [id, JSON.stringify(change), note ?? null],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'incident.updated',
            targetType: 'incident',
            targetId: id,
            outcome: 'success',
            requestId: req.requestId,
            meta: change,
          });
          return { id, areaId: cur.areaId, number: cur.number, version: b.version + 1 };
        })
        .catch(rls);
      announce('incident.updated', out);
      res.json({ success: true, version: out.version });
    }),
  );

  r.post(
    '/:id/reports',
    need('incidents.manage'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const { reportId } = z.object({ reportId: uuid }).strict().parse(req.body);
      await d.db
        .withContext(userCtx(req), async q => {
          const inc = (
            await q.query(
              `SELECT area_id, status FROM incidents WHERE id = $1 AND app.has_permission('incidents.manage', area_id)`,
              [id],
            )
          ).rows[0];
          if (!inc) throw notFound('Incident');
          if (inc.status === 'closed')
            throw new HttpError(409, 'incident_closed', 'This incident is closed.');
          const u = await q.query(
            `UPDATE reports SET incident_id = $2, area_id = coalesce(area_id, $3), triaged_by = auth.uid(), triaged_at = now(), status = CASE WHEN status = 'submitted' THEN 'under_review' ELSE status END WHERE id = $1 AND incident_id IS NULL AND app.has_permission('reports.triage', area_id)`,
            [reportId, id, inc.area_id],
          );
          if (!u.rowCount)
            throw new HttpError(
              409,
              'not_linkable',
              'That report does not exist in your area or already belongs to an incident.',
            );
          await q.query(
            `INSERT INTO incident_updates (incident_id, actor_id, change) VALUES ($1, auth.uid(), $2)`,
            [id, JSON.stringify({ reportId })],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'incident.report_linked',
            targetType: 'incident',
            targetId: id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { reportId },
          });
        })
        .catch(rls);
      res.json({ success: true });
    }),
  );

  r.post(
    '/:id/allocations',
    need('resources.write'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const b = z
        .object({ resourceId: uuid, quantity: z.number().int().min(1).max(1_000_000) })
        .strict()
        .parse(req.body);
      const out = await d.db
        .withContext(userCtx(req), async q => {
          const inc = (await q.query('SELECT status FROM incidents WHERE id = $1 FOR SHARE', [id])).rows[0];
          if (!inc) throw notFound('Incident');
          if (inc.status === 'closed')
            throw new HttpError(409, 'incident_closed', 'This incident is closed.');
          const label = (await q.query('SELECT label, unit FROM resources WHERE id = $1', [b.resourceId]))
            .rows[0];
          if (!label) throw notFound('Resource');
          const a = (
            await q.query(
              'INSERT INTO resource_allocations (resource_id, incident_id, quantity, allocated_by) VALUES ($1,$2,$3,auth.uid()) RETURNING id',
              [b.resourceId, id, b.quantity],
            )
          ).rows[0];
          await q.query(
            `INSERT INTO incident_updates (incident_id, actor_id, change) VALUES ($1, auth.uid(), $2)`,
            [id, JSON.stringify({ allocated: `${b.quantity} ${label.unit}, ${label.label}` })],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'resource.allocated',
            targetType: 'resource',
            targetId: b.resourceId,
            outcome: 'success',
            requestId: req.requestId,
            meta: { incidentId: id, quantity: b.quantity },
          });
          return a.id as string;
        })
        .catch(e => {
          if ((e as { code?: string }).code === 'RQ001')
            throw new HttpError(
              409,
              'not_enough_stock',
              'Not enough is left. Someone may have just allocated it. Reload and check.',
            );
          return rls(e);
        });
      res.status(201).json({ success: true, id: out, notice: NOT_DISPATCH });
    }),
  );

  r.post(
    '/allocations/:id/release',
    need('resources.write'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const { consumed } = z
        .object({ consumed: z.number().int().min(0).default(0) })
        .strict()
        .parse(req.body ?? {});
      await d.db
        .withContext(userCtx(req), async q => {
          const a = (
            await q.query(
              `UPDATE resource_allocations SET released_at = now(), released_by = auth.uid(), consumed = $2 WHERE id = $1 AND released_at IS NULL RETURNING resource_id, incident_id, quantity`,
              [id, consumed],
            )
          ).rows[0];
          if (!a) throw notFound('Open allocation');
          if (consumed)
            await q.query('UPDATE resources SET quantity = quantity - $2 WHERE id = $1', [
              a.resource_id,
              consumed,
            ]);
          if (
            (
              await q.query(
                `SELECT 1 FROM incidents WHERE id = $1 AND app.has_permission('incidents.manage', area_id)`,
                [a.incident_id],
              )
            ).rowCount
          )
            await q.query(
              `INSERT INTO incident_updates (incident_id, actor_id, change) VALUES ($1, auth.uid(), $2)`,
              [a.incident_id, JSON.stringify({ returned: a.quantity - consumed, usedUp: consumed })],
            );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'resource.released',
            targetType: 'resource',
            targetId: a.resource_id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { incidentId: a.incident_id, consumed },
          });
        })
        .catch(e => {
          if ((e as { code?: string }).code === '23514')
            throw new HttpError(422, 'too_many_used', 'You cannot use up more than was allocated.');
          return rls(e);
        });
      res.json({ success: true });
    }),
  );
  return r;
}
