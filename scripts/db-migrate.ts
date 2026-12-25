/**
 * Applies supabase/migrations/*.sql in order, recording them in public.schema_migrations.
 * Refuses non-local databases unless ALLOW_REMOTE_MIGRATIONS=yes is set explicitly.
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet npm run db:migrate
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

export async function migrate(url: string, dir = path.resolve('supabase/migrations')): Promise<string[]> {
  const host = new URL(url).hostname;
  const local = ['127.0.0.1', 'localhost', '::1', 'db'].includes(host);
  if (!local && process.env.ALLOW_REMOTE_MIGRATIONS !== 'yes') {
    throw new Error(
      `Refusing to migrate non-local database host "${host}". Set ALLOW_REMOTE_MIGRATIONS=yes only after review.`,
    );
  }
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  const applied: string[] = [];
  try {
    await client.query(
      'CREATE TABLE IF NOT EXISTS public.schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const done = new Set(
      (await client.query('SELECT name FROM public.schema_migrations')).rows.map(r => r.name),
    );
    for (const file of fs
      .readdirSync(dir)
      .filter(f => f.endsWith('.sql'))
      .sort()) {
      if (done.has(file)) continue;
      await client.query('BEGIN');
      try {
        await client.query(fs.readFileSync(path.join(dir, file), 'utf8'));
        await client.query('INSERT INTO public.schema_migrations (name) VALUES ($1)', [file]);
        await client.query('COMMIT');
        applied.push(file);
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`Migration ${file} failed: ${(e as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }
  return applied;
}

if (process.argv[1] && /db-migrate\.(ts|js|cjs)$/.test(process.argv[1])) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) {
    console.error('DATABASE_ADMIN_URL is required');
    process.exit(1);
  }
  migrate(url)
    .then(a => console.log(a.length ? `Applied: ${a.join(', ')}` : 'Database is up to date'))
    .catch(e => {
      console.error(e.message);
      process.exit(1);
    });
}
