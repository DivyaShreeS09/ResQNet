import { expect, test, type Page } from '@playwright/test';
import { SignJWT } from 'jose';
import pg from 'pg';

const AUTH = 'http://127.0.0.1:9999', SECRET = 'local-dev-jwt-secret-change-me-0123456789', PASSWORD = 'correct-horse-battery-1';
/** The throw-away database of the project that is running (see scripts/e2e-server.mjs). */
export const dbUrl = () => `postgres://postgres:resqnet_local_only@127.0.0.1:55440/resqnet_e2e_${test.info().project.name}`;
export async function sql<T = any>(q: string, p: unknown[] = []): Promise<T[]> { const c = new pg.Client({ connectionString: dbUrl() }); await c.connect(); try { return (await c.query(q, p)).rows; } finally { await c.end(); } }
export interface Person { id: string; email: string; name: string }
/** A local account with verified roles, in the throw-away database only. */
export async function person(name: string, roles: [role: string, area: string | null][]): Promise<Person> {
  const jwt = await new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'HS256' }).setIssuer(AUTH).setExpirationTime('5m').sign(new TextEncoder().encode(SECRET)); const email = `${test.info().project.name}-${name.toLowerCase().replace(/\W/g, '')}-${Date.now()}@example.invalid`;
  const r = await fetch(`${AUTH}/admin/users`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt}` }, body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }) }); expect(r.status).toBe(200); const id = (await r.json()).id;
  await sql('INSERT INTO profiles (id, email, display_name) VALUES ($1,$2,$3)', [id, email, name]); const other = (await sql('SELECT id FROM profiles WHERE id <> $1 LIMIT 1', [id]))[0]?.id ?? (await sql("INSERT INTO profiles (id, email, display_name) VALUES (gen_random_uuid(),'test-checker@example.invalid','TEST checker') RETURNING id"))[0].id;   // roles must be checked by somebody else
  for (const [role, area] of roles) await sql(`INSERT INTO user_role_assignments (user_id, role_key, area_id, status, created_by, verified_by, verified_at, verification_note) VALUES ($1,$2,$3,'active',$4,$4,now(),'browser test in a throw-away database')`, [id, role, area, other]);
  return { id, email, name };
}
/** Blocks and records anything that would leave this machine. */
export async function hermetic(page: Page): Promise<string[]> { const out: string[] = []; await page.route(u => /^https?:/.test(u.href) && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u.href), r => { out.push(r.request().url()); return r.abort(); }); return out; }
export async function signIn(page: Page, p: Person) { await page.goto('/app/account'); await page.getByLabel('Email').fill(p.email); await page.getByLabel('Password').fill(PASSWORD); await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click(); await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible(); }
