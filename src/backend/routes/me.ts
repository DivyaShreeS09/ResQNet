import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../auth/middleware.js';
import { wrap } from '../errors.js';
import { phone, userCtx, type Deps } from './shared.js';

export function meRoutes(d: Deps): Router {
  const r = Router();
  r.use(requireAuth);

  r.get(
    '/',
    wrap(async (req, res) => {
      const p = req.principal!;
      const profile = await d.db.withContext(userCtx(req), q =>
        q.query('SELECT display_name AS "displayName", phone, email FROM profiles WHERE id = auth.uid()'),
      );
      res.json({
        success: true,
        user: {
          id: p.id,
          email: profile.rows[0]?.email ?? p.email ?? null,
          displayName: profile.rows[0]?.displayName ?? null,
          phone: profile.rows[0]?.phone ?? null,
        },
        assignments: p.assignments,
        tokenExpiresAt: new Date(p.tokenExp * 1000).toISOString(),
      });
    }),
  );

  const patch = z
    .object({ displayName: z.string().trim().min(1).max(80).optional(), phone: phone.nullable().optional() })
    .strict();
  r.patch(
    '/',
    wrap(async (req, res) => {
      const b = patch.parse(req.body);
      await d.db.withContext(userCtx(req), q =>
        q.query(
          `UPDATE profiles SET display_name = coalesce($1, display_name), phone = CASE WHEN $2::boolean THEN $3 ELSE phone END WHERE id = auth.uid()`,
          [b.displayName ?? null, b.phone !== undefined, b.phone ?? null],
        ),
      );
      res.json({ success: true });
    }),
  );
  return r;
}
