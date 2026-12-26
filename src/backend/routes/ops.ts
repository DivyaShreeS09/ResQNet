import { DETAIL_KEYS } from '../../shared/resources';
import { Router } from 'express';
import { z } from 'zod';
import { auditIn } from '../audit.js';
import { requireAuth, requirePermission } from '../auth.js';
import { HttpError, notFound, wrap, forbidden } from '../errors.js';
import { available } from '../../shared/provenance.js';
import { idParam, lat, lng, phone, userCtx, uuid, type Deps } from './shared.js';

/** What staff report about a centre or hospital. Unknown is left out, never guessed. */
const supply = z.enum(['ok', 'low', 'out']);
const services = z
  .object({
    food: supply,
    water: supply,
    medical: supply,
    power: supply,
    icuTotal: z.number().int().min(0).max(10_000),
    icuFree: z.number().int().min(0).max(10_000),
    trauma: z.boolean(),
  })
  .partial()
  .strict()
  .refine(v => v.icuFree === undefined || (v.icuTotal !== undefined && v.icuFree <= v.icuTotal), {
    message: 'Free beds need a total and cannot be more than it',
  });
const unit = {
  supplyPct: z.number().int().min(0).max(100).optional(),
  crew: z.number().int().min(0).max(10_000).optional(),
  equipment: z.string().trim().max(500).optional(),
  contactPhone: phone.optional(),
  details: z.partialRecord(z.enum(DETAIL_KEYS), z.string().trim().max(120)).optional(),
};
const facility = z
  .object({
    kind: z.enum(['shelter', 'hospital', 'fire_station', 'police_station', 'other']),
    name: z.string().trim().min(1).max(200),
    areaId: uuid,
    location: z.object({ lat, lng }).optional(),
    operationalStatus: z.string().max(60).optional(),
    capacityTotal: z.number().int().min(0).optional(),
    capacityAvailable: z.number().int().min(0).optional(),
    capacityAsOf: z.string().datetime({ offset: true }).optional(),
    contactPhone: phone.optional(),
    sourceId: uuid.optional(),
    originalRecordId: z.string().max(200).optional(),
  })
  .strict();
const resource = z
  .object({
    kind: z.string().trim().min(1).max(60),
    label: z.string().trim().min(1).max(200),
    areaId: uuid,
    location: z.object({ lat, lng }).optional(),
    status: z.string().max(60).optional(),
    statusAsOf: z.string().datetime({ offset: true }).optional(),
    quantity: z.number().int().min(0).max(1_000_000).default(1),
    unit: z.string().trim().min(1).max(30).default('item'),
    ...unit,
  })
  .strict();
const resourcePatch = z
  .object({
    quantity: z.number().int().min(0).max(1_000_000).optional(),
    status: z.string().trim().min(1).max(60).optional(),
    ...unit,
  })
  .strict()
  .refine(v => Object.values(v).some(x => x !== undefined), { message: 'Nothing to change' });
const facilityPatch = z
  .object({
    operationalStatus: z.enum(['open', 'closed', 'full', 'unknown']).optional(),
    capacityTotal: z.number().int().min(0).max(1_000_000).optional(),
    capacityAvailable: z.number().int().min(0).max(1_000_000).optional(),
    services: services.optional(),
  })
  .strict()
  .refine(v => Object.values(v).some(x => x !== undefined), { message: 'Nothing to change' });
const notif = z
  .object({
    channel: z.enum(['in_app', 'push', 'sms', 'cell_broadcast']),
    title: z.string().trim().min(1).max(120),
    body: z.string().trim().min(1).max(1000),
    areaId: uuid,
    contentOrigin: z.literal('human').default('human'),
  })
  .strict();

const pgErr = (e: unknown) => {
  const c = (e as { code?: string }).code;
  if (c === '23514')
    return new HttpError(
      422,
      'constraint_violation',
      'Values violate a data constraint (e.g. capacity needs capacityAsOf)',
    );
  if (c === '23503') return new HttpError(422, 'unknown_reference', 'Unknown area or source');
  if (c === '42501') return forbidden(); // RLS denial
  return e;
};

