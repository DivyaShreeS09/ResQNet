import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../auth/middleware.js';
import { auditIn } from '../audit.js';
import { HttpError, notFound, wrap, forbidden } from '../errors.js';
import { available } from '../../shared/provenance.js';
import { clampInt, idParam, userCtx, uuid, type Deps } from './shared.js';

const assignCreate = z
  .object({ userId: uuid, roleKey: z.string().min(1).max(60), areaId: uuid.optional() })
  .strict();
const note = z.object({ verificationNote: z.string().trim().min(10).max(500) }).strict();
const areaCreate = z
  .object({
    level: z.enum(['state', 'district', 'taluk', 'urban_local_body', 'ward', 'village']),
    parentId: uuid.optional(),
    name: z.string().trim().min(1).max(200),
    nameLocal: z.string().max(200).optional(),
    codeSystem: z.string().max(40).optional(),
    officialCode: z.string().max(60).optional(),
    geometry: z
      .object({ type: z.enum(['Polygon', 'MultiPolygon']), coordinates: z.array(z.any()) })
      .optional(),
    sourceId: uuid.optional(),
  })
  .strict();
const sourceCreate = z
  .object({
    organisation: z.string().trim().min(1).max(200),
    name: z.string().trim().min(1).max(200),
    url: z.string().url().optional(),
    licence: z
      .enum(['unknown', 'open_licence_confirmed', 'restricted', 'permission_required', 'permission_granted'])
      .default('unknown'),
    licenceNote: z.string().max(500).optional(),
    updateCadenceNote: z.string().max(300).optional(),
  })
  .strict();

