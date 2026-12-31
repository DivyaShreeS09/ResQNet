import { expect } from '@playwright/test';
import { SignJWT } from 'jose';
import pg from 'pg';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { dbUrl, test, openPage } from './helpers';

const AUTH = 'http://127.0.0.1:9999';
const SECRET = 'local-dev-jwt-secret-change-me-0123456789';

test.beforeEach(async ({ page }) => {
  await page.route(/openstreetmap\.org/, r => r.abort());
}); // hermetic: no map-tile request leaves the machine

test.describe('public experience', () => {
  test('landing is honest: non-official notice, 112, no fake feed or accuracy claims', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByText('In an emergency call 112.').first()).toBeVisible();
    await expect(page.getByText(/not affiliated with any government body/i).first()).toBeVisible();
    const text = (await page.locator('body').innerText()).toLowerCase();
    for (const bad of [
      'simulated demo feed',
      'real-time',
      'live feed',
      '% accuracy',
      'lives protected',
      'fallback data',
    ])
      expect(text, bad).not.toContain(bad);
  });

  test('map tab shows explicit unavailable states, never fabricated layers', async ({ page }) => {
    await page.goto('/app/map');
    await page.getByText('Alerts, boundaries, reports and facilities on record').click();
    await expect(page.getByRole('heading', { name: /Verified facilities/i })).toBeVisible();
    await expect(page.getByText(/No verified facilities are loaded/i)).toBeVisible();
    await expect(page.getByText(/No reports have been verified/i)).toBeVisible();
    await expect(
      page.getByText(/No official live warning, river-gauge or hazard source is connected/i),
    ).toBeVisible();
  });

  test('anonymous visitor sees no operational, simulation or admin tabs', async ({ page }) => {
    await page.goto('/app');
    const nav = page.getByRole('navigation', { name: 'Sections' });
    await expect(nav.getByRole('button', { name: 'Maps and Earth observation' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Administration' })).toHaveCount(0);
    for (const w of ['Response', 'Research and AI']) {
      await nav.getByRole('button', { name: w }).click();
      const pages = page.getByRole('navigation', { name: 'Pages of this workspace' });
      await expect(page.locator('main h1')).toBeVisible();
      for (const t of [
        'Chain effects',
        'Incidents',
        'Teams and supplies',
        'Authority HQ',
        'Rain and flood scenario',
      ])
        await expect(pages.getByRole('button', { name: t, exact: true })).toHaveCount(0);
    }
    await expect(page.getByText(/role/i).filter({ hasText: /switch/i })).toHaveCount(0);
  });

  test('a citizen can report without an account and is told what the receipt means', async ({ page }) => {
    await page.goto('/app/report');
    await page.getByLabel('What is happening?').fill('E2E test: water entering ground floor');
    await page.getByLabel('Or describe the place').fill('E2E test street');
    await page.getByRole('button', { name: 'Send report' }).click();
    const status = page.getByRole('status').filter({ hasText: 'RECEIVED' });
    await expect(status).toBeVisible();
    await expect(status).toContainText(/does not mean responders have been dispatched/i);
    await expect(status).toContainText('112');
  });

  test('report form reports network failure honestly', async ({ page, context }) => {
    await page.goto('/app/report');
    await page.getByLabel('What is happening?').fill('E2E offline test');
    await page.getByLabel('Or describe the place').fill('somewhere');
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Send report' }).click();
    await expect(page.getByRole('status').filter({ hasText: /NOT submitted/ })).toBeVisible();
    await context.setOffline(false);
  });

  test('responsive: no horizontal overflow on landing or app', async ({ page }) => {
    for (const p of [
      '/',
      '/app',
      '/app/map',
      '/app/report',
      '/app/twin',
      '/app/data',
      '/app/account',
      '/app/shelters',
      '/app/hospitals',
      '/app/settings',
      '/app/analytics',
    ]) {
      await page.goto(p);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      );
      expect(overflow, p).toBeLessThanOrEqual(1);
    }
  });

  test('keyboard: primary action reachable and operable without a mouse', async ({
    page,
    browserName,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'keyboard navigation checked on desktop');
    await page.goto('/');
    const main = page.getByRole('button', { name: 'Report an incident' }).first();
    for (let i = 0; i < 14 && !(await main.evaluate(e => e === document.activeElement)); i++)
      await page.keyboard.press('Tab'); // logo, five page links, language, colours, entry, two hero links, then the portal
    await expect(main).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/app\/respond\/report$/);
    await expect(page.getByRole('main')).toBeFocused(); // the place in the page is not lost
    await page.goto('/app');
    await expect(page.getByRole('navigation', { name: 'Sections' })).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to the content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
  });

  test('Tamil covers every public page, survives a reload, and form messages are in Tamil too', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'தமிழ்' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ta');
    for (const p of [
      '/',
      '/app',
      '/app/map',
      '/app/report',
      '/app/twin',
      '/app/data/coverage',
      '/app/account',
      '/app/shelters',
      '/app/hospitals',
      '/app/settings',
      '/app/analytics',
      '/app/authority',
    ]) {
      await page.goto(p);
      await expect(page.getByRole('button', { name: 'English' }).first()).toBeVisible();
      await page.waitForTimeout(400);
      expect(
        await page.evaluate(() => [
          ...((window as unknown as { untranslated?: Set<string> }).untranslated ?? []),
        ]),
        p,
      ).toEqual([]);
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        p,
      ).toBeLessThanOrEqual(1);
    }
    await page.goto('/app/report');
    await page.locator('main form').first().locator('button').last().click();
    const box = page.locator('main textarea');
    await expect(box).toHaveAttribute('aria-invalid', 'true');
    expect(await box.evaluate((e: HTMLTextAreaElement) => e.validationMessage)).toMatch(/[\u0B80-\u0BFF]/);
  });

  // Once, on the phone profile in Tamil, this page stayed on "Loading…" after all its files had arrived. The cause was never proven.
  test('the relief centre page opens every time, and a page file that never arrives is reported instead of loading for ever', async ({
    page,
    browser,
  }, info) => {
    test.setTimeout(90_000);
    await page.goto('/');
    await page.getByRole('button', { name: 'தமிழ்' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ta');
    const took: number[] = [];
    for (let i = 0; i < 15; i++) {
      const at = Date.now();
      await page.goto('/app/shelters');
      await expect(page.locator('main h1')).toHaveText('நிவாரண மையங்கள்', { timeout: 5000 });
      took.push(Date.now() - at);
    }
    expect(
      await page.evaluate(() => sessionStorage.getItem('resqnet-faults')),
      `opened in ${took.join(', ')} ms`,
    ).toBeNull();
    const c = await browser.newContext({ serviceWorkers: 'block', baseURL: info.project.use.baseURL }),
      p = await c.newPage();
    await p.route(/assets\/ReadyPanel/, () => {});
    await p.goto('/app/report/ready');
    await expect(p.getByText('This is taking longer than it should.', { exact: false })).toContainText(
      '112',
      { timeout: 15_000 },
    );
    await expect(p.getByRole('main').getByRole('button', { name: 'Try again' })).toBeVisible();
    await expect
      .poll(() => p.evaluate(() => sessionStorage.getItem('resqnet-faults')))
      .toMatch(/still loading.*browser draws: yes/);
    await c.close();
  });

  test('a page file that never arrives is fetched again by one reload, and never by a second', async ({
    browser,
  }, info) => {
    test.setTimeout(150_000);
    const c = await browser.newContext({ serviceWorkers: 'block', baseURL: info.project.use.baseURL }),
      p = await c.newPage();
    let asked = 0;
    await p.route(/assets\/ReadyPanel/, r => void (++asked === 2 && r.continue()));
    await p.goto('/app/report/ready');
    await expect(p.locator('main h1')).toBeVisible();
    await expect.poll(() => asked, { timeout: 50_000 }).toBe(2);
    await expect(p.getByRole('main').getByText('Loading…')).toHaveCount(0);
    await p.reload(); // held up again: the button stays, the page does not reload itself for ever
    await expect(p.getByRole('main').getByRole('button', { name: 'Try again' })).toBeVisible({
      timeout: 15_000,
    });
    await p.waitForTimeout(35_000);
    expect(asked).toBe(3);
    await c.close();
  });

  test('the sharp satellite photo is fetched only after zooming in', async ({ page }) => {
    test.setTimeout(90_000);
    const got: string[] = [];
    page.on('request', r => void (/satellite-chennai/.test(r.url()) && got.push(r.url().split('/').pop()!)));
    await page.goto('/app/map');
    await expect.poll(() => got.length, { timeout: 30_000 }).toBeGreaterThan(0);
    await page.waitForTimeout(1500);
    expect(got.join()).not.toContain('detail');
    const zoom = page.getByRole('button', { name: 'Zoom in' }).first();
    await expect(async () => {
      if (!got.join().includes('detail')) await zoom.click({ timeout: 1000 });
      expect(got.join()).toContain('detail');
    }).toPass({ timeout: 30_000, intervals: [700] });
  });

  test('the chosen colour mode is kept, and public pages have no accessibility violations in either mode', async ({
    page,
  }) => {
    test.setTimeout(120_000); // twenty pages, each with a full check
    const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
    for (const mode of ['dark', 'light']) {
      await page.goto('/app/settings');
      await page.getByRole('main').getByLabel('Colours').selectOption(mode); // on a phone the choice is only here
      await page.reload();
      await expect(page.locator('html')).toHaveAttribute('data-mode', mode);
      for (const p of [
        '/',
        '/app',
        '/app/map',
        '/app/report',
        '/app/account',
        '/app/data/coverage',
        '/app/shelters',
        '/app/hospitals',
        '/app/settings',
        '/app/analytics',
      ]) {
        await page.goto(p);
        await expect(page.getByRole('main')).toBeVisible();
        await page.waitForTimeout(500);
        await page.evaluate(`${axe};0`);
        expect(
          await page.evaluate(async () =>
            (
              await (
                window as unknown as {
                  axe: {
                    run: (
                      d: Document,
                    ) => Promise<{ violations: { id: string; nodes: { target: string[] }[] }[] }>;
                  };
                }
              ).axe.run(document)
            ).violations.map(v => `${v.id}: ${v.nodes[0].target}`),
          ),
          `${mode} ${p}`,
        ).toEqual([]);
      }
    }
  });

  test('protected API is closed to the browser without a token', async ({ request }) => {
    for (const p of ['/api/reports', '/api/admin/users', '/api/notifications'])
      expect((await request.get(p)).status(), p).toBe(401);
    expect((await request.post('/api/auth/switch-role', { data: { role: 'authority' } })).status()).toBe(404);
  });
});

