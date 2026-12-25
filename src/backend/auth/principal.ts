import type { Db } from '../db/db.js';
import type { VerifiedClaims } from './verifier.js';

export interface Assignment {
  id: string;
  roleKey: string;
  areaId: string | null;
  technical: boolean;
  permissions: string[];
}
export interface Principal {
  id: string;
  email?: string;
  displayName: string | null;
  status: 'active' | 'deactivated';
  assignments: Assignment[];
  tokenExp: number;
  claims: Record<string, unknown>;
}

/**
 * Builds the caller's identity from the VERIFIED token subject plus database state.
 * Nothing privileged is ever read from the token itself: roles and jurisdictions come
 * from active, administrator-verified assignments, so deactivation and revocation
 * take effect on the very next request.
 */
export async function loadPrincipal(db: Db, v: VerifiedClaims): Promise<Principal> {
  return db.withContext({ kind: 'service' }, async q => {
    const p = await q.query(
      `INSERT INTO profiles (id, email) VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET email = coalesce(profiles.email, EXCLUDED.email)
       RETURNING status, display_name`,
      [v.sub, v.email ?? null],
    );
    const a = await q.query(
      `SELECT a.id, a.role_key, a.area_id, r.technical,
              array_agg(rp.permission_key ORDER BY rp.permission_key) AS permissions
       FROM user_role_assignments a
       JOIN roles r ON r.key = a.role_key
       JOIN role_permissions rp ON rp.role_key = a.role_key
       WHERE a.user_id = $1 AND a.status = 'active' AND a.valid_from <= now()
         AND (a.valid_until IS NULL OR a.valid_until > now())
       GROUP BY a.id, a.role_key, a.area_id, r.technical`,
      [v.sub],
    );
    return {
      id: v.sub,
      email: v.email,
      displayName: p.rows[0].display_name,
      status: p.rows[0].status,
      assignments: a.rows.map(r => ({
        id: r.id,
        roleKey: r.role_key,
        areaId: r.area_id,
        technical: r.technical,
        permissions: r.permissions,
      })),
      tokenExp: v.exp,
      claims: v.claims as Record<string, unknown>,
    };
  });
}

export const holdsPermission = (p: Principal, perm: string) =>
  p.assignments.some(a => a.permissions.includes(perm));
