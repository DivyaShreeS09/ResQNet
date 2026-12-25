import { expect, type Page } from '@playwright/test';
import { SignJWT } from 'jose';
import pg from 'pg';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { dbUrl, test } from './helpers';

const AUTH = 'http://127.0.0.1:9999';
const SECRET = 'local-dev-jwt-secret-change-me-0123456789';
const SHOTS = path.resolve('test-results/shots');
const password = 'correct-horse-battery-1';

async function makeUser(prefix: string) {
  const admin = await new SignJWT({ role: 'service_role' })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(AUTH)
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode(SECRET));
  const email = `${prefix}-${Date.now()}@example.invalid`;
  const r = await fetch(`${AUTH}/admin/users`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` },
    body: JSON.stringify({ email, password, email_confirm: true }),
  });
  expect(r.status).toBe(200);
  return email;
}
/** Aborts and records every request that is not to this machine, so a test can prove the workspace never needs the internet. */
const external: string[] = [];
async function signIn(page: Page, email: string) {
  await page.route(
    u =>
      !/^http:\/\/(127\.0\.0\.1|localhost)[:/]/.test(u.href) &&
      !u.href.startsWith('data:') &&
      !u.href.startsWith('blob:'),
    r => {
      external.push(r.request().url());
      return r.abort();
    },
  );
  await page.goto('/app');
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('main').getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

let hasData = false;
const granted: string[] = [];
test.beforeAll(async () => {
  const c = new pg.Client({ connectionString: dbUrl() });
  await c.connect();
  try {
    hasData =
      (await c.query(`SELECT count(*)::int n FROM hydro_snapshots WHERE status='complete'`)).rows[0].n >= 2;
  } finally {
    await c.end();
  }
});
test.afterAll(async () => {
  // revoke every grant this file made, so the validation DB is left as found
  if (!granted.length) return;
  const c = new pg.Client({ connectionString: dbUrl() });
  await c.connect();
  try {
    await c.query(
      `UPDATE user_role_assignments SET status='revoked', revoked_at=now() WHERE user_id = ANY($1::uuid[]) AND role_key='system_admin' AND status<>'revoked'`,
      [granted],
    );
  } finally {
    await c.end();
  }
});

test.describe('hydrology validation workspace (real acquired National Water Data Portal records)', () => {
  test('a citizen sees the public timeline but no gauge records, and the API refuses them', async ({
    page,
  }) => {
    const email = await makeUser('hydro-citizen');
    await signIn(page, email);
    await page.goto('/app/history/hydrology');
    await expect(page.getByRole('main')).toContainText('Timeline'); // the public part of the section
    await expect(page.getByRole('tab', { name: /River and rain gauges/ })).toHaveCount(0);
    await expect(page.getByTestId('hydrology-panel')).toHaveCount(0);
    const status = await page.evaluate(
      async () => (await fetch('/api/validation/hydrology/overview')).status,
    );
    expect(status).toBe(401); // the page's own fetch carries no token: unauthenticated
  });

  test('a verified technical administrator sees the real records, clearly marked unapproved', async ({
    page,
  }) => {
    test.skip(
      !hasData,
      'resqnet_validation holds no imported hydrology snapshots; import the NWDP files first (scripts/acquire/import-nwdp.ts)',
    );
    const email = await makeUser('hydro-admin');
    await signIn(page, email);
    execFileSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/bootstrap-admin.ts',
        '--email',
        email,
        '--note',
        'Local e2e throwaway grant, revoked after the run',
      ],
      { env: { ...process.env, DATABASE_ADMIN_URL: dbUrl() }, stdio: 'pipe' },
    );
    const c = new pg.Client({ connectionString: dbUrl() });
    await c.connect();
    try {
      granted.push(
        (await c.query('SELECT id FROM profiles WHERE lower(email)=lower($1)', [email])).rows[0].id,
      );
    } finally {
      await c.end();
    }
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Hydrology and history' })
      .click();
    await page.getByRole('tab', { name: 'River and rain gauges' }).click();
    const panel = page.getByTestId('hydrology-panel');
    await expect(panel).toBeVisible();

    // The status statement is explicit and never says verified/approved/published.
    await expect(panel.getByText(/independently reviewed: no/i)).toBeVisible();
    await expect(panel.getByText(/operationally approved: no/i)).toBeVisible();
    await expect(panel.getByText(/There is no live feed/i)).toBeVisible();

    // Real acquired files: hashes and row counts reconcile with the published downloads.
    const snaps = panel.getByTestId('hydro-snapshots');
    await expect(snaps).toContainText('eeaaebae4cec'); // rainfall 2026-2030
    await expect(snaps).toContainText('df5cba5db594'); // river 2026-2030
    await expect(snaps).toContainText('30,272');
    await expect(snaps).toContainText('26,483');
    await expect(snaps).toContainText('unconfirmed'); // timezone is not stated by the source
    await expect(panel.getByText(/Chennai: .*7,453|Chennai: rainfall.*river/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, 'hydrology-01-status-and-coverage.png') });

    // Chennai filter shows exactly the Chennai stations, including the real river gauge.
    await panel.getByLabel('Chennai only').check();
    await expect(panel.getByRole('button', { name: 'Nandambakkam CheckDam' })).toBeVisible();
    await expect(panel.getByText(/station\(s\)\. Positions are as published/)).toBeVisible();
    await expect(panel.locator('.leaflet-interactive')).toHaveCount(4); // one marker per Chennai station, drawn from the published coordinates

    // River series: chart, coverage numbers, gauge fields as published, and no danger level anywhere.
    await panel.getByRole('button', { name: 'Nandambakkam CheckDam' }).click();
    await expect(
      panel.getByRole('img', { name: /Daily minimum to maximum value for Nandambakkam CheckDam/ }),
    ).toBeVisible();
    await expect(panel.getByText(/Gauge fields as published/)).toBeVisible();
    await expect(panel.getByText(/datum\) is not confirmed/)).toBeVisible();
    await expect(
      panel.getByText(/No danger levels, flood thresholds or alert classes are published/),
    ).toBeVisible();
    await expect(panel).not.toContainText(/(danger|warning|flood|alert) level\s*[:=]?\s*\d/i); // no threshold is ever shown as a number
    await page.screenshot({ path: path.join(SHOTS, 'hydrology-02-chennai-river-series.png') });

    // Date range narrows the series; the readings count changes and nothing is invented for the missing days.
    const rangeCell = panel.getByTestId('range-readings');
    const readingsBefore = await rangeCell.innerText();
    await panel.getByLabel('From', { exact: true }).fill('2026-06-01');
    await panel.getByLabel('To', { exact: true }).fill('2026-06-30');
    await expect.poll(async () => rangeCell.innerText()).not.toBe(readingsBefore);
    expect(Number((await rangeCell.innerText()).replace(/,/g, ''))).toBeLessThanOrEqual(30 * 24 + 24); // at most hourly readings across 30 days
    await page.screenshot({ path: path.join(SHOTS, 'hydrology-03-date-range.png') });

    // Rainfall: a Chennai rainfall station renders its daily series, and a gap is described as "not available", never zero.
    await panel.getByLabel('Type').selectOption('rainfall_mm');
    await panel
      .getByRole('table', { name: 'Monitoring stations' })
      .getByRole('button', { name: 'Chennai Mylapore (DGPOffice)' })
      .click();
    await panel.getByRole('button', { name: 'Clear range' }).click();
    await expect(panel.getByRole('img', { name: /Daily sum of published rainfall readings/ })).toBeVisible();
    await expect(panel.getByText(/not available|cannot be told apart|missing/i).first()).toBeVisible();
    await page.screenshot({ path: path.join(SHOTS, 'hydrology-04-chennai-rainfall.png') });

    // The map is drawn from local layers: no tile image, and no request left this machine at any point.
    await expect(panel.getByTestId('basemap-status')).toContainText('Map drawn from the copy on this server');
    await expect(page.locator('.leaflet-tile')).toHaveCount(0);
    expect(external, `requests that tried to leave the machine: ${external.join(', ')}`).toEqual([]);

    // Public surfaces carry none of it.
    const pub = await page.evaluate(async () => {
      const r = await fetch('/api/coverage');
      return r.status === 200 ? JSON.stringify(await r.json()) : `status ${r.status}`;
    });
    expect(pub).not.toMatch(/hydro|rainfall_mm|Nandambakkam/i);
  });

  async function adminOnHydrology(page: Page, prefix: string) {
    const email = await makeUser(prefix);
    await signIn(page, email);
    execFileSync(
      process.execPath,
      [
        '--import',
        'tsx',
        'scripts/bootstrap-admin.ts',
        '--email',
        email,
        '--note',
        'Local e2e throwaway grant, revoked after the run',
      ],
      { env: { ...process.env, DATABASE_ADMIN_URL: dbUrl() }, stdio: 'pipe' },
    );
    const c = new pg.Client({ connectionString: dbUrl() });
    await c.connect();
    try {
      granted.push(
        (await c.query('SELECT id FROM profiles WHERE lower(email)=lower($1)', [email])).rows[0].id,
      );
    } finally {
      await c.end();
    }
    await page.reload();
    await page
      .getByRole('navigation', { name: 'Sections' })
      .getByRole('button', { name: 'Hydrology and history' })
      .click();
    await page.getByRole('tab', { name: 'River and rain gauges' }).click();
    const panel = page.getByTestId('hydrology-panel');
    await expect(panel).toBeVisible();
    external.length = 0; // the public /app map still loads online OpenStreetMap tiles (known limitation); only the workspace is held to the no-network rule
    return panel;
  }

  test('quality, flags, identity, comparison, health and events views show real analysis output and their limits', async ({
    page,
  }) => {
    test.skip(!hasData, 'resqnet_validation holds no imported hydrology snapshots');
    const c0 = new pg.Client({ connectionString: dbUrl() });
    await c0.connect();
    const ran = (
      await c0.query(`SELECT count(*)::int n FROM hydro_quality_runs WHERE finished_at IS NOT NULL`)
    ).rows[0].n;
    await c0.end();
    test.skip(ran === 0, 'no quality run exists; run scripts/analyze/hydro-quality.ts');
    const panel = await adminOnHydrology(page, 'hydro-admin2');

    await panel.getByRole('tab', { name: 'Data quality' }).click();
    const q = panel.getByTestId('quality-table');
    await expect(q).toBeVisible();
    await expect(panel.getByText(/not a judgement that a station is reliable/i)).toBeVisible();
    await panel.getByLabel('Chennai only').check();
    await q.getByRole('button', { name: 'Nandambakkam CheckDam' }).click();
    await expect(panel.getByTestId('gap-bar')).toBeVisible();
    await expect(panel.getByTestId('quality-detail')).toContainText(/provisional id/);
    await expect(panel.getByTestId('quality-detail')).toContainText(/government station id: none published/);
    await page.screenshot({ path: path.join(SHOTS, 'hydrology-05-quality-gaps.png') });

    await panel.getByRole('tab', { name: 'Flagged readings' }).click();
    await expect(panel.getByTestId('flags-table')).toContainText('unresolved');
    await expect(panel.getByText(/a prompt to look, not a physical limit/)).toBeVisible();

    await panel.getByRole('tab', { name: 'Station identity' }).click();
    await expect(panel.getByTestId('findings-table')).toBeVisible();
    await expect(panel.getByText(/Nothing has been merged/)).toBeVisible();

    await panel.getByRole('tab', { name: 'Dataset comparison' }).click();
    await expect(panel.getByTestId('compare-table')).toContainText('no readings'); // an absent year is stated, not zero
    await expect(panel.getByText(/not completeness percentages/)).toBeVisible();

    await panel.getByRole('tab', { name: 'Source health' }).click();
    await expect(panel.getByTestId('scheduler-note')).toContainText('disabled');
    await expect(panel.getByTestId('scheduler-note')).toContainText(/Sources enabled: 0 of/);

    await panel.getByRole('tab', { name: 'Changes and day map' }).click();
    await expect(panel.getByTestId('revisions')).toContainText('the newer file no longer contains it');
    await expect(panel.getByTestId('day-count')).toContainText('totals are not calculated');

    // Calendar: blank days are described as "no published reading", never as zero.
    await panel.getByRole('tab', { name: 'Stations and series' }).click();
    await panel.getByLabel('Chennai only').check();
    await panel.getByRole('button', { name: 'Nandambakkam CheckDam' }).click();
    await expect(panel.getByTestId('calendar')).toContainText('not zero and not "dry"');
    await page.screenshot({ path: path.join(SHOTS, 'hydrology-06-calendar.png') });
    expect(external).toEqual([]);
  });

  test('mobile viewport: workspace does not scroll sideways and tabs work from the keyboard', async ({
    page,
  }) => {
    test.skip(!hasData, 'resqnet_validation holds no imported hydrology snapshots');
    await page.setViewportSize({ width: 390, height: 844 });
    const panel = await adminOnHydrology(page, 'hydro-admin3');
    await expect(panel.getByTestId('basemap-status')).toContainText('Map drawn from the copy on this server');
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow, 'page must not scroll sideways').toBeLessThanOrEqual(1);
    await panel.getByRole('tab', { name: 'Stations and series' }).focus();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter'); // the next tab is reachable and activatable from the keyboard
    await expect(panel.getByRole('tab', { selected: true })).not.toHaveText('Stations and series');
    await page.screenshot({ path: path.join(SHOTS, 'hydrology-07-mobile.png') });
    expect(external).toEqual([]);
  });
});
