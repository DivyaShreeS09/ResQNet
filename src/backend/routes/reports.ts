import express, { Router } from 'express';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { auditIn } from '../audit.js';
import { requireAuth, requirePermission } from '../auth/middleware.js';
import { HttpError, notFound, wrap } from '../errors.js';
import { available } from '../../shared/provenance.js';
import { HAZARD_TYPES } from '../../shared/incidents.js';
import { cleanImage } from '../services/images.js';
import { clampInt, idParam, lat, lng, phone, userCtx, type Deps } from './shared.js';

/** Drops control characters and marks that reverse the reading direction. The report itself is never refused for them. */
const text = (max: number) =>
  z
    .string()
    .max(max * 2)
    .transform(s =>
      s.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, ''),
    )
    .pipe(z.string().trim().min(1).max(max));
const createSchema = z
  .object({
    hazardType: z.enum(HAZARD_TYPES),
    severity: z.enum(['low', 'medium', 'high', 'critical']),
    description: text(2000),
    location: z.object({ lat, lng }).optional(),
    locationText: text(300).optional(),
    contactPhone: phone.optional(),
    /** A secret made on the sender's device. Only its hash is stored; it lets someone without an account follow the report. */
    trackingCode: z
      .string()
      .regex(/^[a-f0-9]{32}$/)
      .optional(),
    clientRequestId: z
      .string()
      .regex(/^[A-Za-z0-9_-]{8,64}$/)
      .optional(),
    /** Required on a demonstration server: the sender confirmed that nobody will act on this report. */
    demoAcknowledged: z.literal(true).optional(),
  })
  .strict()
  .refine(v => v.location || v.locationText, {
    message: 'location or locationText is required',
    path: ['location'],
  });

const triageSchema = z
  .object({
    status: z.enum(['under_review', 'verified', 'in_progress', 'resolved', 'dismissed']),
    publicSummary: z.string().trim().max(300).optional(),
    note: z.string().trim().min(1).max(1000).optional(),
  })
  .strict();
const sha = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const trackingCode = z.string().regex(/^[a-f0-9]{32}$/);
const MAX_PHOTOS = 3;
const DAY_BYTES = 500_000_000; // all photos of one day together, so nobody can fill the disk. The report itself is always kept.

// Contact details are limited to the reporter and to responders with triage authority over the row's area.
const SELECT = `SELECT id, hazard_type AS "hazardType", reported_severity AS severity, description, status, area_id AS "areaId",
  ST_Y(location) AS lat, ST_X(location) AS lng, location_text AS "locationText", public_summary AS "publicSummary", duplicate_of AS "duplicateOf", incident_id AS "incidentId",
  CASE WHEN reporter_id = auth.uid() OR app.has_permission('reports.triage', area_id) THEN contact_phone END AS "contactPhone",
  (reporter_id IS NULL) AS anonymous, created_at AS "createdAt", triaged_at AS "triagedAt" FROM reports`;

