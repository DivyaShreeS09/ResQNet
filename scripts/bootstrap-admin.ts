/**
 * Local-only bootstrap of the FIRST system_admin.
 *
 * - There are no default credentials. The person must first create their own account through the identity provider
 *   (sign-up in the app, or local GoTrue); this script only grants that existing account the technical admin role.
 * - It writes through a direct admin database connection, so it only runs against a local database unless
 *   ALLOW_REMOTE_MIGRATIONS=yes is set deliberately (do not do this for production; provision there via a verified second administrator).
 * - The grant is attributed to a fixed, deactivated "bootstrap-cli" system profile, so it is auditable and cannot log in.
 *
 *   DATABASE_ADMIN_URL=... npm run admin:bootstrap -- --email you@example.org --note "Local developer bootstrap"
 */
import 'dotenv/config';
import pg from 'pg';

const BOOTSTRAP_ID = '00000000-0000-4000-8000-0000000000b0';
const arg = (n: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};

async function main() {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url)
    throw new Error('DATABASE_ADMIN_URL is required (direct admin connection to the LOCAL database).');
  const host = new URL(url).hostname;
  if (
    !['127.0.0.1', 'localhost', '::1', 'db'].includes(host) &&
    process.env.ALLOW_REMOTE_MIGRATIONS !== 'yes'
  )
    throw new Error(`Refusing non-local host "${host}".`);
  if (process.env.NODE_ENV === 'production')
    throw new Error('Refusing to bootstrap with NODE_ENV=production.');
  const email = arg('email');
  const userId = arg('user-id');
  const note = arg('note');
  if (!email && !userId) throw new Error('Provide --email or --user-id of an account that already exists.');
  if (!note || note.length < 10)
    throw new Error('Provide --note "<how you verified this person>" (at least 10 characters).');

  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('BEGIN');
    const u = await c.query(
      'SELECT id, email FROM profiles WHERE ($1::uuid IS NOT NULL AND id = $1::uuid) OR ($2::text IS NOT NULL AND lower(email) = lower($2::text))',
      [userId ?? null, email ?? null],
    );
    if (u.rowCount !== 1)
      throw new Error(
        'No unique existing profile found. The account must sign in once through the identity provider first.',
      );
    await c.query(
      `INSERT INTO profiles (id, display_name, status, deactivated_at) VALUES ($1,'bootstrap-cli (system, cannot log in)','deactivated', now()) ON CONFLICT (id) DO NOTHING`,
      [BOOTSTRAP_ID],
    );
    const ex = await c.query(
      `SELECT 1 FROM user_role_assignments WHERE user_id=$1 AND role_key='system_admin' AND status<>'revoked'`,
      [u.rows[0].id],
    );
    if (ex.rowCount) {
      console.log('That account already holds system_admin. Nothing changed.');
      await c.query('ROLLBACK');
      return;
    }
    await c.query(
      `INSERT INTO user_role_assignments (user_id, role_key, status, created_by, verified_by, verified_at, verification_note) VALUES ($1,'system_admin','active',$2,$2,now(),$3)`,
      [u.rows[0].id, BOOTSTRAP_ID, `bootstrap: ${note}`],
    );
    await c.query(
      `INSERT INTO audit_log (actor_id, action, target_type, target_id, outcome, meta) VALUES ($1,'role.assignment.bootstrap','profile',$2,'success',$3)`,
      [BOOTSTRAP_ID, u.rows[0].id, JSON.stringify({ role: 'system_admin' })],
    );
    await c.query('COMMIT');
    console.log(
      `system_admin granted to profile ${u.rows[0].id}. system_admin is a technical role: it holds no operational (incident/notification) authority.`,
    );
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}
main().catch(e => {
  console.error(`bootstrap failed: ${(e as Error).message}`);
  process.exit(1);
});
