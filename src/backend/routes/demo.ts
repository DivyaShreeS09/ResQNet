import { Router } from 'express';
import { z } from 'zod';
import { auditIn } from '../audit.js';
import { requireAuth } from '../auth/middleware.js';
import { HttpError, wrap } from '../errors.js';
import { DEMO_ROLES, DEMO_ROLE_KEYS, type DemoRole } from '../../shared/demo.js';
import type { Deps } from './shared.js';

const HOURS = 4;
/** The areas are the made-up ones from scripts/practice-data.mjs. */
const GRANTS: Record<DemoRole, { roleKey: string; area: string | null }> = {
  state: { roleKey: 'state_authority', area: 'DEMO State (made up)' },
  district: { roleKey: 'district_authority', area: 'DEMO North (made up)' },
  responder: { roleKey: 'emergency_responder', area: 'DEMO North (made up)' },
  research: { roleKey: 'research_analyst', area: 'DEMO State (made up)' },
  admin: { roleKey: 'system_admin', area: null },
};

/**
 * Public demonstration only: gives the visitor's own temporary account one practice role over made-up areas.
 * The role ends by itself, and choosing another one replaces it.
 */
export function demoRoutes(d: Deps): Router {
  const r = Router();
  r.post(
    '/role',
    requireAuth,
    wrap(async (req, res) => {
      const { role } = z.object({ role: z.enum(DEMO_ROLE_KEYS) }).parse(req.body);
      const wanted = GRANTS[role];
      const userId = req.principal!.id;
      await d.db.withContext({ kind: 'service' }, async q => {
        const area = wanted.area
          ? (await q.query('SELECT id FROM admin_areas WHERE name = $1', [wanted.area])).rows[0]?.id
          : null;
        const desk = (
          await q.query(`SELECT id FROM profiles WHERE display_name = 'Practice desk (nobody)' LIMIT 1`)
        ).rows[0]?.id;
        if (!desk || area === undefined)
          throw new HttpError(
            503,
            'demo_not_ready',
            'The practice records are not installed on this server.',
          );
        await q.query(
          `UPDATE user_role_assignments SET status = 'revoked', revoked_at = now(), revoked_by = $2
           WHERE user_id = $1 AND status <> 'revoked'`,
          [userId, desk],
        );
        await q.query(
          `INSERT INTO user_role_assignments
             (user_id, role_key, area_id, status, created_by, verified_by, verified_at, verification_note, valid_until)
           VALUES ($1, $2, $3, 'active', $4, $4, now(), 'Practice role in a public demonstration', now() + make_interval(hours => $5))`,
          [userId, wanted.roleKey, area, desk, HOURS],
        );
        await q.query('UPDATE profiles SET display_name = $2 WHERE id = $1', [userId, DEMO_ROLES[role].name]);
        await auditIn(q, {
          actorId: userId,
          action: 'demo.role.chosen',
          targetType: 'profile',
          targetId: userId,
          outcome: 'success',
          requestId: req.requestId,
          meta: { role },
        });
      });
      res.status(201).json({ success: true, role, hours: HOURS });
    }),
  );
  return r;
}

/** Puts the made-up records back as they were. The function exists only in a database made by scripts/demo-setup.ts. */
export async function resetDemo(d: Deps, evenIfBusy: boolean): Promise<boolean> {
  return d.db.withContext({ kind: 'service' }, async q => {
    const there = (await q.query(`SELECT to_regprocedure('app.demo_reset(boolean)') AS f`)).rows[0].f;
    return there ? (await q.query('SELECT app.demo_reset($1) AS done', [evenIfBusy])).rows[0].done : false;
  });
}
