import pg from 'pg';

// DATE columns (e.g. access_verified_on, valid_from) are calendar dates, not instants: keep them as 'YYYY-MM-DD' so timezones never shift them.
pg.types.setTypeParser(1082, (v: string) => v);
import { HttpError } from './errors.js';

export type DbContext =
  | { kind: 'anon' }
  | { kind: 'user'; userId: string; claims: Record<string, unknown> }
  | { kind: 'service' }
  | { kind: 'worker' }; // ingestion worker: least-privilege role ingest_worker

export interface Queryable {
  query<R extends pg.QueryResultRow = any>(text: string, values?: unknown[]): Promise<pg.QueryResult<R>>;
}

export interface Db {
  /**
   * Runs `fn` in one transaction under the Postgres role matching the context.
   * 'anon' / 'user' run with row level security enforced; 'service' is used only
   * after the application has performed explicit authorization checks.
   */
  withContext<T>(ctx: DbContext, fn: (q: Queryable) => Promise<T>): Promise<T>;
  ping(): Promise<boolean>;
  close(): Promise<void>;
}

const ROLE: Record<DbContext['kind'], string> = {
  anon: 'anon',
  user: 'authenticated',
  service: 'service_role',
  worker: 'ingest_worker',
};

export function createDb(connectionString: string | undefined): Db {
  if (!connectionString) {
    const fail = () => {
      throw new HttpError(503, 'database_not_configured', 'No database is configured');
    };
    return { withContext: async () => fail(), ping: async () => false, close: async () => {} };
  }
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000, // a small host can pause for several seconds under load
  });
  pool.on('error', () => {
    /* idle client errors are surfaced on next use */
  });
  return {
    async withContext(ctx, fn) {
      let client: pg.PoolClient;
      try {
        client = await pool.connect();
      } catch {
        throw new HttpError(503, 'database_unavailable', 'Database is unavailable');
      }
      try {
        await client.query('BEGIN');
        await client.query(`SET LOCAL ROLE ${ROLE[ctx.kind]}; SET LOCAL jit = off`); // JIT compilation costs more than it saves on this app's short queries
        if (ctx.kind === 'user') {
          await client.query(
            `SELECT set_config('request.jwt.claims', $1, true), set_config('request.jwt.claim.sub', $2, true)`,
            [JSON.stringify({ sub: ctx.userId, role: 'authenticated' }), ctx.userId],
          );
        }
        const out = await fn(client);
        await client.query('COMMIT');
        return out;
      } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        client.release();
      }
    },
    async ping() {
      try {
        await pool.query('SELECT 1');
        return true;
      } catch {
        return false;
      }
    },
    close: () => pool.end(),
  };
}
