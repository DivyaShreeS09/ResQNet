import { expect, test as base, type Page } from '@playwright/test';
import os from 'node:os';
import { SignJWT } from 'jose';
import pg from 'pg';
import net from 'node:net';
import { randomBytes } from 'node:crypto';

/** Every browser test keeps a diary: crashed pages, a browser that ended, and the app's own fault notes, each with the memory that was free. It is printed and attached when a test fails or a page crashes. */
export const test = base.extend<{ diary: void }>({
  diary: [
    async ({ context, browser }, use, info) => {
      const lines: string[] = [],
        add = (x: string) =>
          lines.push(`${new Date().toISOString()} free ${Math.round(os.freemem() / 1048576)} MB: ${x}`);
      add(`start, ${browser.browserType().name()} ${browser.version()}`);
      const gone = () => add('BROWSER ENDED');
      browser.on('disconnected', gone);
      let crashed = false;
      context.on('page', p => {
        p.on('crash', () => {
          crashed = true;
          add(`PAGE CRASHED at ${p.url()}`);
        });
        p.on('console', m => {
          if (m.text().startsWith('[resqnet fault]')) add(m.text().slice(0, 600));
        });
        p.on('requestfailed', r =>
          add(`request failed: ${r.method()} ${new URL(r.url()).pathname} ${r.failure()?.errorText ?? ''}`),
        );
      });
      await use();
      browser.off('disconnected', gone);
      add(`end, ${info.status}`);
      if (crashed || info.status !== info.expectedStatus) {
        console.log(`diary of "${info.title}":\n  ${lines.slice(-40).join('\n  ')}`);
        await info.attach('diary.txt', { body: lines.join('\n'), contentType: 'text/plain' });
      }
    },
    { auto: true },
  ],
});

const AUTH = 'http://127.0.0.1:9999',
  SECRET = 'local-dev-jwt-secret-change-me-0123456789',
  PASSWORD = 'correct-horse-battery-1';
/** The throw-away database of the project that is running (see scripts/e2e-server.mjs). */
export const dbUrl = () =>
  `postgres://postgres:resqnet_local_only@127.0.0.1:55440/resqnet_e2e_${test.info().project.name}`;
export async function sql<T = any>(q: string, p: unknown[] = []): Promise<T[]> {
  const c = new pg.Client({ connectionString: dbUrl() });
  await c.connect();
  try {
    return (await c.query(q, p)).rows;
  } finally {
    await c.end();
  }
}
export interface Person {
  id: string;
  email: string;
  name: string;
}
/** A local account with verified roles, in the throw-away database only. */
export async function person(name: string, roles: [role: string, area: string | null][]): Promise<Person> {
  const jwt = await new SignJWT({ role: 'service_role' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(AUTH)
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(SECRET));
  const email = `${test.info().project.name}-${name.toLowerCase().replace(/\W/g, '')}-${Date.now()}-${randomBytes(3).toString('hex')}@example.invalid`;
  const r = await fetch(`${AUTH}/admin/users`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt}` },
    body: JSON.stringify({ email, password: PASSWORD, email_confirm: true }),
  });
  expect(r.status).toBe(200);
  const id = (await r.json()).id;
  await sql('INSERT INTO profiles (id, email, display_name) VALUES ($1,$2,$3)', [id, email, name]);
  const other =
    (await sql('SELECT id FROM profiles WHERE id <> $1 LIMIT 1', [id]))[0]?.id ??
    (
      await sql(
        "INSERT INTO profiles (id, email, display_name) VALUES (gen_random_uuid(),'test-checker@example.invalid','TEST checker') RETURNING id",
      )
    )[0].id; // roles must be checked by somebody else
  for (const [role, area] of roles)
    await sql(
      `INSERT INTO user_role_assignments (user_id, role_key, area_id, status, created_by, verified_by, verified_at, verification_note) VALUES ($1,$2,$3,'active',$4,$4,now(),'browser test in a throw-away database')`,
      [id, role, area, other],
    );
  return { id, email, name };
}
/** A cable between the browser and the server that can be pulled out. Unlike the browsers' own offline switch, it is a real loss of connection and works the same in all three. */
export async function cable(target: string): Promise<{ url: string; pull: () => Promise<void> }> {
  const to = new URL(target),
    open = new Set<net.Socket>();
  const s = net.createServer(a => {
    const b = net.connect(Number(to.port), to.hostname);
    for (const [x, y] of [
      [a, b],
      [b, a],
    ]) {
      open.add(x);
      x.on('error', () => y.destroy()).on('close', () => {
        open.delete(x);
        y.destroy();
      });
      x.pipe(y);
    }
  });
  await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(s.address() as net.AddressInfo).port}`,
    pull: async () => {
      const done = new Promise<void>(r => s.close(() => r()));
      for (const x of open) x.destroy();
      await done;
    },
  };
}
/** Blocks and records anything that would leave this machine. */
export async function hermetic(page: Page): Promise<string[]> {
  const out: string[] = [];
  await page.route(
    u => /^https?:/.test(u.href) && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u.href),
    r => {
      out.push(r.request().url());
      return r.abort();
    },
  );
  return out;
}
/** Opens a page through the two menus: the workspace on the left, then its page. */
export async function openPage(page: Page, workspace: string, name: string) {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: workspace }).click();
  const b = page
    .getByRole('navigation', { name: 'Pages of this workspace' })
    .getByRole('button', { name, exact: true });
  await b.click();
  await expect(b).toHaveAttribute('aria-current', 'page');
}
/** The place a person chose earlier on this device. */
export const chosen = (page: Page, lat = 13.0827, lng = 80.2707, name = 'Chennai') =>
  page.addInitScript(x => localStorage.setItem('resqnet-place', x), JSON.stringify({ lat, lng, name }));
export async function signIn(page: Page, p: Person) {
  await page.goto('/app/you/account');
  await page.getByLabel('Email').fill(p.email);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}
