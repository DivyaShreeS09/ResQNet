import pg from 'pg';
import { migrate } from '../../scripts/db-migrate.js';

export const TEST_ADMIN_URL =
  process.env.TEST_DATABASE_ADMIN_URL ??
  'postgres://postgres:resqnet_local_only@127.0.0.1:55440/resqnet_test';

/** Rebuilds the isolated TEST database from the version-controlled migrations. Refuses anything not named *_test. */
export default async function setup() {
  const u = new URL(TEST_ADMIN_URL);
  if (!/_test$/.test(u.pathname.slice(1)) || !['127.0.0.1', 'localhost'].includes(u.hostname)) {
    throw new Error('Refusing to reset a database that is not a local *_test database');
  }
  const c = new pg.Client({ connectionString: TEST_ADMIN_URL });
  await c.connect();
  try {
    await c.query(
      'DROP SCHEMA IF EXISTS simulation CASCADE; DROP SCHEMA IF EXISTS app CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;',
    );
    await c.query(
      'GRANT USAGE, CREATE ON SCHEMA public TO postgres; GRANT USAGE ON SCHEMA public TO PUBLIC, anon, authenticated, service_role, resqnet_api;',
    );
  } finally {
    await c.end();
  }
  await migrate(TEST_ADMIN_URL);
}