export function opsRoutes(d: Deps): { facilities: Router; resources: Router; notifications: Router } {
  const need = (p: string) => requirePermission(p, d.audit);

  // ------------------------------------------------------------ facilities (detail + writes; RLS enforced)
  const f = Router();
  f.use(requireAuth);
  f.get(
    '/',
    need('facilities.read_detail'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          `SELECT id, kind, name, area_id AS "areaId", ST_Y(location) AS lat, ST_X(location) AS lng, verification, operational_status AS "operationalStatus",
              capacity_total AS "capacityTotal", capacity_available AS "capacityAvailable", capacity_as_of AS "capacityAsOf", contact_phone AS "contactPhone",
              services, services_as_of AS "servicesAsOf"
       FROM facilities ORDER BY name LIMIT 500`,
        ),
      );
      res.json(available(rows.rows, undefined, 'no_facilities_in_your_jurisdiction'));
    }),
  );
  f.post(
    '/',
    need('facilities.write'),
    wrap(async (req, res) => {
      const b = facility.parse(req.body);
      try {
        const id = await d.db.withContext(userCtx(req), async q => {
          const ins = await q.query(
            `INSERT INTO facilities (kind,name,area_id,location,operational_status,capacity_total,capacity_available,capacity_as_of,contact_phone,source_id,original_record_id)
           VALUES ($1,$2,$3, CASE WHEN $4::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($5,$4),4326) END,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
            [
              b.kind,
              b.name,
              b.areaId,
              b.location?.lat ?? null,
              b.location?.lng ?? null,
              b.operationalStatus ?? null,
              b.capacityTotal ?? null,
              b.capacityAvailable ?? null,
              b.capacityAsOf ?? null,
              b.contactPhone ?? null,
              b.sourceId ?? null,
              b.originalRecordId ?? null,
            ],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'facility.created',
            targetType: 'facility',
            targetId: ins.rows[0].id,
            outcome: 'success',
            requestId: req.requestId,
          });
          return ins.rows[0].id;
        });
        res.status(201).json({ success: true, id, verification: 'unverified' });
      } catch (e) {
        if ((e as { code?: string }).code === '42501' || /row-level security/.test((e as Error).message)) {
          void d.audit.record({
            actorId: req.principal!.id,
            action: 'authz.denied',
            targetType: 'area',
            targetId: b.areaId,
            outcome: 'denied',
            requestId: req.requestId,
            meta: { op: 'facility.create' },
          });
          throw forbidden('No facilities.write permission for that area');
        }
        throw pgErr(e);
      }
    }),
  );
  /** Occupancy and opening status, stamped with the time of entry. Never changes the verification state. */
  f.patch(
    '/:id',
    need('facilities.write'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const b = facilityPatch.parse(req.body);
      const cap = b.capacityTotal !== undefined || b.capacityAvailable !== undefined;
      const n = await d.db
        .withContext(userCtx(req), async q => {
          const u = await q.query(
            `UPDATE facilities SET operational_status = coalesce($2, operational_status), capacity_total = coalesce($3, capacity_total), capacity_available = coalesce($4, capacity_available), capacity_as_of = CASE WHEN $5 THEN now() ELSE capacity_as_of END,
        services = coalesce($6::jsonb, services), services_as_of = CASE WHEN $6::jsonb IS NULL THEN services_as_of ELSE now() END WHERE id = $1`,
            [
              id,
              b.operationalStatus ?? null,
              b.capacityTotal ?? null,
              b.capacityAvailable ?? null,
              cap,
              b.services ? JSON.stringify(b.services) : null,
            ],
          );
          if (u.rowCount)
            await auditIn(q, {
              actorId: req.principal!.id,
              action: 'facility.updated',
              targetType: 'facility',
              targetId: id,
              outcome: 'success',
              requestId: req.requestId,
              meta: b,
            });
          return u.rowCount;
        })
        .catch(e => {
          throw (e as { code?: string }).code === '23514'
            ? new HttpError(422, 'constraint_violation', 'Free places cannot be more than the total.')
            : pgErr(e);
        });
      if (!n) throw notFound('Facility');
      res.json({ success: true });
    }),
  );
  // Verification is a separate, higher-trust act requiring a registered source.
  f.post(
    '/:id/verify',
    need('datasources.manage'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const { sourceId } = z.object({ sourceId: uuid }).strict().parse(req.body);
      await d.db.withContext({ kind: 'service' }, async q => {
        const a = await q.query('SELECT area_id FROM facilities WHERE id = $1', [id]);
        if (!a.rowCount) throw notFound('Facility');
        const ok = await q.query(
          `SELECT 1 FROM user_role_assignments ua JOIN role_permissions rp ON rp.role_key = ua.role_key AND rp.permission_key = 'datasources.manage'
        WHERE ua.user_id = $1 AND ua.status='active' AND ua.area_id IS NOT NULL AND app.area_covers(ua.area_id, $2)`,
          [req.principal!.id, a.rows[0].area_id],
        );
        if (!ok.rowCount) throw forbidden("No data-source authority over that facility's area");
        await q.query(`UPDATE facilities SET verification='verified', source_id=$2 WHERE id=$1`, [
          id,
          sourceId,
        ]);
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'facility.verified',
          targetType: 'facility',
          targetId: id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { sourceId },
        });
      });
      res.json({ success: true });
    }),
  );

  // ------------------------------------------------------------ internal resources
  const rs = Router();
  rs.use(requireAuth);
  rs.get(
    '/',
    need('resources.read'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          `SELECT id, kind, label, area_id AS "areaId", ST_Y(location) AS lat, ST_X(location) AS lng, status, status_as_of AS "statusAsOf", verification, quantity, unit, app.allocated(id) AS allocated, supply_pct AS "supplyPct", supply_as_of AS "supplyAsOf", crew, equipment, contact_phone AS "contactPhone", details,
              (SELECT json_agg(json_build_object('number', i.number::int, 'title', i.title, 'quantity', a.quantity)) FROM resource_allocations a JOIN incidents i ON i.id = a.incident_id WHERE a.resource_id = resources.id AND a.released_at IS NULL) AS "setAsideFor" FROM resources ORDER BY label LIMIT 500`,
        ),
      );
      res.json(available(rows.rows, undefined, 'no_resource_records_loaded'));
    }),
  );
  rs.post(
    '/',
    need('resources.write'),
    wrap(async (req, res) => {
      const b = resource.parse(req.body);
      try {
        const id = await d.db.withContext(userCtx(req), async q => {
          const ins = await q.query(
            `INSERT INTO resources (kind,label,area_id,location,status,status_as_of,quantity,unit,supply_pct,supply_as_of,crew,equipment,contact_phone,details) VALUES ($1,$2,$3, CASE WHEN $4::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($5,$4),4326) END,$6,$7,$8,$9,$10::int, CASE WHEN $10::int IS NULL THEN NULL ELSE now() END,$11,$12,$13,$14) RETURNING id`,
            [
              b.kind,
              b.label,
              b.areaId,
              b.location?.lat ?? null,
              b.location?.lng ?? null,
              b.status ?? null,
              b.statusAsOf ?? null,
              b.quantity,
              b.unit,
              b.supplyPct ?? null,
              b.crew ?? null,
              b.equipment || null,
              b.contactPhone ?? null,
              b.details ?? {},
            ],
          );
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'resource.created',
            targetType: 'resource',
            targetId: ins.rows[0].id,
            outcome: 'success',
            requestId: req.requestId,
          });
          return ins.rows[0].id;
        });
        res.status(201).json({ success: true, id });
      } catch (e) {
        if ((e as { code?: string }).code === '42501' || /row-level security/.test((e as Error).message))
          throw forbidden('No resources.write permission for that area');
        throw pgErr(e);
      }
    }),
  );

  rs.patch(
    '/:id',
    need('resources.write'),
    wrap(async (req, res) => {
      const id = idParam(req);
      const b = resourcePatch.parse(req.body);
      const n = await d.db
        .withContext(userCtx(req), async q => {
          const u = await q.query(
            `UPDATE resources SET quantity = coalesce($2, quantity), status = coalesce($3, status), status_as_of = CASE WHEN $3 IS NULL THEN status_as_of ELSE now() END,
        supply_pct = coalesce($4::int, supply_pct), supply_as_of = CASE WHEN $4::int IS NULL THEN supply_as_of ELSE now() END, crew = coalesce($5, crew), equipment = coalesce($6, equipment), contact_phone = coalesce($7, contact_phone), details = details || coalesce($8::jsonb, '{}') WHERE id = $1`,
            [
              id,
              b.quantity ?? null,
              b.status ?? null,
              b.supplyPct ?? null,
              b.crew ?? null,
              b.equipment ?? null,
              b.contactPhone ?? null,
              b.details ?? null,
            ],
          );
          if (u.rowCount)
            await auditIn(q, {
              actorId: req.principal!.id,
              action: 'resource.updated',
              targetType: 'resource',
              targetId: id,
              outcome: 'success',
              requestId: req.requestId,
              meta: b,
            });
          return u.rowCount;
        })
        .catch(e => {
          throw (e as { code?: string }).code === 'RQ001'
            ? new HttpError(
                409,
                'below_allocated',
                'The quantity cannot be lower than what is allocated to incidents.',
              )
            : pgErr(e);
        });
      if (!n) throw notFound('Resource');
      res.json({ success: true });
    }),
  );

  // ------------------------------------------------------------ notifications
  const n = Router();
  n.use(requireAuth);
  n.get(
    '/',
    need('notifications.read'),
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(
          `SELECT id, channel, title, body, area_id AS "areaId", status, status_reason AS "statusReason", provider, is_official AS "isOfficial", created_at AS "createdAt" FROM notifications ORDER BY created_at DESC LIMIT 200`,
        ),
      );
      res.json(available(rows.rows, undefined, 'no_notifications'));
    }),
  );
  n.post(
    '/',
    need('notifications.send'),
    wrap(async (req, res) => {
      const b = notif.parse(req.body);
      // Authorisation for THIS area is checked by the same database function that backs RLS.
      const allowed = await d.db.withContext(userCtx(req), q =>
        q.query('SELECT app.has_permission($1,$2) AS ok', ['notifications.send', b.areaId]),
      );
      if (!allowed.rows[0].ok) {
        void d.audit.record({
          actorId: req.principal!.id,
          action: 'authz.denied',
          targetType: 'area',
          targetId: b.areaId,
          outcome: 'denied',
          requestId: req.requestId,
          meta: { op: 'notification.create', channel: b.channel },
        });
        throw forbidden('No notifications.send permission for that area');
      }
      const provider = d.providers[b.channel];
      const created = await d.db.withContext({ kind: 'service' }, async q => {
        const ins = await q.query(
          `INSERT INTO notifications (channel,title,body,area_id,created_by) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
          [b.channel, b.title, b.body, b.areaId, req.principal!.id],
        );
        await q.query(
          `INSERT INTO notification_events (notification_id,status,detail) VALUES ($1,'created',NULL)`,
          [ins.rows[0].id],
        );
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'notification.created',
          targetType: 'notification',
          targetId: ins.rows[0].id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { channel: b.channel },
        });
        return ins.rows[0].id as string;
      });
      let result;
      try {
        result = await provider.submit({
          id: created,
          channel: b.channel,
          title: b.title,
          body: b.body,
          areaId: b.areaId,
        });
      } catch {
        result = { state: 'failed' as const, reason: 'provider_exception' };
      }
      await d.db.withContext({ kind: 'service' }, async q => {
        await q.query(
          `UPDATE notifications SET status=$2, status_reason=$3, provider=$4, provider_ref=$5 WHERE id=$1`,
          [created, result.state, result.reason ?? null, provider.name, result.providerRef ?? null],
        );
        await q.query(`INSERT INTO notification_events (notification_id,status,detail) VALUES ($1,$2,$3)`, [
          created,
          result.state,
          result.reason ?? null,
        ]);
        await auditIn(q, {
          actorId: req.principal!.id,
          action: 'notification.submitted',
          targetType: 'notification',
          targetId: created,
          outcome: result.state === 'failed' ? 'failure' : 'success',
          requestId: req.requestId,
          meta: { state: result.state, provider: provider.name },
        });
      });
      res.status(result.state === 'disabled' ? 202 : 201).json({
        success: true,
        id: created,
        status: result.state,
        reason: result.reason ?? null,
        provider: provider.name,
        deliveryConfirmed: false,
        message:
          result.state === 'disabled'
            ? 'Not sent: this channel has no authorised provider configured. Nothing was delivered to anyone.'
            : 'Submitted. Delivery to individual recipients is not confirmed.',
      });
    }),
  );

  return { facilities: f, resources: rs, notifications: n };
}
