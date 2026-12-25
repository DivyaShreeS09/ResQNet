import type { Store, Options, ClientRateLimitInfo } from 'express-rate-limit';
import type { Db } from '../db/db.js';
import { log } from '../logger.js';
import { HttpError } from '../errors.js';

/**
 * Postgres-backed counters so limits are shared by every app instance (the default in-memory store is per process).
 * Outage behaviour is chosen per mount:
 *  - FAIL OPEN (default; citizen and emergency routes): the request is allowed, because dropping a legitimate emergency report
 *    is worse than briefly not rate limiting. The condition is logged so it is visible.
 *  - FAIL CLOSED (privileged administrative routes): the request is refused with an explicit 503 and Retry-After, so a store
 *    outage can never silently remove the brake from import, ingestion or account-management actions.
 */
export class PgRateLimitStore implements Store {
  localKeys = false;
  prefix: string;
  private windowMs = 60_000;
  constructor(
    private db: Db,
    prefix: string,
    private failClosed = false,
  ) {
    this.prefix = `${prefix}:`;
  }
  init(options: Options) {
    this.windowMs = options.windowMs;
  }
  async increment(key: string): Promise<ClientRateLimitInfo> {
    try {
      const r = await this.db.withContext({ kind: 'anon' }, q =>
        q.query('SELECT hits, reset_at FROM app.rate_limit_hit($1, $2)', [
          this.prefix + key.slice(0, 150),
          this.windowMs,
        ]),
      );
      return { totalHits: r.rows[0].hits, resetTime: new Date(r.rows[0].reset_at) };
    } catch {
      if (this.failClosed) {
        log.warn('rate_limit_store_unavailable_failing_closed', { prefix: this.prefix });
        throw new HttpError(
          503,
          'rate_limit_unavailable',
          'Request limiting is temporarily unavailable, so this administrative action was refused. Retry shortly.',
          { retryAfterSeconds: 30 },
        );
      }
      log.warn('rate_limit_store_unavailable_failing_open', { prefix: this.prefix });
      return { totalHits: 1, resetTime: new Date(Date.now() + this.windowMs) };
    }
  }
  async decrement(): Promise<void> {
    /* skipSuccessfulRequests is not used */
  }
  async resetKey(): Promise<void> {
    /* counters expire on their own */
  }
}
