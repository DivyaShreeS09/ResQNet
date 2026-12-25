import { Router } from 'express';
import { z } from 'zod';
import { auditIn } from '../audit.js';
import { requireAuth, requirePermission } from '../auth.js';
import { HttpError, forbidden, notFound, wrap } from '../errors.js';
import { available } from '../../shared/provenance.js';
import { RECOVERY_KINDS, RECOVERY_NOTICE, RECOVERY_STATUS, REPAIRS, NEEDS } from '../../shared/recovery.js';
import { idParam, userCtx, uuid, type Deps } from './shared.js';

const text = (max: number) => z.string().trim().min(1).max(max),
  count = z.number().int().min(1).max(10_000_000);
const createBody = z
  .object({
    areaId: uuid.optional(),
    incidentId: uuid.optional(),
    kind: z.enum(RECOVERY_KINDS),
    category: z.enum([...NEEDS, ...REPAIRS]),
    title: text(160),
    place: text(300).optional(),
    quantity: count.optional(),
    unit: text(30).optional(),
  })
  .strict()
  .refine(v => v.areaId || v.incidentId, { message: 'An area or an incident is required', path: ['areaId'] })
  .refine(v => (v.kind === 'need' ? v.quantity && v.unit : !v.quantity && !v.unit), {
    message: 'A need has an amount and a unit; a repair has neither',
    path: ['quantity'],
  })
  .refine(v => ((v.kind === 'need' ? NEEDS : REPAIRS) as readonly string[]).includes(v.category), {
    message: 'This type does not fit',
    path: ['category'],
  });
const patchBody = z
  .object({
    version: z.number().int().min(1),
    delivered: z.number().int().min(0).max(10_000_000).optional(),
    status: z.enum(RECOVERY_STATUS).optional(),
    note: text(1000).optional(),
  })
  .strict()
  .refine(v => v.delivered !== undefined || v.status || v.note, { message: 'Nothing to change' });
const rls = (e: unknown): never => {
  const x = e as { code?: string; message?: string };
  if (x.code === '42501' || /row-level security/.test(x.message ?? ''))
    throw forbidden('You do not have authority over that area');
  if (x.code === '23503') throw new HttpError(422, 'unknown_reference', 'Unknown area or incident');
  throw e;
};

/** Needs and repairs after a disaster. Row security limits everything to the caller's own area. */
export function recoveryRoutes(d: Deps): Router {
  const r = Router();
  r.use(requireAuth);
  const need = (p: string) => requirePermission(p, d.audit);
  r.get(
    '/',
    need('incidents.read'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          `SELECT x.id, x.area_id AS "areaId", a.name AS "areaName", x.incident_id AS "incidentId", i.number::int AS "incidentNumber", i.title AS "incidentTitle", i.status AS "incidentStatus",
                  x.kind, x.category, x.title, x.place, x.quantity, x.unit, x.delivered, x.status, x.created_at AS "createdAt", x.updated_at AS "updatedAt", x.version,
                  (SELECT u.note FROM recovery_updates u WHERE u.item_id = x.id AND u.note IS NOT NULL ORDER BY u.at DESC, u.id DESC LIMIT 1) AS note
           FROM recovery_items x JOIN admin_areas a ON a.id = x.area_id LEFT JOIN incidents i ON i.id = x.incident_id
           ORDER BY (x.status = 'done'), x.created_at DESC LIMIT 500`,
        ),
      );
      res.json({ ...available(rows.rows, undefined, 'nothing_recorded'), notice: RECOVERY_NOTICE });
    }),
  );
  r.post(
    '/',
    need('incidents.manage'),
    wrap(async (req, res) => {
      const b = createBody.parse(req.body);
      const id = await d.db
        .withContext(userCtx(req), async q => {
          let area = b.areaId;
          if (b.incidentId) {
            const i = (await q.query('SELECT area_id FROM incidents WHERE id = $1', [b.incidentId])).rows[0];
            if (!i) throw notFound('Incident');
            if (area && area !== i.area_id)
              throw new HttpError(422, 'other_area', 'The incident belongs to another area.');
            area = i.area_id;
          }
          const x = (
            await q.query(
              `INSERT INTO recovery_items (area_id, incident_id, kind, category, title, place, quantity, unit, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,auth.uid()) RETURNING id`,
              [
                area,
                b.incidentId ?? null,
                b.kind,
                b.category,
                b.title,
                b.place ?? null,
                b.quantity ?? null,
                b.unit ?? null,
              ],
            )
          ).rows[0];
          await q.query(
            `INSERT INTO recovery_updates (item_id, actor_id, status, delivered) VALUES ($1, auth.uid(), 'open', 0)`,
            [x.id],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'recovery.recorded',
            targetType: 'recovery_item',
            targetId: x.id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { kind: b.kind, category: b.category },
          });
          return x.id as string;
        })
        .catch(rls);
      res.status(201).json({ success: true, id });
    }),
  );
  r.get(
    '/:id/updates',
    need('incidents.read'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          'SELECT status, delivered, note, at FROM recovery_updates WHERE item_id = $1 ORDER BY at, id',
          [idParam(req)],
        ),
      );
      res.json({ success: true, data: rows.rows });
    }),
  );
  r.patch(
    '/:id',
    need('incidents.manage'),
    wrap(async (req, res) => {
      const id = idParam(req),
        b = patchBody.parse(req.body);
      await d.db
        .withContext(userCtx(req), async q => {
          const cur = (
            await q.query(
              `SELECT kind, quantity, delivered, status, version FROM recovery_items WHERE id = $1 AND app.has_permission('incidents.manage', area_id) FOR UPDATE`,
              [id],
            )
          ).rows[0];
          if (!cur) throw notFound('Record');
          if (cur.version !== b.version)
            throw new HttpError(
              409,
              'changed_meanwhile',
              'Someone else changed this record. Reload it and try again.',
            );
          const delivered = b.delivered ?? cur.delivered,
            status = b.status ?? cur.status;
          if (cur.kind === 'repair' && delivered)
            throw new HttpError(422, 'no_amount', 'A repair has no amount.');
          if (cur.kind === 'need' && status === 'done' && delivered < cur.quantity && !b.note)
            throw new HttpError(
              422,
              'note_needed',
              'Less was delivered than needed. Write why this can be closed.',
            );
          await q.query(
            'UPDATE recovery_items SET delivered = $2, status = $3, version = version + 1 WHERE id = $1',
            [id, delivered, status],
          );
          await q.query(
            'INSERT INTO recovery_updates (item_id, actor_id, status, delivered, note) VALUES ($1, auth.uid(), $2, $3, $4)',
            [id, status, delivered, b.note ?? null],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'recovery.updated',
            targetType: 'recovery_item',
            targetId: id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { status, delivered },
          });
        })
        .catch(rls);
      res.json({ success: true, version: b.version + 1 });
    }),
  );
  return r;
}