export function adminRoutes(d: Deps): Router {
  const r = Router();
  const need = (p: string) => requirePermission(p, d.audit);

  // ---- accounts
  r.get(
    '/users',
    need('users.manage'),
    wrap(async (req, res) => {
      const limit = clampInt(req.query.limit, 50, 1, 200),
        offset = clampInt(req.query.offset, 0, 0, 100000);
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          `SELECT id, email, display_name AS "displayName", status, created_at AS "createdAt" FROM profiles ORDER BY created_at DESC LIMIT $1 OFFSET $2`,
          [limit, offset],
        ),
      );
      res.json(available(rows.rows, undefined, 'no_accounts'));
    }),
  );

  for (const [action, status] of [
    ['deactivate', 'deactivated'],
    ['reactivate', 'active'],
  ] as const) {
    r.post(
      `/users/:id/${action}`,
      need('users.manage'),
      wrap(async (req, res) => {
        const id = idParam(req);
        if (id === req.principal!.id) throw forbidden('You cannot change the status of your own account');
        await d.db.withContext({ kind: 'service' }, async q => {
          const u = await q.query(
            `UPDATE profiles SET status = $2::account_status, deactivated_at = CASE WHEN $2::text = 'deactivated' THEN now() END,
                  deactivated_by = CASE WHEN $2::text = 'deactivated' THEN $3::uuid END WHERE id = $1 RETURNING id`,
            [id, status, req.principal!.id],
          );
          if (!u.rowCount) throw notFound('Account');
          await auditIn(q, {
            actorId: req.principal!.id,
            action: `account.${action}`,
            targetType: 'profile',
            targetId: id,
            outcome: 'success',
            requestId: req.requestId,
          });
        });
        res.json({ success: true });
      }),
    );
  }

  // ---- role assignments (administrator-provisioned, independently verified)
  r.get(
    '/assignments',
    need('roles.assign'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          `SELECT id, user_id AS "userId", role_key AS "roleKey", area_id AS "areaId", status, created_by AS "createdBy",
              verified_by AS "verifiedBy", verified_at AS "verifiedAt", created_at AS "createdAt"
       FROM user_role_assignments ORDER BY created_at DESC LIMIT 200`,
        ),
      );
      res.json(available(rows.rows, undefined, 'no_assignments'));
    }),
  );

  r.post(
    '/assignments',
    need('roles.assign'),
    wrap(async (req, res) => {
      const b = assignCreate.parse(req.body);
      if (b.userId === req.principal!.id) throw forbidden('You cannot create a role assignment for yourself');
      const id = await d.db.withContext({ kind: 'service' }, async q => {
        const target = await q.query('SELECT 1 FROM profiles WHERE id = $1', [b.userId]);
        if (!target.rowCount)
          throw new HttpError(404, 'user_not_found', 'That account has not signed in yet');
        const role = await q.query('SELECT technical FROM roles WHERE key = $1', [b.roleKey]);
        if (!role.rowCount) throw new HttpError(422, 'unknown_role', 'Unknown role');
        try {
          const ins = await q.query(
            `INSERT INTO user_role_assignments (user_id, role_key, area_id, created_by) VALUES ($1,$2,$3,$4) RETURNING id`,
            [b.userId, b.roleKey, b.areaId ?? null, req.principal!.id],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'role.assignment.created',
            targetType: 'assignment',
            targetId: ins.rows[0].id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { userId: b.userId, role: b.roleKey, areaId: b.areaId },
          });
          return ins.rows[0].id as string;
        } catch (e) {
          const msg = (e as Error).message;
          if (/jurisdiction|technical roles/.test(msg)) throw new HttpError(422, 'invalid_jurisdiction', msg);
          if ((e as { code?: string }).code === '23503')
            throw new HttpError(422, 'unknown_area', 'Unknown area');
          if ((e as { code?: string }).code === '23505')
            throw new HttpError(409, 'duplicate_assignment', 'An open assignment already exists');
          throw e;
        }
      });
      res.status(201).json({ success: true, id, status: 'pending' });
    }),
  );

  r.post(
    '/assignments/:id/verify',
    need('roles.verify'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const { verificationNote } = note.parse(req.body);
      await d.db.withContext({ kind: 'service' }, async q => {
        const a = await q.query(
          'SELECT user_id, created_by, status FROM user_role_assignments WHERE id = $1 FOR UPDATE',
          [id],
        );
        if (!a.rowCount) throw notFound('Assignment');
        const row = a.rows[0];
        if (row.status !== 'pending')
          throw new HttpError(409, 'not_pending', 'Only pending assignments can be verified');
        if (row.user_id === req.principal!.id) throw forbidden('You cannot verify your own role assignment');
        if (d.config.requireTwoPersonVerification && row.created_by === req.principal!.id)
          throw forbidden('A different administrator must verify this assignment');
        await q.query(
          `UPDATE user_role_assignments SET status='active', verified_by=$2, verified_at=now(), verification_note=$3 WHERE id=$1`,
          [id, req.principal!.id, verificationNote],
        );
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'role.assignment.verified',
          targetType: 'assignment',
          targetId: id,
          outcome: 'success',
          requestId: req.requestId,
        });
      });
      res.json({ success: true, status: 'active' });
    }),
  );

  r.post(
    '/assignments/:id/revoke',
    need('roles.verify'),
    wrap(async (req, res) => {
      const id = idParam(req);
      await d.db.withContext({ kind: 'service' }, async q => {
        const u = await q.query(
          `UPDATE user_role_assignments SET status='revoked', revoked_at=now(), revoked_by=$2 WHERE id=$1 AND status <> 'revoked' RETURNING id`,
          [id, req.principal!.id],
        );
        if (!u.rowCount) throw notFound('Assignment');
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'role.assignment.revoked',
          targetType: 'assignment',
          targetId: id,
          outcome: 'success',
          requestId: req.requestId,
        });
      });
      res.json({ success: true });
    }),
  );

  // ---- areas and data-source registry
  r.post(
    '/areas',
    need('areas.manage'),
    wrap(async (req, res) => {
      const b = areaCreate.parse(req.body);
      const out = await d.db.withContext({ kind: 'service' }, async q => {
        try {
          const ins = await q.query(
            `INSERT INTO admin_areas (level, parent_id, name, name_local, code_system, official_code, geom, source_id, verification)
           VALUES ($1,$2,$3,$4,$5,$6, CASE WHEN $7::text IS NULL THEN NULL ELSE ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($7),4326)) END, $8,
                   CASE WHEN $8::uuid IS NULL THEN 'unverified'::verification_status ELSE 'verified'::verification_status END) RETURNING id`,
            [
              b.level,
              b.parentId ?? null,
              b.name,
              b.nameLocal ?? null,
              b.codeSystem ?? null,
              b.officialCode ?? null,
              b.geometry ? JSON.stringify(b.geometry) : null,
              b.sourceId ?? null,
            ],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'area.created',
            targetType: 'admin_area',
            targetId: ins.rows[0].id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { level: b.level },
          });
          return ins.rows[0].id as string;
        } catch (e) {
          const code = (e as { code?: string }).code;
          if (code === '23514')
            throw new HttpError(
              422,
              'invalid_area',
              'Area violates a constraint (level/parent, code pair, or invalid geometry)',
            );
          if (code === '23503')
            throw new HttpError(422, 'unknown_reference', 'Unknown parent area or data source');
          if (code === '23505')
            throw new HttpError(409, 'duplicate_area', 'An area with that official code exists');
          if (code === 'XX000' || /geometry|parse|json/i.test((e as Error).message))
            throw new HttpError(422, 'invalid_geometry', 'Geometry is not valid GeoJSON');
          throw e;
        }
      });
      res.status(201).json({ success: true, id: out });
    }),
  );

  r.post(
    '/data-sources',
    need('datasources.manage'),
    wrap(async (req, res) => {
      const b = sourceCreate.parse(req.body);
      const id = await d.db.withContext({ kind: 'service' }, async q => {
        const ins = await q.query(
          `INSERT INTO data_sources (organisation, name, url, licence, licence_note, update_cadence_note) VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (organisation, name) DO NOTHING RETURNING id`,
          [
            b.organisation,
            b.name,
            b.url ?? null,
            b.licence,
            b.licenceNote ?? null,
            b.updateCadenceNote ?? null,
          ],
        );
        if (!ins.rowCount) throw new HttpError(409, 'duplicate_source', 'Source already registered');
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'datasource.created',
          targetType: 'data_source',
          targetId: ins.rows[0].id,
          outcome: 'success',
          requestId: req.requestId,
        });
        return ins.rows[0].id as string;
      });
      res.status(201).json({ success: true, id });
    }),
  );

  r.get(
    '/quarantine',
    need('datasources.manage'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          `SELECT id, source_id AS "sourceId", record_type AS "recordType", reason_codes AS "reasonCodes", detected_at AS "detectedAt", resolution FROM ingest_quarantine ORDER BY detected_at DESC LIMIT 200`,
        ),
      );
      res.json(available(rows.rows, undefined, 'quarantine_empty'));
    }),
  );

  // ---- audit log (read-only)
  r.get(
    '/audit',
    need('audit.read'),
    wrap(async (req, res) => {
      const limit = clampInt(req.query.limit, 100, 1, 500);
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          `SELECT id, at, actor_id AS "actorId", action, target_type AS "targetType", target_id AS "targetId", outcome, request_id AS "requestId", meta
       FROM audit_log ORDER BY id DESC LIMIT $1`,
          [limit],
        ),
      );
      res.json(available(rows.rows, undefined, 'audit_empty'));
    }),
  );

  return r;
}
