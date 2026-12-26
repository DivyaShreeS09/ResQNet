import { expect, type Page } from '@playwright/test';
import { SignJWT } from 'jose';
import pg from 'pg';
import path from 'node:path';
import { cable, dbUrl, test, openPage } from './helpers';

// Real records in the local validation database (historical, unapproved). Needs BASEMAP_DIR and SCIENCE_DIR; skips without them.
const AUTH = 'http://127.0.0.1:9999',
  SECRET = 'local-dev-jwt-secret-change-me-0123456789',
  password = 'correct-horse-battery-1';
const shot = (n: string) => path.resolve('test-results/shots', `intelligence-${n}.png`);
const sql = async (q: string, p: unknown[] = []) => {
  const c = new pg.Client({ connectionString: dbUrl() });
  await c.connect();
  try {
    return (await c.query(q, p)).rows;
  } finally {
    await c.end();
  }
};
const external: string[] = [];
let email = '';
let uid = '';
let area = '';
test.skip(!process.env.BASEMAP_DIR || !process.env.SCIENCE_DIR, 'BASEMAP_DIR and SCIENCE_DIR are not set');

async function block(page: Page) {
  await page.route(
    u => /^https?:/.test(u.href) && !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u.href),
    r => {
      external.push(r.request().url());
      return r.abort();
    },
  );
}
async function open(page: Page) {
  await block(page);
  await page.goto('/app');
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('form').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}
/** The names used here, and where the restructured menus hold each page. */
const WS: Record<string, [workspace: string, page: string]> = {
  'Hazard register': ['Hazard intelligence', 'What can be forecast'],
  'Past events': ['Hazard intelligence', 'Event studies'],
  'Hazard records': ['Hazard intelligence', 'Hazard records'],
  'Heat and rain': ['Hazard intelligence', 'Heat and rain by year'],
  'Water from space': ['Maps and Earth observation', 'Water from space'],
  'Model study': ['Research and AI', 'Model study'],
  'Ask the evidence': ['Research and AI', 'Ask past records'],
  'Reports queue': ['Response', 'Reports to check'],
};
const tab = (page: Page, name: string) => openPage(page, ...WS[name]);
const painted = (page: Page) =>
  page.evaluate(() => {
    let n = 0;
    for (const c of document.querySelectorAll<HTMLCanvasElement>('.leaflet-container canvas')) {
      const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
      for (let i = 3; i < d.length; i += 4) if (d[i]) n++;
    }
    return n;
  });

const real = () =>
  test.skip(!!process.env.E2E_INVENTED, 'checks real recorded values; only invented data is installed here');
