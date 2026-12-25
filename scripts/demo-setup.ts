/**
 * Prepares an EMPTY database for the public demonstration (DEMO_MODE): migrations, the limited role the app signs in with, and made-up practice data.
 * It copies nothing from any other database, and it stops if the target already holds people, reports or government readings.
 * It makes NO accounts unless the three sign-in values below are given; without them only the public pages can be used. It ends with the check in demo-check.ts.
 *   DATABASE_ADMIN_URL   owner connection to the new database (for Supabase: the "Session pooler" address)
 *   DEMO_API_PASSWORD    password for the limited role resqnet_api; use the same value in the app's DATABASE_URL
 *   Only to let invited people in (all three, or none):
 *   AUTH_ADMIN_URL       sign-in service, e.g. https://<ref>.supabase.co/auth/v1     AUTH_SERVICE_KEY  its service key (this script only, never the app)
 *   DEMO_ACCOUNTS_FILE   where to write the practice accounts; must be outside this repository
 *   ALLOW_REMOTE_MIGRATIONS=yes is needed for a database that is not on this computer.
 *   npm run demo:setup
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { migrate } from './db-migrate';
import { checkDemo } from './demo-check';
import { addPracticeData } from './practice-data.mjs';
import { seedEvents } from './seed-events';

const need = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`${k} is required`);
  return v;
};
async function main() {
  const url = need('DATABASE_ADMIN_URL'),
    pw = need('DEMO_API_PASSWORD'),
    invited = ['AUTH_ADMIN_URL', 'AUTH_SERVICE_KEY', 'DEMO_ACCOUNTS_FILE'].some(k => process.env[k]);
  const auth = invited
      ? { url: need('AUTH_ADMIN_URL').replace(/\/$/, ''), key: need('AUTH_SERVICE_KEY') }
      : null,
    out = invited ? path.resolve(need('DEMO_ACCOUNTS_FILE')) : '';
  if (!/^[A-Za-z0-9_-]{24,}$/.test(pw))
    throw new Error('DEMO_API_PASSWORD must be at least 24 letters, digits, - or _');
  if (
    invited &&
    !path.relative(process.cwd(), out).startsWith('..') &&
    !path.isAbsolute(path.relative(process.cwd(), out))
  )
    throw new Error('DEMO_ACCOUNTS_FILE must be outside the repository');
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    if ((await c.query(`SELECT to_regclass('public.profiles') AS t`)).rows[0].t)
      for (const t of ['profiles', 'reports', 'data_records', 'hydro_observations', 'hazard_records'])
        if ((await c.query(`SELECT 1 FROM ${t} LIMIT 1`)).rowCount)
          throw new Error(`This database is not empty (${t}). The demonstration needs its own new database.`);
    // Hosted Supabase may give its public API roles every right on new tables. The migrations grant exactly what each role needs.
    for (const kind of ['TABLES', 'SEQUENCES', 'FUNCTIONS'])
      await c.query(
        `ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON ${kind} FROM anon, authenticated, service_role`,
      );
    console.log(`Migrations applied: ${(await migrate(url)).length}`);
    if (!(await c.query(`SELECT 1 FROM pg_roles WHERE rolname = 'resqnet_api'`)).rowCount)
      await c.query('CREATE ROLE resqnet_api LOGIN NOINHERIT NOBYPASSRLS');
    await c.query(`ALTER ROLE resqnet_api PASSWORD '${pw}'`); // checked above: letters, digits, - and _ only
    await c.query('GRANT anon, authenticated, service_role TO resqnet_api');
    console.log(`Past events with their public sources: ${await seedEvents(c, false)}`); // needed by scenario matching and the planning agent
    const { password, lines } = await addPracticeData(c, auth, 'DEMO');
    if (invited)
      fs.writeFileSync(
        out,
        `ResQNet demonstration accounts. They open only made-up areas. Give them only to people you invite.\nPassword for all: ${password}\n\n${lines.join('\n')}\n`,
        { mode: 0o600 },
      );
    await c.query(fs.readFileSync(path.join(import.meta.dirname, 'demo-reset.sql'), 'utf8'));
    console.log(await checkDemo(c, invited));
    console.log(invited ? `Ready. Practice accounts are listed in ${out}` : 'Ready. It holds no accounts.');
  } finally {
    await c.end();
  }
}
main().catch(e => {
  console.error(e.message);
  process.exit(1);
});
