import { randomUUID } from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import type { Db } from '../db/db.js';
import type { TokenVerifier } from './verifier.js';
import { loadPrincipal, holdsPermission, type Principal } from './principal.js';
import { HttpError, forbidden, unauthenticated, wrap } from '../errors.js';
import type { Audit } from '../audit.js';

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

export function bearerToken(req: Request): string | null {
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