test.beforeAll(async ({}, info) => {
  const jwt = await new SignJWT({ role: 'service_role' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(AUTH)
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(SECRET));
  email = `intel-${info.project.name}-${Date.now()}@example.invalid`;
  const r = await fetch(`${AUTH}/admin/users`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${jwt}` },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  uid = (await r.json()).id;
  await sql('INSERT INTO profiles (id,email) VALUES ($1,$2) ON CONFLICT DO NOTHING', [uid, email]);
  // A temporary local test grant in the validation database, revoked below. The verifier must be a different person, so the row names an existing one.
  const other =
    (await sql('SELECT id FROM profiles WHERE id<>$1 LIMIT 1', [uid]))[0]?.id ??
    (
      await sql(
        "INSERT INTO profiles (id, email) VALUES (gen_random_uuid(),'test-checker@example.invalid') RETURNING id",
      )
    )[0].id;
  // No verified boundary is loaded, so authority roles need a temporary area. It is deleted below.
  area = (
    await sql(`INSERT INTO admin_areas (level, name) VALUES ('state', $1) RETURNING id`, [
      `TEMPORARY BROWSER TEST AREA ${email}`,
    ])
  )[0].id;
  await sql(
    `INSERT INTO user_role_assignments (user_id, role_key, area_id, status, created_by, verified_by, verified_at, verification_note) VALUES ($1,'state_authority',$3,'active',$2,$2,now(),'browser test grant, removed after the run')`,
    [uid, other, area],
  );
  await sql(
    `INSERT INTO user_role_assignments (user_id, role_key, area_id, status, created_by, verified_by, verified_at, verification_note) VALUES ($1,'system_admin',NULL,'active',$2,$2,now(),'browser test grant, revoked after the run')`,
    [uid, other],
  );
});
test.afterAll(async () => {
  if (area) {
    await sql('UPDATE reports SET area_id=NULL WHERE area_id=$1', [area]);
    await sql('DELETE FROM user_role_assignments WHERE area_id=$1', [area]);
    await sql('DELETE FROM admin_areas WHERE id=$1', [area]);
  }
  if (uid)
    for (const t of ['report_attachments', 'report_updates'])
      await sql(`DELETE FROM ${t} WHERE report_id IN (SELECT id FROM reports WHERE description LIKE $1)`, [
        `% test%${uid}%`,
      ]);
  if (uid) {
    await sql('UPDATE reports SET duplicate_of=NULL WHERE description LIKE $1', [`% test%${uid}%`]);
    await sql('DELETE FROM reports WHERE description LIKE $1', [`% test%${uid}%`]);
  }
  if (uid)
    await sql(
      `UPDATE user_role_assignments SET status='revoked', revoked_at=now() WHERE user_id=$1 AND status<>'revoked'`,
      [uid],
    );
});

test('overview and events show sources, limits and no prediction claim', async ({ page }, info) => {
  real();
  await open(page);
  await tab(page, 'Hazard register');
  await expect(page.getByTestId('hazard-matrix').locator('tbody tr')).toHaveCount(16);
  await expect(page.getByRole('main')).toContainText('Nothing here replaces an official warning');
  await expect(page.getByTestId('hazard-grid')).toContainText('Too weak to rely on');
  if (info.project.name === 'intel_chromium') await page.screenshot({ path: shot('01-overview') });
  await tab(page, 'Past events');
  const card = page.getByTestId('event-card');
  await expect(card).toHaveCount(1);
  await page.getByRole('combobox', { name: /^Event/ }).selectOption({ label: 'Chennai floods, 2015' });
  await expect(card).toContainText('claimed 289 lives');
  await expect(card).toContainText('Comptroller and Auditor General');
  await page.getByLabel('Compare with').selectOption({ label: 'Cyclone Michaung and Chennai floods, 2023' });
  await expect(card).toHaveCount(2);
  await expect(page.getByTestId('local-map-status')).toContainText('stored on this server');
  await expect.poll(() => painted(page)).toBeGreaterThan(500);
  if (info.project.name === 'intel_chromium')
    await page.screenshot({ path: shot('02-events'), fullPage: true });
});
test('record map draws real earthquakes, cyclones, tsunami heights and heat detections', async ({
  page,
}, info) => {
  real();
  await open(page);
  await tab(page, 'Hazard records');
  const count = page.getByTestId('record-count');
  await expect(count).toContainText('118 of 118');
  await page.getByLabel('Show').selectOption('tsunami_observation');
  await expect(count).toContainText('229 of 229');
  await page.getByLabel('Show').selectOption('fire_detection');
  await expect(count).toContainText('5,000 of');
  await expect(count).toContainText('not confirmed fires');
  if (info.project.name === 'intel_chromium')
    await page.screenshot({ path: shot('03-heat-detections'), fullPage: true });
  await page.getByLabel('Show').selectOption('cyclone_position');
  await expect(page.getByLabel('Storm').locator('option')).toHaveCount(235);
});
test('satellite, climate and model views show real results with their limits', async ({ page }, info) => {
  real();
  await open(page);
  await tab(page, 'Water from space');
  const p = page.getByTestId('intel-panel');
  await expect(p).toContainText('Water between buildings is mostly missed');
  await expect(page.locator('.leaflet-image-layer')).toHaveCount(2, { timeout: 20_000 });
  expect(
    await page
      .locator('.leaflet-image-layer')
      .first()
      .evaluate(async (i: HTMLImageElement) => {
        await i.decode();
        return i.naturalWidth;
      }),
  ).toBeGreaterThan(500);
  await expect(p).toContainText('Copernicus Sentinel data 2015');
  if (info.project.name === 'intel_chromium')
    await page.screenshot({ path: shot('04-radar-2015'), fullPage: true });
  await page.getByLabel('Study').selectOption('reservoir');
  await expect(p).toContainText('Area is not stored volume');
  await page.getByRole('combobox', { name: /^Date/ }).selectOption({ label: '2019-06-15' });
  await expect(page.locator('.leaflet-image-layer')).toHaveCount(2, { timeout: 20_000 });
  if (info.project.name === 'intel_chromium')
    await page.screenshot({ path: shot('05-reservoirs-2019'), fullPage: true });
  await tab(page, 'Heat and rain');
  await expect(p).toContainText('not measurements');
  if (info.project.name === 'intel_chromium')
    await page.screenshot({ path: shot('06-heat-and-rain'), fullPage: true });
  await tab(page, 'Model study');
  await expect(p).toContainText('does not use it');
  await expect(p).toContainText('No flood prediction model was trained');
});
test('views work from the keyboard and do not scroll sideways on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  for (const [name] of [
    ['Past events'],
    ['Hazard records'],
    ['Water from space'],
    ['Heat and rain'],
    ['Model study'],
    ['Ask the evidence'],
  ]) {
    const [w, p] = WS[name];
    for (const [menu, n] of [
      ['Sections', w],
      ['Pages of this workspace', p],
    ]) {
      const b = page.getByRole('navigation', { name: menu }).getByRole('button', { name: n });
      await b.focus();
      await page.keyboard.press('Enter');
    }
    await expect(page.locator('main h1')).toHaveText(p);
    await page.waitForTimeout(300);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
      name,
    ).toBeLessThanOrEqual(1);
  }
});
test('real local model answers with facts shown beside each sentence', async ({ page }, info) => {
  test.skip(info.project.name !== 'intel_chromium', 'one browser is enough for the model');
  test.skip(!!process.env.E2E_INVENTED, 'no local AI model on this machine');
  test.setTimeout(180_000);
  await open(page);
  await tab(page, 'Ask the evidence');
  await page.getByRole('button', { name: 'What happened in the Chennai floods of 2015?' }).click();
  await expect(page.getByTestId('ai-answer')).toContainText('289', { timeout: 150_000 });
  await expect(page.getByTestId('ai-answer')).toContainText('Source:');
  await page.screenshot({ path: shot('07-assistant'), fullPage: true });
});
test('an authority opens a case, sees the similar report, writes a note and links the duplicate', async ({
  page,
  request,
}) => {
  const mk = async (n: number) => {
    const x = await (
      await request.post('/api/reports', {
        data: {
          hazardType: 'flood',
          severity: 'high',
          description: `Triage test ${n} ${uid}`,
          location: { lat: 13.05 + n / 1000, lng: 80.2 },
        },
      })
    ).json();
    await sql('UPDATE reports SET area_id=$2 WHERE id=$1', [x.id, area]);
    return x.id;
  };
  await mk(1);
  await mk(2);
  await open(page);
  await tab(page, 'Reports queue');
  const item = page
    .getByRole('listitem')
    .filter({ hasText: `Triage test 1 ${uid}` })
    .first();
  await item.getByRole('button', { name: 'Open case' }).click();
  await expect(item).toContainText(/11[01] m away/);
  await item.getByLabel(/Note for this case/).fill('Checked by phone');
  await item.getByRole('button', { name: 'under review' }).click();
  await expect(item).toContainText('under review — Checked by phone');
  await item
    .getByRole('listitem')
    .filter({ hasText: `Triage test 2 ${uid}` })
    .getByRole('button', { name: 'Link this report to that one' })
    .click();
  await expect(item).toHaveCount(0);
  expect(
    (
      await sql('SELECT count(*)::int n FROM reports WHERE duplicate_of IS NOT NULL AND area_id=$1', [area])
    )[0].n,
  ).toBe(1);
});
test('public map is drawn from local layers with attribution, and a report written offline is sent once when the connection returns', async ({
  page,
  context,
}, info) => {
  await block(page);
  await page.goto('/app/map');
  await expect(page.getByTestId('map-local')).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('.leaflet-control-attribution')).toContainText(
    'OpenStreetMap contributors (ODbL)',
  );
  await expect.poll(() => painted(page)).toBeGreaterThan(5000);
  if (info.project.name === 'intel_chromium') await page.screenshot({ path: shot('08-public-map') });
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Response' }).click();
  const text = `Browser test ${uid} ${Date.now()}`;
  await context.setOffline(true);
  await page.getByLabel('What is happening?').fill(text);
  await page.getByLabel('Or describe the place').fill('Test place');
  await page.locator('input[type=file]').setInputFiles({
    name: 'a.png',
    mimeType: 'image/png',
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64',
    ),
  });
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.getByText('Your report was NOT submitted. It is saved on this device')).toBeVisible();
  const list = page.getByTestId('device-reports');
  await expect(list).toContainText('NOT sent yet');
  expect(await sql('SELECT 1 FROM reports WHERE description=$1', [text])).toHaveLength(0);
  if (info.project.name === 'intel_chromium')
    await page.screenshot({ path: shot('09-offline-report'), fullPage: true });
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(list).toContainText('Received by ResQNet', { timeout: 15_000 });
  await list.getByRole('button', { name: 'Check status' }).click();
  await expect(list).toContainText('No person has reviewed it yet');
  await expect(list).toContainText('1 photo(s) stored');
  expect(await sql('SELECT 1 FROM reports WHERE description=$1', [text])).toHaveLength(1);
});
test('the app opens again with no connection, and nothing outside this machine was contacted', async ({
  page,
}, info) => {
  const line = await cable(info.project.use.baseURL!);
  await block(page);
  await page.goto(`${line.url}/app/map`);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(page.getByTestId('map-local')).toBeVisible({ timeout: 20_000 });
  await line.pull();
  await page.reload();
  await expect(page.getByText('Could not reach the server')).toBeVisible();
  await expect(page.locator('.leaflet-container').first()).toBeVisible();
  await expect(page.getByTestId('map-local')).toBeVisible({ timeout: 20_000 });
  await page.goto(`${line.url}/app/report`);
  await expect(page.getByRole('button', { name: 'Send report' })).toBeVisible();
  expect(external).toEqual([]);
});

// Firefox ended once while the heavy pages were open, on a computer with about 340 MB of memory free. The cause was never proven.
test('the heavy pages open again and again without a crash, and a page that ends abnormally leaves a note', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await block(page);
  let crashed = false;
  page.on('crash', () => {
    crashed = true;
  });
  for (let n = 0; n < 4; n++)
    for (const [path, ready] of [
      ['map', page.getByTestId('map-local')],
      ['twin', page.locator('[data-testid=twin][data-ready=true]')],
      ['shelters', page.locator('main h1')],
      ['history/timeline', page.locator('main h1')],
    ] as const) {
      await page.goto(`/app/${path}`);
      await expect(ready).toBeVisible({ timeout: 30_000 });
    }
  expect(crashed).toBe(false);
  expect(await page.evaluate(() => sessionStorage.getItem('resqnet-faults'))).toBeNull();
  await page.addInitScript(() => sessionStorage.setItem('resqnet-open', '/app/twin'));
  await page.goto('/app/settings');
  await expect(page.getByText('Faults noted in this tab: 1.', { exact: false })).toBeVisible(); // the mark a crash would leave
  const note = await page.evaluate(() => sessionStorage.getItem('resqnet-faults')!);
  expect(note).toContain('page ended without closing');
  expect(note).toContain('/app/twin');
});
