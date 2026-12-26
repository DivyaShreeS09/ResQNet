import { jwtVerify, createRemoteJWKSet, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import { type AppConfig } from './config.js';
import { type Db } from './db.js';
import { randomUUID } from 'node:crypto';
import { type Request, type RequestHandler } from 'express';
import { HttpError, forbidden, unauthenticated, wrap } from './errors.js';
import { type Audit } from './audit.js';

interface VerifiedClaims {
  sub: string;
  email?: string;
  exp: number;
  claims: JWTPayload;
}
export interface TokenVerifier {
  configured: boolean;
  verify(token: string): Promise<VerifiedClaims>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Verifies access tokens issued by an external identity provider.
 * Signature, issuer, audience, expiry and algorithm are all enforced; the algorithm
 * allow-list prevents alg confusion (HS256 only with a configured shared secret,
 * asymmetric algorithms only with a JWKS).
 */
export function createVerifier(
  auth: AppConfig['auth'],
  opts: {
    key?: CryptoKey | Uint8Array | JWTVerifyGetKey;
    algorithms?: string[];
    allowAnonymous?: boolean;
  } = {},
): TokenVerifier {
  let key: CryptoKey | Uint8Array | JWTVerifyGetKey | undefined = opts.key;
  let algorithms = opts.algorithms;
  if (!key && auth.jwksUrl) {
    key = createRemoteJWKSet(new URL(auth.jwksUrl));
    algorithms = algorithms ?? ['ES256', 'RS256', 'EdDSA'];
  } else if (!key && auth.jwtSecret) {
    key = new TextEncoder().encode(auth.jwtSecret);
    algorithms = algorithms ?? ['HS256'];
  }
  const configured = Boolean(key && auth.issuer);
  return {
    configured,
    async verify(token: string) {
      if (!configured || !key) throw new Error('auth_not_configured');
      const { payload } = await jwtVerify(token, key as any, {
        issuer: auth.issuer,
        audience: auth.audience,
        algorithms: algorithms!,
        requiredClaims: ['sub', 'exp'],
        clockTolerance: 5,
      });
      if (typeof payload.sub !== 'string' || !UUID.test(payload.sub)) throw new Error('invalid_subject');
      if (payload.role !== 'authenticated') throw new Error('invalid_role_claim');
      if (payload.is_anonymous === true && !opts.allowAnonymous) throw new Error('anonymous_session');
      return {
        sub: payload.sub,
        email: typeof payload.email === 'string' && payload.email ? payload.email : undefined,
        exp: payload.exp as number,
        claims: payload,
      };
    },
  };
}

interface Assignment {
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
async function loadPrincipal(db: Db, v: VerifiedClaims): Promise<Principal> {
  return db.withContext({ kind: 'service' }, async q => {
    // Read first: writing on every request made one person's parallel requests queue for the same row, each holding a connection.
    let p = await q.query('SELECT status, display_name, email FROM profiles WHERE id = $1', [v.sub]);
    if (!p.rows[0] || (v.email && !p.rows[0].email))
      p = await q.query(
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

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      principal?: Principal;
      requestId: string;
    }
  }
}

export const requestContext: RequestHandler = (req, res, next) => {
  req.requestId = randomUUID();
  res.setHeader('X-Request-Id', req.requestId);
  next();
};

function bearerToken(req: Request): string | null {
  const h = req.headers.authorization;
  if (!h) return null;
  const [scheme, token, ...rest] = h.split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !token || rest.length)
    throw unauthenticated('Malformed Authorization header', 'invalid_token');
  return token;
}

export interface AuthDeps {
  db: Db;
  verifier: TokenVerifier;
  audit: Audit;
}

/** Attaches req.principal when a valid token is presented. Anonymous requests pass through; bad tokens are rejected. */
export const authenticate = ({ db, verifier, audit }: AuthDeps): RequestHandler =>
  wrap(async (req, _res, next) => {
    const token = bearerToken(req);
    if (!token) return next();
    if (!verifier.configured)
      throw new HttpError(503, 'auth_not_configured', 'Authentication is not configured on this server');
    let claims;
    try {
      claims = await verifier.verify(token);
    } catch (e) {
      void audit.record({
        action: 'auth.token_rejected',
        outcome: 'denied',
        requestId: req.requestId,
        meta: { reason: (e as Error).name === 'JWTExpired' ? 'expired' : (e as Error).message?.slice(0, 80) },
      });
      throw unauthenticated('Invalid or expired token', 'invalid_token');
    }
    const principal = await loadPrincipal(db, claims);
    if (principal.status !== 'active') {
      void audit.record({
        actorId: principal.id,
        action: 'auth.deactivated_account_rejected',
        outcome: 'denied',
        requestId: req.requestId,
      });
      throw new HttpError(403, 'account_deactivated', 'This account has been deactivated');
    }
    req.principal = principal;
    next();
  });

export const requireAuth: RequestHandler = (req, _res, next) => {
  if (!req.principal) return next(unauthenticated());
  next();
};

/** Requires the caller to hold `perm` through any active assignment. Jurisdiction is checked per resource. */
export const requirePermission =
  (perm: string, audit: Audit): RequestHandler =>
  (req, _res, next) => {
    if (!req.principal) return next(unauthenticated());
    if (!holdsPermission(req.principal, perm)) {
      void audit.record({
        actorId: req.principal.id,
        action: 'authz.denied',
        targetType: 'permission',
        targetId: perm,
        outcome: 'denied',
        requestId: req.requestId,
        meta: { method: req.method, path: req.path },
      });
      return next(forbidden());
    }
    next();
  };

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