test.describe('sign-in against real local GoTrue', () => {
  test('citizen signs in, gains no privileged tabs, and a wrong password is rejected', async ({
    page,
  }, info) => {
    test.skip(info.project.name === 'mobile', 'covered on desktop');
    const admin = await new SignJWT({ role: 'service_role' })
      .setProtectedHeader({ alg: 'HS256' })
      .setIssuer(AUTH)
      .setExpirationTime('5m')
      .sign(new TextEncoder().encode(SECRET));
    const email = `e2e-${Date.now()}@example.invalid`;
    const password = 'correct-horse-battery-1';
    const mk = await fetch(`${AUTH}/admin/users`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
      body: JSON.stringify({ email, password, email_confirm: true }),
    });
    expect(mk.status).toBe(200);
    await page.goto('/app');
    await openPage(page, 'Sign in and settings', 'Sign in');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByText(email).first()).toBeVisible();
    const nav = page.getByRole('navigation', { name: 'Sections' });
    await expect(nav.getByRole('button', { name: 'Account' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Administration' })).toHaveCount(0);
    await nav.getByRole('button', { name: 'Response' }).click();
    for (const t of ['Incidents', 'Teams and supplies', 'Authority HQ'])
      await expect(page.getByRole('button', { name: t, exact: true })).toHaveCount(0);
    // wrong password is rejected
    await page.getByRole('button', { name: 'Sign out' }).click();
    await openPage(page, 'Sign in and settings', 'Sign in');
    await page.getByLabel('Email').fill(email);
    await page.getByLabel('Password').fill('wrong-password-123');
    await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('status')).toContainText(/invalid/i);
  });
});