export function reportRoutes(d: Deps): Router {
  const r = Router();

  // Public intake: no account required. Validation + rate limiting happen before this handler.
  r.post(
    '/',
    wrap(async (req, res) => {
      const b = createSchema.parse(req.body);
      if (d.config.demo && !b.demoAcknowledged)
        throw new HttpError(
          400,
          'demo_not_acknowledged',
          'This is a demonstration. Reports here reach nobody. In danger, call 112.',
        );
      if (d.config.demo && b.contactPhone)
        throw new HttpError(
          400,
          'demo_no_personal_details',
          'This is a demonstration. It does not accept phone numbers or photos.',
        );
      const reporterId = req.principal?.id ?? null;
      const out = await d.db.withContext({ kind: 'service' }, async q => {
        let areaId: string | null = null;
        if (b.location) {
          // Verified, current boundaries only. Overlapping ones give no area, so a person decides.
          const a = await q.query(
            'SELECT area_id FROM app.attribute_point(ST_SetSRID(ST_MakePoint($1,$2),4326))',
            [b.location.lng, b.location.lat],
          );
          areaId = a.rows[0]?.area_id ?? null;
        }
        const ins = await q.query(
          `INSERT INTO reports (client_request_id, reporter_id, contact_phone, hazard_type, reported_severity, description, location, location_text, area_id, tracking_hash)
         VALUES ($1,$2,$3,$4,$5,$6, CASE WHEN $7::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($8,$7),4326) END, $9,$10,$11)
         ON CONFLICT (client_request_id) DO NOTHING RETURNING id, created_at`,
          [
            b.clientRequestId ?? null,
            reporterId,
            b.contactPhone ?? null,
            b.hazardType,
            b.severity,
            b.description,
            b.location?.lat ?? null,
            b.location?.lng ?? null,
            b.locationText ?? null,
            areaId,
            b.trackingCode ? sha(b.trackingCode) : null,
          ],
        );
        if (!ins.rowCount) {
          const ex = await q.query(
            'SELECT id, created_at, reporter_id FROM reports WHERE client_request_id = $1',
            [b.clientRequestId],
          );
          if (ex.rows[0] && (ex.rows[0].reporter_id ?? null) === reporterId)
            return { id: ex.rows[0].id, createdAt: ex.rows[0].created_at, duplicate: true, areaId };
          throw new HttpError(409, 'request_id_conflict', 'clientRequestId already used');
        }
        await auditIn(q, {
          actorId: reporterId,
          action: 'report.created',
          targetType: 'report',
          targetId: ins.rows[0].id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { hazardType: b.hazardType, routed: Boolean(areaId) },
        });
        return { id: ins.rows[0].id, createdAt: ins.rows[0].created_at, duplicate: false, areaId };
      });
      if (!out.duplicate && out.areaId)
        void d.hub.publish({
          type: 'report.created',
          audience: 'scoped',
          permission: 'reports.read',
          areaId: out.areaId,
          data: { id: out.id, hazardType: b.hazardType, severity: b.severity },
        });
      res.status(out.duplicate ? 200 : 201).json({
        success: true,
        id: out.id,
        status: 'submitted',
        receivedAt: out.createdAt,
        duplicate: out.duplicate,
        routed: Boolean(out.areaId),
        message: d.config.demo
          ? 'DEMONSTRATION: stored for practice only. Nobody will act on it. In danger, call 112.'
          : 'Your report has been RECEIVED by ResQNet. This does not mean responders have been dispatched or notified. If you or someone else is in immediate danger, call 112.',
      });
    }),
  );

  /** Status for a sender who holds the tracking code. Returns no description, location, contact or internal notes. */
  r.post(
    '/track',
    wrap(async (req, res) => {
      const b = z.object({ trackingCode }).strict().parse(req.body);
      const row = (
        await d.db.withContext({ kind: 'service' }, q =>
          q.query(
            `SELECT id, status, hazard_type AS "hazardType", created_at AS "receivedAt", triaged_at AS "reviewedAt", (area_id IS NOT NULL) AS routed, (SELECT count(*)::int FROM report_attachments a WHERE a.report_id=reports.id) AS photos FROM reports WHERE tracking_hash=$1`,
            [sha(b.trackingCode)],
          ),
        )
      ).rows[0];
      if (!row) throw notFound('Report');
      res.json({
        success: true,
        data: row,
        message: row.reviewedAt
          ? 'A person has looked at this report.'
          : 'Received and stored. No person has reviewed it yet.',
        notice: 'ResQNet does not send responders. In danger, call 112.',
      });
    }),
  );

  /** The sender takes back the phone number and photos. The report stays, because others may depend on it. */
  r.post(
    '/withdraw-details',
    wrap(async (req, res) => {
      const b = z.object({ trackingCode }).strict().parse(req.body);
      const n = await d.db.withContext({ kind: 'service' }, async q => {
        const row = (
          await q.query('UPDATE reports SET contact_phone=NULL WHERE tracking_hash=$1 RETURNING id', [
            sha(b.trackingCode),
          ])
        ).rows[0];
        if (!row) return null;
        const photos = (await q.query('DELETE FROM report_attachments WHERE report_id=$1', [row.id]))
          .rowCount;
        await auditIn(q, {
          actorId: null,
          action: 'report.details_withdrawn',
          targetType: 'report',
          targetId: row.id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { photos },
        });
        return photos;
      });
      if (n === null) throw notFound('Report');
      res.json({ success: true, photosRemoved: n });
    }),
  );

  /** One photo per request, raw body. Allowed for the sender (tracking code or own account). Camera and location metadata is removed. */
  r.post(
    '/:id/photos',
    express.raw({ type: ['image/jpeg', 'image/png'], limit: '3mb' }),
    wrap(async (req, res) => {
      if (d.config.demo)
        throw new HttpError(
          400,
          'demo_no_personal_details',
          'This is a demonstration. It does not accept phone numbers or photos.',
        );
      const id = idParam(req);
      const code = trackingCode.safeParse(req.get('x-tracking-code'));
      const own = await d.db.withContext({ kind: 'service' }, q =>
        q.query(
          'SELECT 1 FROM reports WHERE id=$1 AND ((tracking_hash IS NOT NULL AND tracking_hash=$2) OR (reporter_id IS NOT NULL AND reporter_id=$3))',
          [id, code.success ? sha(code.data) : null, req.principal?.id ?? null],
        ),
      );
      if (!own.rowCount) throw notFound('Report');
      const img = Buffer.isBuffer(req.body) ? cleanImage(req.body) : null;
      if (!img)
        throw new HttpError(
          415,
          'unsupported_image',
          'Only valid JPEG or PNG photos up to 3 MB are accepted.',
        );
      const out = await d.db.withContext({ kind: 'service' }, async q => {
        await q.query('SELECT 1 FROM reports WHERE id=$1 FOR UPDATE', [id]); // serialises uploads so the photo limit holds
        const h = sha(img.data);
        if (
          (await q.query('SELECT 1 FROM report_attachments WHERE report_id=$1 AND sha256=$2', [id, h]))
            .rowCount
        )
          return 'duplicate';
        if (
          (await q.query('SELECT count(*)::int n FROM report_attachments WHERE report_id=$1', [id])).rows[0]
            .n >= MAX_PHOTOS
        )
          return 'full';
        if (
          Number(
            (
              await q.query(
                `SELECT coalesce(sum(bytes),0) n FROM report_attachments WHERE created_at > now() - interval '1 day'`,
              )
            ).rows[0].n,
          ) +
            img.data.length >
          (d.photoDayBytes ?? DAY_BYTES)
        )
          return 'day';
        await q.query(
          'INSERT INTO report_attachments (report_id, mime, sha256, bytes, data) VALUES ($1,$2,$3,$4,$5)',
          [id, img.mime, h, img.data.length, img.data],
        );
        await auditIn(q, {
          actorId: req.principal?.id ?? null,
          action: 'report.photo_added',
          targetType: 'report',
          targetId: id,
          outcome: 'success',
          requestId: req.requestId,
          meta: { bytes: img.data.length },
        });
        return 'stored';
      });
      if (out === 'day')
        throw new HttpError(
          503,
          'photo_store_full',
          'Your report is stored. Photos cannot be taken right now; this page will try again.',
          { retryAfterSeconds: 3600 },
        );
      if (out === 'full')
        throw new HttpError(409, 'too_many_photos', `A report can hold ${MAX_PHOTOS} photos.`);
      res.status(out === 'stored' ? 201 : 200).json({ success: true, duplicate: out === 'duplicate' });
    }),
  );

  r.get(
    '/',
    requireAuth,
    requirePermission('reports.read', d.audit),
    wrap(async (req, res) => {
      const limit = clampInt(req.query.limit, 100, 1, 200);
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(`${SELECT} ORDER BY created_at DESC LIMIT $1`, [limit]),
      );
      res.json(available(rows.rows, undefined, 'no_reports_in_your_jurisdiction'));
    }),
  );

  r.get(
    '/mine',
    requireAuth,
    wrap(async (req, res) => {
      const rows = await d.db.withContext(userCtx(req), q =>
        q.query(`${SELECT} WHERE reporter_id = auth.uid() ORDER BY created_at DESC LIMIT 100`),
      );
      res.json(available(rows.rows, undefined, 'you_have_not_submitted_reports'));
    }),
  );

  /** Everything a triager needs on one report. Row security limits it to the caller's jurisdiction. */
  r.get(
    '/:id/case',
    requireAuth,
    requirePermission('reports.read', d.audit),
    wrap(async (req, res) => {
      const id = idParam(req);
      const out = await d.db.withContext(userCtx(req), async q => {
        const me = (
          await q.query(
            `SELECT id FROM reports WHERE id=$1 AND app.has_permission('reports.read', area_id)`,
            [id],
          )
        ).rows[0];
        if (!me) return null;
        return {
          updates: (
            await q.query('SELECT status, note, at FROM report_updates WHERE report_id=$1 ORDER BY at', [id])
          ).rows,
          photos: (
            await q.query(
              'SELECT id, mime, bytes, created_at AS "createdAt" FROM report_attachments WHERE report_id=$1 ORDER BY created_at',
              [id],
            )
          ).rows,
          // Suggestions only: same kind of incident, within 500 m and 6 hours. A person decides whether they are the same.
          similar: (
            await q.query(
              `SELECT o.id, o.description, o.status, o.created_at AS "createdAt", round(ST_Distance(o.location::geography, r.location::geography))::int AS "metresAway"
          FROM reports r JOIN reports o ON o.id<>r.id AND o.hazard_type=r.hazard_type AND o.duplicate_of IS NULL AND o.created_at BETWEEN r.created_at - interval '6 hours' AND r.created_at + interval '6 hours' AND ST_DWithin(o.location::geography, r.location::geography, 500)
          WHERE r.id=$1 ORDER BY 5 LIMIT 10`,
              [id],
            )
          ).rows,
        };
      });
      if (!out) throw notFound('Report');
      res.json({ success: true, ...out });
    }),
  );
  r.get(
    '/:id/photos/:photo',
    requireAuth,
    requirePermission('reports.read', d.audit),
    wrap(async (req, res) => {
      const id = idParam(req),
        photo = idParam(req, 'photo');
      const row = (
        await d.db.withContext(userCtx(req), q =>
          q.query('SELECT mime, data FROM report_attachments WHERE id=$1 AND report_id=$2', [photo, id]),
        )
      ).rows[0];
      if (!row) throw notFound('Photo');
      res
        .type(row.mime)
        .set({ 'Cache-Control': 'private, no-store', 'Content-Disposition': 'attachment' })
        .send(row.data);
    }),
  );
  r.post(
    '/:id/duplicate',
    requireAuth,
    requirePermission('reports.triage', d.audit),
    wrap(async (req, res) => {
      const id = idParam(req);
      const b = z.object({ of: z.string().uuid().nullable() }).strict().parse(req.body);
      if (b.of === id)
        throw new HttpError(400, 'invalid_duplicate', 'A report cannot be a duplicate of itself.');
      const n = await d.db.withContext(userCtx(req), async q => {
        if (
          b.of &&
          !(await q.query('SELECT 1 FROM reports WHERE id=$1 AND duplicate_of IS NULL', [b.of])).rowCount
        )
          return 0; // must be visible to the caller and not itself a duplicate
        if (b.of && (await q.query('SELECT 1 FROM reports WHERE duplicate_of=$1', [id])).rowCount)
          throw new HttpError(
            409,
            'has_duplicates',
            'Other reports are linked to this one. Unlink them first.',
          );
        const u = await q.query('UPDATE reports SET duplicate_of=$2 WHERE id=$1', [id, b.of]);
        if (u.rowCount)
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'report.duplicate_linked',
            targetType: 'report',
            targetId: id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { of: b.of },
          });
        return u.rowCount;
      });
      if (!n) throw notFound('Report');
      res.json({ success: true });
    }),
  );

  r.get(
    '/:id',
    requireAuth,
    wrap(async (req, res) => {
      const id = idParam(req);
      const rows = await d.db.withContext(userCtx(req), q => q.query(`${SELECT} WHERE id = $1`, [id]));
      if (!rows.rowCount) throw notFound('Report'); // identical for "absent" and "not yours": no existence oracle
      res.json({ success: true, data: rows.rows[0] });
    }),
  );

  r.patch(
    '/:id',
    requireAuth,
    requirePermission('reports.triage', d.audit),
    wrap(async (req, res) => {
      const id = idParam(req);
      const b = triageSchema.parse(req.body);
      const updated = await d.db.withContext(userCtx(req), async q => {
        const u = await q.query(
          `UPDATE reports SET status = $2, public_summary = coalesce($3, public_summary), triaged_by = auth.uid(), triaged_at = now() WHERE id = $1 RETURNING id, area_id`,
          [id, b.status, b.publicSummary ?? null],
        );
        if (u.rowCount)
          await q.query(
            'INSERT INTO report_updates (report_id, actor_id, status, note) VALUES ($1, auth.uid(), $2, $3)',
            [id, b.status, b.note ?? null],
          );
        if (u.rowCount)
          await auditIn(q, {
            actorId: req.principal!.id,
            action: 'report.triaged',
            targetType: 'report',
            targetId: id,
            outcome: 'success',
            requestId: req.requestId,
            meta: { status: b.status },
          });
        return u.rows[0];
      });
      if (!updated) throw notFound('Report');
      res.json({ success: true, status: b.status });
    }),
  );

  return r;
}
