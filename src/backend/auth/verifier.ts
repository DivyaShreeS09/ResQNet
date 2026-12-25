import { jwtVerify, createRemoteJWKSet, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import type { AppConfig } from '../config.js';

export interface VerifiedClaims {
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