test.describe('data surfaces', () => {
  test('map states that no alerts or boundaries are loaded and does not imply safety', async ({ page }) => {
    await page.goto('/app/map');
    await expect(page.getByText(/An empty map does not mean there is no hazard/).first()).toBeVisible(); // said without opening anything
    await page.getByText('Alerts, boundaries, reports and facilities on record').click();
    await expect(page.getByRole('heading', { name: /Official alerts relayed/i })).toBeVisible();
    await expect(
      page.getByText(/No official alert feed is connected, so ResQNet cannot know/i).first(),
    ).toBeVisible();
    await expect(page.getByText(/does NOT mean there is no hazard/i).first()).toBeVisible();
    await expect(page.getByText(/No verified official district boundaries are loaded/i)).toBeVisible();
    await expect(
      page.getByText(/availability unknown|No verified facilities are loaded/i).first(),
    ).toBeVisible();
  });

  test('data coverage page: 0 boundaries, sources listed with access and licence status, official vs third-party labelled, nothing "ready"', async ({
    page,
  }) => {
    await page.goto('/app');
    await openPage(page, 'Data and system health', 'Data sources');
    await expect(page.getByTestId('health-short')).toContainText(
      'No official warning, river gauge or dam report is connected',
    );
    await page.getByRole('button', { name: /^Not connected yet/ }).click();
    await expect(page.getByRole('main')).toContainText('Refuses automatic access');
    await page.getByRole('button', { name: /^Dataset library/ }).click();
    await expect(page.getByTestId('library')).toBeVisible();
    await openPage(page, 'Data and system health', 'Government data checks');
    await expect(page.getByTestId('boundary-coverage')).toContainText(/\b0\b.*of 38 expected/);
    const body = page.getByRole('main');
    const ev = page.getByTestId('dataset-evidence');
    await expect(ev).toBeVisible(); // discovered datasets are listed with each stage separate; none is shown as approved
    await expect(ev).toContainText(/Details of Relief Centres|relief centres/i);
    const text = (await body.innerText()).toLowerCase();
    for (const bad of ['all clear', 'disaster-ready', 'fully covered', '100%'])
      expect(text, bad).not.toContain(bad);
    for (const t of ['Data quality', 'Import data', 'Administration'])
      await expect(page.getByRole('button', { name: t, exact: true })).toHaveCount(0);
  });

  test('no horizontal overflow on the coverage page', async ({ page }) => {
    await page.goto('/app/data/coverage');
    await expect(page.getByTestId('boundary-coverage')).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
    ).toBeLessThanOrEqual(1);
  });

  test('public API never returns credential names, contacts or synthetic sources', async ({ request }) => {
    const body = await (await request.get('/api/sources')).text();
    expect(body).not.toMatch(/DATA_GOV_IN_API_KEY|credential_env|contact_channel/);
    expect((await request.get('/api/admin/data/coverage')).status()).toBe(401);
    expect((await request.get('/api/alerts/active')).status()).toBe(200);
  });
});

