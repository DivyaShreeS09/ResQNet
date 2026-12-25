import type { RequestHandler } from 'express';
import type { Db } from '../db/db.js';
import type { Audit } from '../audit.js';
import { forbidden, unauthenticated, wrap } from '../errors.js';

/**
 * Jurisdiction check for data operations. The decision is made by the database function app.user_may(), which reads only
 * active, in-date assignments: a statewide scope (null) needs a STATE-level (or technical) assignment, an area scope needs an
 * assignment covering that area. Holding the permission through a district assignment never authorises statewide actions.
 */
export async function userMay(
  db: Db,
  userId: string,
  perm: string,
  scopeAreaId: string | null,
): Promise<boolean> {
  const r = await db.withContext({ kind: 'service' }, q =>
    q.query('SELECT app.user_may($1, $2, $3) AS ok', [userId, perm, scopeAreaId]),
  );
  return r.rows[0]?.ok === true;
}

/** Middleware: resolves the scope of the target resource, then enforces userMay. Denials are audited. */
export const requireScope = (
  db: Db,
  audit: Audit,
  perm: string,
  resolve: (req: Parameters<RequestHandler>[0]) => Promise<string | null>,
): RequestHandler =>
  wrap(async (req, _res, next) => {
    if (!req.principal) throw unauthenticated();
    const scope = await resolve(req);
    if (!(await userMay(db, req.principal.id, perm, scope))) {
      void audit.record({
        actorId: req.principal.id,
        action: 'authz.out_of_scope',
        targetType: 'permission',
        targetId: perm,
        outcome: 'denied',
        requestId: req.requestId,
        meta: { scope: scope ?? 'statewide', method: req.method, path: req.path },
      });
      throw forbidden('Your assignment does not cover this jurisdiction');
    }
    next();
  });

/**
 * Source registry configuration (register, edit, enable) is technical administration: it needs the permission through an
 * active TECHNICAL role. Operational authorities (district or state) may read health and review quarantine but cannot
 * change what the platform ingests or switch a source on.
 */
export const requireTechnical = (db: Db, audit: Audit, perm: string): RequestHandler =>
  wrap(async (req, _res, next) => {
    if (!req.principal) throw unauthenticated();
    const r = await db.withContext({ kind: 'service' }, q =>
      q.query(
        `SELECT EXISTS (SELECT 1 FROM user_role_assignments a JOIN profiles p ON p.id = a.user_id AND p.status = 'active'
         JOIN role_permissions rp ON rp.role_key = a.role_key AND rp.permission_key = $2 JOIN roles r ON r.key = a.role_key AND r.technical
        WHERE a.user_id = $1 AND a.status = 'active' AND a.valid_from <= now() AND (a.valid_until IS NULL OR a.valid_until > now())) AS ok`,
        [req.principal.id, perm],
      ),
    );
    if (r.rows[0]?.ok !== true) {
      void audit.record({
        actorId: req.principal.id,
        action: 'authz.not_technical',
        targetType: 'permission',
        targetId: perm,
        outcome: 'denied',
        requestId: req.requestId,
        meta: { method: req.method, path: req.path },
      });
      throw forbidden('Source configuration requires a technical administrator');
    }
    next();
  });