test.describe('official alert rendering (labelled rows in a throw-away database)', () => {
  let src = '';
  test.beforeAll(async () => {
    const c = new pg.Client({ connectionString: dbUrl() });
    await c.connect();
    try {
      src = (
        await c.query(
          `INSERT INTO data_sources (organisation, name, classification, licence, access_status, is_synthetic) VALUES ('E2E TEST fixture org','E2E TEST source','official_warning','permission_granted','dataset_accessible', false) RETURNING id`,
        )
      ).rows[0].id;
      const ins = (id: string, st: string, mt: string, exp: string, head: string) =>
        c.query(
          `INSERT INTO official_alerts (source_id, identifier, sender, sent_at, status, msg_type, event, severity, headline, description, instruction, language, effective_at, expires_at, area_desc, content_hash, licence)
        VALUES ($1,$2,'e2e.invalid',now() - interval '1 hour',$3,$4,'E2E TEST EVENT','Moderate',$5,'Original description text','Original instruction text','en-IN', now() - interval '1 hour', now() + ($6 || ' hours')::interval,'E2E area',$2,'permission_granted')`,
          [src, id, st, mt, head, exp],
        );
      await ins('E2E-ACTIVE', 'actual', 'alert', '5', 'E2E ACTIVE HEADLINE');
      await ins('E2E-EXPIRED', 'actual', 'alert', '-0.5', 'E2E EXPIRED HEADLINE');
      await ins('E2E-EXERCISE', 'exercise', 'alert', '5', 'E2E EXERCISE HEADLINE');
    } finally {
      await c.end();
    }
  });
  test.afterAll(async () => {
    const c = new pg.Client({ connectionString: dbUrl() });
    await c.connect();
    try {
      await c.query('DELETE FROM official_alerts WHERE source_id = $1', [src]);
      await c.query('DELETE FROM data_sources WHERE id = $1', [src]);
    } finally {
      await c.end();
    }
  });
  test('active alert is relayed verbatim with a not-verified notice; expired and exercise alerts are not shown', async ({
    page,
  }) => {
    await page.goto('/app/map');
    const main = page.getByRole('main');
    await expect(main.getByText('E2E ACTIVE HEADLINE')).toBeVisible();
    await expect(main.getByText('Original instruction text')).toBeVisible();
    await expect(main.getByText(/has not independently verified it and is not the issuer/i)).toBeVisible();
    await expect(main.getByText(/issued by e2e\.invalid/)).toBeVisible();
    await expect(main.getByText('E2E EXPIRED HEADLINE')).toHaveCount(0);
    await expect(main.getByText('E2E EXERCISE HEADLINE')).toHaveCount(0);
  });
});

test('the outlook asks the weather service from the browser when the server is refused, says so, and shows no risk without data', async ({
  page,
}) => {
  await page.route('**/api/config/public', async x => {
    const a = await x.fetch(),
      j = await a.json();
    j.features.openData = true;
    await x.fulfill({ response: a, json: j });
  });
  await page.route('**/api/open/**', x =>
    x.request().url().includes('forecast-record')
      ? x.fulfill({ json: { success: true, data: [] } })
      : x.fulfill({ status: 503, json: { success: false, error: { code: 'http_429', message: 'Busy' } } }),
  );
  let up = false,
    asked = '';
  // Two days gone, today in India, then six to come.
  const days = Array.from({ length: 9 }, (_, i) =>
    new Date(Date.now() + 5.5 * 3_600_000 + (i - 2) * 86_400_000).toISOString().slice(0, 10),
  );
  await page.route('https://api.open-meteo.com/**', x => {
    asked = x.request().url();
    const flat = (v: number) => days.map(() => v);
    return up
      ? x.fulfill({
          headers: { 'access-control-allow-origin': '*' },
          json: {
            latitude: 13.1,
            longitude: 80.25,
            elevation: 6,
            current: {
              time: new Date(Date.now() + 5.5 * 3_600_000).toISOString().slice(0, 16),
              temperature_2m: 30,
              relative_humidity_2m: 70,
            },
            hourly: {
              time: [`${days[8]}T23:00`],
              temperature_2m: [30],
              relative_humidity_2m: [70],
              wind_speed_10m: [10],
            },
            daily: {
              time: days,
              weather_code: flat(0),
              precipitation_sum: [0, 0, 2, 120, 3, 0, 0, 0, 0],
              temperature_2m_max: flat(31),
              wind_gusts_10m_max: flat(30),
            },
          },
        })
      : x.abort();
  });
  await page.goto('/');
  const o = page.getByTestId('outlook');
  await expect(o).toContainText(
    'The risk cannot be assessed now. This does not mean that there is no danger.',
  );
  await expect(page.getByTestId('outlook-main')).toHaveCount(0);
  await expect(o.locator('[data-hazard=rain]')).toContainText('Not rated');
  up = true;
  await o.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByTestId('outlook-main')).toContainText('Heavy rain and street flooding');
  await expect(o.locator('[data-hazard=rain]')).toContainText('about 120 mm');
  await expect(o.locator('[data-hazard=rain]')).toContainText('Very high');
  expect(asked).toContain('latitude=13.1&longitude=80.25&');
  await o.getByText('How sure is this?').click();
  await expect(o).toContainText('Your browser asked Open-Meteo itself');
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test('a call for help brings up the 112 panel at once, even when the question cannot be sent, and passes the accessibility check', async ({
  page,
}) => {
  const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  await page.route('**/api/analysis/**', r => r.abort());
  for (const mode of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: mode });
    await page.goto('/app/research/agents');
    const box = page.getByTestId('analysis').locator('input[required]');
    await box.fill('en ponnu vellathula tholanjuta');
    await box.press('Enter');
    const help = page.getByTestId('emergency');
    await expect(help).toBeInViewport();
    await expect(help.locator('a[href="tel:112"]')).toBeVisible();
    await page.evaluate(`${axe};0`);
    expect(
      await page.evaluate(async () =>
        (
          await (
            window as unknown as { axe: { run: (s: string) => Promise<{ violations: { id: string }[] }> } }
          ).axe.run('[data-testid=emergency]')
        ).violations.map(v => v.id),
      ),
      mode,
    ).toEqual([]);
    await page.goto('/app/report');
    await page.getByLabel('What is happening?').fill('water inside the house and grandmother cannot get out');
    await expect(help).toHaveAttribute('data-kind', 'danger');
    // also here, since words about suicide are often not recognised as such
    await expect(help.locator('a[href="tel:14416"]')).toBeVisible();
    await page
      .getByLabel('What is happening?')
      .fill('i cannot do this any more, i have the tablets in my hand');
    await expect(help).toHaveAttribute('data-kind', 'crisis');
    await expect(help.locator('a').first()).toHaveAttribute('href', 'tel:14416');
    await page.evaluate(`${axe};0`);
    expect(
      await page.evaluate(async () =>
        (await (window as any).axe.run('[data-testid=emergency]')).violations.map((v: any) => v.id),
      ),
      mode,
    ).toEqual([]);
    await page.goto('/app');
    const search = page.getByRole('search').getByRole('searchbox').first();
    if (await search.isVisible()) {
      await search.fill('fire station');
      await expect(page.getByTestId('emergency')).toHaveCount(0);
      await search.fill('help me we are trapped');
      await expect(page.getByTestId('emergency')).toBeVisible();
    }
  }
});
