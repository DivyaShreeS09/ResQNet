import { expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { PbfWriter } from 'pbf';
import { chosen, hermetic, person, signIn, sql, test, type Person } from './helpers';

// The features of the original ResQNet, used the way a person would. Areas, people and stock are invented and live only in this project's throw-away database.
test.skip(!process.env.BASEMAP_DIR || !process.env.SCIENCE_DIR, 'BASEMAP_DIR and SCIENCE_DIR are not set');
const phone = () => test.info().project.name.endsWith('mobile'),
  shot = (p: Page, n: string) =>
    p.screenshot({
      path: path.resolve('test-results/shots', `restored-${phone() ? 'phone-' : ''}${n}.png`),
      fullPage: true,
    });
let north = '';
let chief: Person, officer: Person, top: Person;
test.beforeAll(async () => {
  const area = async (level: string, name: string, parent: string | null) =>
    (
      await sql(
        `INSERT INTO admin_areas (level, name, parent_id) VALUES ($1::text::admin_level,$2,$3) RETURNING id`,
        [level, name, parent],
      )
    )[0].id;
  const state = await area('state', 'TEST State', null);
  north = await area('district', 'TEST North', state);
  chief = await person('Test Chief', [['district_authority', north]]);
  officer = await person('Test Officer', [['emergency_responder', north]]);
  top = await person('Test State', [['state_authority', state]]);
  await sql(
    `INSERT INTO resources (area_id, label, kind, quantity, unit, supply_pct, supply_as_of, crew) VALUES ($1,'TEST rescue boats','boat',4,'boats',60,now(),8)`,
    [north],
  );
  await sql(
    `INSERT INTO incidents (area_id, title, hazard_type, priority, created_by) VALUES ($1,'TEST family on a roof','flood','critical',$2)`,
    [north, chief.id],
  );
  await sql(
    `INSERT INTO facilities (area_id, kind, name, location, capacity_total, capacity_available, capacity_as_of) VALUES ($1,'hospital','TEST field hospital',ST_SetSRID(ST_MakePoint(80.21,12.98),4326),40,10,now()), ($1,'shelter','TEST school hall',ST_SetSRID(ST_MakePoint(80.24,13.0),4326),100,0,now())`,
    [north],
  );
});
function watch(page: Page) {
  const bad: string[] = [];
  page.on('pageerror', e => {
    if (!/due to access control checks/.test(e.message)) bad.push(`script: ${e.message}`);
  });
  /* WebKit's words for a call cut off by leaving the page */ page.on('response', r => {
    if (r.url().includes('/api/') && r.status() >= 400) bad.push(`${r.status()} ${r.url()}`);
  });
  return bad;
}
const noOverflow = async (page: Page) =>
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  ).toBeLessThanOrEqual(1);

test('citizens find ways to a hospital on real roads, avoid a place, and are never told a way is safe', async ({
  page,
}) => {
  const ext = await hermetic(page),
    bad = watch(page);
  await chosen(page);
  await page.goto('/app/report');
  await page.getByRole('button', { name: 'Emergency 112' }).filter({ visible: true }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: /^112/ })).toHaveAttribute(
    'href',
    'tel:112',
  );
  await page.keyboard.press('Escape');
  const e = page.getByTestId('route-engine');
  await expect(e.getByLabel('2. Destination').locator('option')).not.toHaveCount(1);
  await e.getByLabel('2. Destination').selectOption({ index: 5 });
  await e.getByRole('button', { name: 'Find routes' }).click();
  const r = page.getByTestId('route-result');
  await expect(r).toContainText('Not checked for flooding, closures or safety');
  const ways = r.getByRole('radio');
  expect(await ways.count()).toBeGreaterThan(0);
  await r.getByText(/^Directions/).click();
  await expect(r.locator('ol li').first()).toContainText('Start on');
  await shot(page, 'citizen-route');
  expect((await r.innerText()).toLowerCase()).not.toMatch(/safe route|% safe|verified safe/);
  await expect(r.getByRole('link', { name: /Open in Google Maps/ })).toHaveAttribute(
    'href',
    /google\.com\/maps\/dir/,
  );
  await e.getByRole('button', { name: 'Avoid a place' }).click();
  await expect(e.getByText('Now select the place on the map.')).toBeVisible();
  const map = page.getByRole('application', { name: 'Map of the route' });
  await map.scrollIntoViewIfNeeded();
  await map.click({ position: { x: 60, y: 60 } });
  await expect(e.getByRole('button', { name: 'Clear 1 avoided' })).toBeVisible();
  await expect(r).toHaveCount(0);
  await noOverflow(page);
  expect(ext).toEqual([]);
  expect(bad).toEqual([]);
});

test('the map view routes to a chosen point, measures a distance and shows scenario water only as an exercise', async ({
  page,
}) => {
  const bad = watch(page);
  await chosen(page);
  await signIn(page, chief);
  await page.goto('/app/map?at=13.06,80.25');
  await expect(page.getByTestId('map-local')).toBeVisible({ timeout: 20_000 });
  await page.getByRole('button', { name: 'Route here' }).click();
  const card = page.getByTestId('route-engine');
  if (!(await card.isVisible())) await page.locator('#route-card > summary').click();
  await card.getByRole('button', { name: 'Find routes' }).click();
  await expect(page.getByTestId('route-result'))
    .toContainText('Ways found', { ignoreCase: true })
    .catch(async () => expect(page.getByRole('radiogroup', { name: 'Ways found' })).toBeVisible());
  await page.getByRole('group', { name: 'Scenario timeline' }).getByRole('button', { name: '+1h' }).click();
  await expect(page.getByText('It is not a forecast.', { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/modelled water on [\d.]+ km² after 60 minutes/)).toBeVisible();
  await shot(page, 'map');
  await page.getByRole('button', { name: 'Ruler' }).click();
  const map = page.getByRole('application', { name: /^Map of human-verified/ });
  const b = (await map.boundingBox())!;
  for (const [x, y] of [
    [0.5, 0.75],
    [0.56, 0.85],
  ])
    await map.click({ position: { x: b.width * x, y: b.height * y } });
  await expect(page.getByText(/Straight-line length: \d+\.\d+ km/)).toBeVisible();
  await noOverflow(page);
  expect(bad).toEqual([]);
});

test('cascading analysis: time steps, a switched-off place, compared responses, what-if and report', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const bad = watch(page);
  await signIn(page, chief);
  await page.goto('/app/cascading');
  const c = page.getByTestId('cascade');
  await expect(c.getByTestId('dep-graph')).toBeVisible({ timeout: 30_000 });
  await expect(c.getByText('Not a forecast and not a flood extent', { exact: false })).toBeVisible();
  await c.getByRole('group', { name: 'Time in the scenario' }).getByRole('button').last().click();
  await expect(c.getByTestId('impacts').getByRole('listitem').first()).toBeVisible();
  await c
    .getByTestId('dep-graph')
    .getByRole('button')
    .filter({ hasText: /substation|SS|kV/i })
    .first()
    .or(c.getByTestId('dep-graph').getByRole('button').first())
    .first()
    .click();
  await expect(c.getByTestId('inspector')).toContainText('It depends on');
  await shot(page, 'cascade');
  await c.getByRole('tab', { name: /strategy optimiser/ }).click();
  await expect(c.getByTestId('strategies')).toContainText('Saves the most');
  await c.getByRole('button', { name: 'Try it in the scenario' }).first().click();
  await c.getByRole('tab', { name: 'What-if scenario lab' }).click();
  const lab = c.getByTestId('whatif');
  await expect(lab.getByTestId('whatif-delta')).toContainText('Service lost');
  await lab.getByLabel(/Hospital backup power/).fill('24');
  await expect(lab.getByText('The controls have changed.', { exact: false })).toBeVisible();
  await lab.getByLabel('Notes for this scenario').fill('TEST generator B is under repair');
  await lab.getByRole('button', { name: 'Run what-if simulation' }).click();
  await expect(lab.getByText('The controls have changed.', { exact: false })).toHaveCount(0);
  await shot(page, 'whatif');
  await c.getByRole('tab', { name: 'Explainable AI report' }).click();
  await expect(c.getByTestId('xai-report')).toContainText('This gives no probability');
  await expect(c.getByTestId('xai-report')).toContainText('TEST generator B is under repair');
  await c.getByRole('tab', { name: /strategy optimiser/ }).click();
  await c.getByRole('button', { name: 'Approve in the drill' }).first().click();
  await expect(c.getByRole('button', { name: 'Recorded as an exercise' })).toBeVisible();
  expect(
    (
      await sql(
        `SELECT params->>'note' n FROM simulation.runs WHERE kind='exercise_decision' ORDER BY created_at DESC LIMIT 1`,
      )
    )[0].n,
  ).toBe('TEST generator B is under repair');
  await c.getByRole('tab', { name: 'Explainable AI report' }).click();
  const [d] = await Promise.all([
    page.waitForEvent('download'),
    c.getByRole('button', { name: 'Export report' }).click(),
  ]);
  expect(d.suggestedFilename()).toContain('resqnet');
  for (const h of [
    'Cyclone and storm surge',
    'Earthquake',
    'Wildfire and urban fire',
    'Landslide and debris flow',
    'Tsunami and coastal inundation',
  ]) {
    await c.getByLabel('Disaster').selectOption({ label: h });
    await expect(c.getByText('Running the scenario…')).toHaveCount(0);
    await expect(c.getByTestId('xai-report')).toContainText('places are followed for 24 hours');
  }
  await noOverflow(page);
  expect(bad).toEqual([]);
});

test('simulation studio runs, exports, and matching finds the real 2015 floods', async ({ page }) => {
  const bad = watch(page);
  await signIn(page, top);
  const before = (await sql('SELECT count(*)::int n FROM incidents'))[0].n;
  await page.goto('/app/simulation');
  const s = page.getByTestId('studio');
  await expect(s.getByTestId('research-only')).toContainText('For education and research only');
  await expect(s.getByTestId('studio-result')).toContainText('Squares with modelled water', {
    timeout: 30_000,
    ignoreCase: true,
  });
  await s.getByLabel(/^Rainfall rate/).fill('150');
  await s.getByLabel('Adyar bridges').selectOption('closed');
  await s.getByRole('button', { name: 'Run what-if simulation' }).click();
  await expect(s.getByTestId('studio-result')).toContainText('150 mm/h falls');
  await expect(s.getByTestId('studio-result')).toContainText('The number of people is not estimated');
  await expect(s.getByText(/Adyar bridges closed by you/)).toBeVisible();
  const [d] = await Promise.all([
    page.waitForEvent('download'),
    s.getByRole('button', { name: 'Export' }).click(),
  ]);
  expect(JSON.parse(fs.readFileSync((await d.path())!, 'utf8')).notice).toMatch(
    /not a forecast.*education and research only/,
  );
  await s.getByRole('button', { name: 'Save this scenario' }).click();
  await expect(s.getByText('Saved.')).toBeVisible();
  await shot(page, 'studio');
  await page.goto('/app/simulation/knowledge');
  const k = page.getByTestId('knowledge');
  await k.getByRole('button', { name: 'Run scenario matching' }).click();
  await expect(k.getByTestId('matches')).toContainText('2015-1');
  await expect(k.getByText('not what will happen now', { exact: false })).toBeVisible();
  await expect(k.getByTestId('runs')).toContainText('Water scenario');
  await shot(page, 'knowledge');
  expect((await sql('SELECT count(*)::int n FROM incidents'))[0].n).toBe(before);
  await noOverflow(page);
  expect(bad).toEqual([]);
});

test('Authority HQ: agents rank real records, explain why, and a person sets stock aside; drills change nothing', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await sql(`UPDATE resource_allocations SET released_at=now(), consumed=0 WHERE released_at IS NULL`).catch(
    () => {},
  );
  const bad = watch(page);
  await signIn(page, chief);
  await page.goto('/app/settings');
  await page
    .getByLabel(/Let the AI model write plans/)
    .uncheck()
    .catch(() => {});
  await page.goto('/app/authority');
  const h = page.getByTestId('authority'),
    rec = h.getByTestId('recommendation');
  await expect(rec).toContainText('TEST family on a roof', { timeout: 20_000 });
  await expect(h.getByTestId('agent-stream')).toContainText('Agent 3: Verification', { ignoreCase: true });
  await expect(h.getByTestId('agent-stream')).toContainText('past events. Closest: Chennai floods');
  await expect(h.getByTestId('checks')).toContainText('Every action cites supplied records');
  await shot(page, 'authority');
  await rec.getByRole('button', { name: 'Why this? Show the evidence' }).click();
  const x = page.getByRole('dialog');
  await expect(x.getByTestId('explain')).toContainText('not a probability');
  await shot(page, 'explain');
  await page.keyboard.press('Escape');
  await expect(x).toHaveCount(0);
  const allocated = async () =>
    (await sql('SELECT coalesce(sum(quantity),0)::int n FROM resource_allocations'))[0].n;
  const was = await allocated();
  await rec.getByRole('button', { name: 'Review and set aside' }).click();
  const f = page.getByTestId('approve');
  await expect(f).toContainText('It does not send anyone');
  const save = f.getByRole('button', { name: 'Set aside', exact: true });
  await expect(save).toBeDisabled();
  await f.getByLabel(/TEST rescue boats/).fill('1');
  await f.getByLabel(/this is my decision/).check();
  await save.click();
  await expect(page.getByRole('dialog')).toContainText('Nobody has been contacted');
  expect(await allocated()).toBe(was + 1);
  await page.getByRole('button', { name: 'Done' }).click();
  await h.getByRole('button', { name: 'Drill: Flood' }).click();
  await expect(h.getByText('Made-up records for a drill', { exact: false })).toBeVisible();
  await rec.getByRole('button', { name: 'Approve in the drill' }).click();
  await f.getByLabel(/this is my decision/).check();
  await f.getByRole('button', { name: 'Record the drill decision' }).click();
  await expect(page.getByRole('dialog')).toContainText('no stock has moved');
  expect(await allocated()).toBe(was + 1);
  await page.getByRole('button', { name: 'Done' }).click();
  await noOverflow(page);
  expect(bad).toEqual([]);
});

test('fleet, shelters and hospitals keep what staff type in, with its time', async ({ page }) => {
  const bad = watch(page);
  await signIn(page, chief);
  await page.goto('/app/resources');
  const f = page.getByTestId('fleet');
  await expect(f).toContainText('TEST rescue boats');
  const b = f.getByRole('listitem').filter({ hasText: 'TEST rescue boats' }).first(),
    pct = async () =>
      (
        await sql(`SELECT supply_pct p FROM resources WHERE label='TEST rescue boats' AND area_id=$1`, [
          north,
        ])
      )[0].p;
  await b.getByRole('button', { name: /^100% full/ }).click();
  await expect(b.getByText('100%', { exact: true })).toBeVisible();
  await b.getByRole('button', { name: /^−25%/ }).click();
  await expect(b.getByText('75%', { exact: true })).toBeVisible();
  expect(await pct()).toBe(75);
  await b.getByLabel(/Status of/).selectOption('en_route');
  await expect
    .poll(
      async () =>
        (
          await sql(`SELECT status s FROM resources WHERE label='TEST rescue boats' AND area_id=$1`, [north])
        )[0].s,
    )
    .toBe('en_route');
  await b.getByRole('button', { name: 'Edit details' }).click();
  await b.getByLabel('Equipment, separated by commas').fill('rope, life jackets');
  await b.getByLabel('People it carries').fill('8');
  await b.getByRole('button', { name: 'Save' }).click();
  await expect(b.getByText('life jackets', { exact: true })).toBeVisible();
  expect(
    (
      await sql(
        `SELECT details->>'carries' c FROM resources WHERE label='TEST rescue boats' AND area_id=$1`,
        [north],
      )
    )[0].c,
  ).toBe('8');
  await shot(page, 'fleet');
  await page.goto('/app/hospitals');
  const h = page
    .getByTestId('care-hospital')
    .getByRole('listitem')
    .filter({ hasText: 'TEST field hospital' })
    .first();
  await expect(h).toContainText('30 / 40 (75%)');
  await expect(h).toContainText('Not reported');
  await h.getByRole('button', { name: 'Update this record' }).click();
  await h.getByLabel('ICU beds in total').fill('6');
  await h.getByLabel('Free ICU beds').fill('2');
  await h.getByRole('button', { name: 'Save' }).click();
  await expect(h).toContainText('2 / 6');
  await expect(page.getByTestId('mapped-hospitals')).toContainText('Hospital');
  await shot(page, 'hospitals');
  await page.goto('/app/shelters');
  await expect(
    page.getByTestId('care-shelter').getByRole('listitem').filter({ hasText: 'TEST school hall' }).first(),
  ).toContainText('100 / 100 (100%)');
  await noOverflow(page);
  expect(bad).toEqual([]);
});

test('sensors: real feeds say what they are, and the exercise crosses its warning level', async ({
  page,
}) => {
  const bad = watch(page);
  await signIn(page, top);
  await page.goto('/app/analytics');
  const s = page.getByTestId('sensors');
  await expect(s).toContainText('No device has been built or installed');
  await s.getByRole('button', { name: 'Start the sensor exercise' }).click();
  await expect(s.getByTestId('sensor-cards')).toBeVisible({ timeout: 20_000 });
  await expect(s).toContainText('Four sensors that do not exist');
  await shot(page, 'sensors');
  await noOverflow(page);
  expect(bad).toEqual([]);
});

test('roles, citizen preview, guard, live updates and a dialog that works by keyboard', async ({
  page,
  browser,
}) => {
  test.setTimeout(120_000);
  await page.goto('/app/authority');
  await expect(page.getByRole('heading', { name: 'Restricted command view' })).toBeVisible();
  await expect(page.getByTestId('authority')).toHaveCount(0);
  await signIn(page, officer);
  const nav = page.getByRole('navigation', { name: 'Sections' });
  await nav.getByRole('button', { name: 'Response' }).click();
  const pages = page.getByRole('navigation', { name: 'Pages of this workspace' });
  await expect(pages.getByRole('button', { name: /^Incidents/ })).toBeVisible();
  await expect(pages.getByRole('button', { name: /^Authority HQ/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch to citizen view' }).click();
  await expect(pages.getByRole('button', { name: /^Incidents/ })).toHaveCount(0);
  await page.getByRole('button', { name: 'Switch back to authority view' }).click();
  await nav.getByRole('button', { name: 'Response' }).click();
  await expect(pages.getByRole('button', { name: /^Incidents/ })).toBeVisible();
  const p2 = await (await browser.newContext()).newPage();
  await signIn(p2, chief);
  await page.goto('/app');
  await expect(page.getByRole('complementary', { name: 'Access mode' })).toBeVisible();
  await page.waitForTimeout(1500);
  await p2.goto('/app/operations/incidents');
  await p2
    .getByRole('button', { name: /Open an incident|New incident/ })
    .first()
    .click();
  const title = `TEST live update ${Date.now()}`;
  await p2.getByLabel('Title').first().fill(title);
  await p2.getByLabel(/^Area/).first().selectOption({ label: 'TEST North (district)' });
  await p2.getByRole('button', { name: 'Open incident', exact: true }).first().click();
  await expect(page.getByText(title).first()).toBeVisible({ timeout: 15_000 });
  await p2.context().close();
});

test('planning pages follow the numbers a person enters, and stock is matched without setting any aside', async ({
  page,
}) => {
  const bad = watch(page);
  await signIn(page, chief);
  await page.goto('/app/simulation/response');
  const main = page.getByRole('main');
  await expect(main).toContainText('8,000 people need a relief centre');
  await expect(main).toContainText('It does not predict how many people a disaster affects');
  await page.getByLabel(/^Boats or vehicles/).fill('0');
  await expect(main).toContainText('Some are still on their way after 48 hours');
  await page.getByRole('button', { name: 'Reset' }).click();
  await expect(main).toContainText(/All 8,000, with and without transport, have left after \d+ hours/);
  await page.getByRole('button', { name: 'Save and compare' }).click();
  await expect(main.getByText('Scenario 1').first()).toBeVisible();
  const held = async () => (await sql('SELECT count(*)::int n FROM resource_allocations'))[0].n,
    had = await held();
  await page.goto('/app/resources/allocation');
  await expect(main).toContainText('TEST rescue boats');
  await expect(main).toContainText('nothing is reserved, moved or sent');
  expect(await held()).toBe(had);
  await noOverflow(page);
  expect(bad).toEqual([]);
});

test('without an account: who to call, a kept checklist, and agents that refuse to call a place safe', async ({
  page,
}) => {
  const bad = watch(page);
  await page.goto('/app/report/ready');
  await expect(page.getByRole('link', { name: /112/ }).first()).toHaveAttribute('href', 'tel:112');
  const kit = page.getByRole('checkbox', { name: /First aid kit/ });
  await page.getByText('Health', { exact: true }).click();
  await kit.check();
  await page.reload();
  await page.getByText('Health', { exact: true }).click();
  await expect(kit).toBeChecked();
  await noOverflow(page);
  await page.goto('/app/assistant/agents');
  await page.getByLabel('Ask about this place').fill('Is this place safe tonight?');
  await page.getByRole('button', { name: 'Ask the agents' }).click();
  await expect(page.getByRole('main')).toContainText('Nobody can call a place or route safe from this data', {
    timeout: 30_000,
  });
  await expect(page.getByRole('main')).toContainText('What is not known', { timeout: 30_000 });
  await noOverflow(page);
  expect(bad).toEqual([]);
});

test('restored pages have no accessibility violations in dark or light, and Tamil covers them', async ({
  page,
}) => {
  test.setTimeout(420_000);
  const axe = fs.readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  await signIn(page, top);
  const PAGES = [
    '/app',
    '/app/cascading',
    '/app/authority',
    '/app/simulation',
    '/app/simulation/knowledge',
    '/app/simulation/response',
    '/app/simulation/cyclone',
    '/app/resources',
    '/app/resources/allocation',
    '/app/weather',
    '/app/report/ready',
    '/app/history/timeline',
    '/app/satellite/pictures',
    '/app/assistant/agents',
    '/app/shelters',
    '/app/hospitals',
    '/app/map',
    '/app/analytics',
    '/app/settings',
  ];
  for (const mode of ['dark', 'light']) {
    await page.goto('/app/settings');
    await page.getByRole('main').getByLabel('Colours').selectOption(mode); // on a phone the choice is only here
    for (const p of PAGES) {
      await page.goto(p);
      await expect(page.getByRole('main')).toBeVisible();
      await page.waitForTimeout(900);
      await page.evaluate(`${axe};0`);
      expect
        .soft(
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
        )
        .toEqual([]);
    }
  }
  await page.getByRole('button', { name: 'தமிழ்' }).first().click();
  for (const p of PAGES) {
    await page.goto(p);
    await page.waitForTimeout(1200);
    expect
      .soft(
        await page.evaluate(() => [
          ...((window as unknown as { untranslated?: Set<string> }).untranslated ?? []),
        ]),
        p,
      )
      .toEqual([]);
    expect
      .soft(
        await page.evaluate(
          () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
        ),
        p,
      )
      .toBeLessThanOrEqual(1);
  }
});

test('ten minutes from a place is drawn as an estimate, never as a safe area; without the engine the page says so', async ({
  page,
}) => {
  const bad = watch(page);
  await chosen(page);
  await page.goto('/app/report');
  const e = page.getByTestId('route-engine');
  await expect(
    e.getByText('The 10-minute area needs the street routing engine.', { exact: false }),
  ).toBeVisible();
  await expect(e.getByRole('button', { name: /minutes can take you/ })).toHaveCount(0);
  // The engine's own answer is tested in tests/integration; here a fixed square stands in for it, because browser tests run without the engine.
  await page.route('**/api/config/public', async x => {
    const a = await x.fetch(),
      j = await a.json();
    j.features.reach = true;
    await x.fulfill({ response: a, json: j });
  });
  let sent: any,
    hazard = false;
  await page.route('**/api/routing/reach', x => {
    sent = x.request().postDataJSON();
    const { lat, lng } = sent.at,
      d = 0.03;
    return x.fulfill({
      json: {
        success: true,
        safe: false,
        crossesKnownHazard: hazard,
        data: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'Polygon',
                coordinates: [
                  [
                    [lng - d, lat - d],
                    [lng + d, lat - d],
                    [lng + d, lat + d],
                    [lng - d, lat + d],
                    [lng - d, lat - d],
                  ],
                ],
              },
            },
          ],
        },
      },
    });
  });
  await page.reload();
  await e.getByRole('button', { name: 'Show where 10 minutes can take you' }).click();
  const r = page.getByTestId('reach-result');
  await expect(r).toContainText(
    'An estimate, not a safe area. Flooding, closed roads and traffic are not known.',
  );
  // Which of the two is right depends on the places held; both are honest about what is not known.
  await expect(r).toContainText(
    /Nobody has confirmed that they are open|Others may exist that are not on record/,
  );
  expect(sent.minutes).toEqual([10]);
  expect((await r.innerText()).toLowerCase()).not.toMatch(/you are safe|safe zone|verified safe/);
  await shot(page, 'reach');
  await noOverflow(page);
  await e.getByText('On foot').click();
  await expect(r).toHaveCount(0);
  hazard = true;
  await e.getByRole('button', { name: 'Show where 10 minutes can take you' }).click();
  await expect(r).toContainText('Part of this area lies in a known hazard boundary. Do not go there.');
  expect(sent.travel).toBe('pedestrian');
  await r.getByRole('button', { name: 'Remove the area' }).click();
  await expect(r).toHaveCount(0);
  expect(bad).toEqual([]);
});

test('a dataset file is checked, stored as unverified, verified by a second person and withdrawn', async ({
  page,
  browser,
}) => {
  test.setTimeout(90_000);
  const bad = watch(page),
    first = await person('Test Importer', [['system_admin', null]]),
    n = Date.now();
  await sql(
    `INSERT INTO data_sources (organisation, name, classification, is_synthetic, licence) VALUES ('TEST Agency',$1,'official_reference',false,'unknown')`,
    [`TEST places ${n}`],
  );
  await signIn(page, officer);
  await page.goto('/app/data');
  await expect(page.getByRole('button', { name: 'Government data checks', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import data', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await signIn(page, first);
  await page.goto('/app/data/import');
  const p = page.getByTestId('imports');
  await expect(p.getByRole('note')).toContainText('Imported records are not official approval');
  const file = (rows: string) => ({
    name: 'places.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(`name,kind,official_identifier,lat,lng\n${rows}`),
  });
  await p.getByLabel('Publisher and dataset').selectOption({ label: `TEST Agency: TEST places ${n}` });
  await expect(p).toContainText('Licence: Licence unconfirmed');
  await p
    .getByLabel(/^File/)
    .setInputFiles(file(`TEST Hospital ${n},hospital,H${n},13.05,80.25\nTEST No place,hospital,,99,80`));
  await p.getByLabel('Version or date of the file').fill('2026-12');
  await p.getByRole('button', { name: 'Check the file' }).click();
  await expect(p.getByTestId('import-preview')).toHaveCount(0);
  await p.getByLabel(/I have permission to store this file/).check();
  await p.getByRole('button', { name: 'Check the file' }).click(); // the right to reuse must be confirmed first
  const seen = p.getByTestId('import-preview');
  await expect(seen).toContainText('2 rows: 1 can be imported, 1 cannot');
  await expect(seen).toContainText('Nothing has been stored yet.');
  await expect(seen).toContainText('Row 2: missing official identifier');
  await shot(page, 'import');
  await noOverflow(page);
  expect(
    (await sql('SELECT count(*)::int n FROM facilities WHERE official_identifier=$1', [`H${n}`]))[0].n,
  ).toBe(0);
  await seen.getByRole('button', { name: 'Import 1 rows as unverified' }).click();
  await expect(p).toContainText('Stored as unverified: 1. Set aside for review: 1.');
  await expect(p.getByTestId('import-batch').filter({ hasText: `TEST places ${n}` })).toContainText(
    '1 rows wait for a second person',
  );
  await expect(p.getByRole('button', { name: /: verify$/ })).toHaveCount(0);
  const open = async () =>
    ((await (await page.request.get('/api/facilities')).json()).data as { name: string }[]).some(
      f => f.name === `TEST Hospital ${n}`,
    );
  expect(await open()).toBe(false);
  const b = await (await browser.newContext()).newPage(),
    bad2 = watch(b);
  await signIn(b, top);
  await b.goto('/app/data/import');
  const row = b.getByTestId('import-batch').filter({ hasText: `TEST places ${n}` });
  await row.getByLabel(/What did you compare it with/).fill('TEST compared with the published list');
  await row.getByRole('button', { name: /: verify$/ }).click();
  await expect(row).toContainText('nothing waits for a check');
  expect(await open()).toBe(false); // verified, but nobody has confirmed the licence
  await sql("UPDATE data_sources SET licence='open_licence_confirmed' WHERE name=$1", [`TEST places ${n}`]);
  expect(await open()).toBe(true);
  page.once('dialog', d => void d.accept());
  await p
    .getByTestId('import-batch')
    .filter({ hasText: `TEST places ${n}` })
    .getByRole('button', { name: 'Withdraw this import' })
    .click();
  await expect(p.getByTestId('import-batch').filter({ hasText: `TEST places ${n}` })).toContainText(
    'withdrawn',
  );
  expect(await open()).toBe(false);
  expect([...bad, ...bad2]).toEqual([]);
  await b.context().close();
});

test('the chosen place stays the same on every page, and signing out removes what only staff may see', async ({
  page,
}) => {
  await chosen(page, 11.0168, 76.9558, 'Coimbatore');
  for (const p of ['/app', '/app/hazards/weather', '/app/prepare/hospitals', '/app/prepare/shelters']) {
    await page.goto(p);
    await expect(page.getByRole('main').getByText('Coimbatore').first(), p).toBeVisible();
  }
  await signIn(page, chief);
  await page.goto('/app');
  await expect(page.getByText('TEST family on a roof').first()).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('TEST family on a roof')).toHaveCount(0);
});

/** A browser without the graphics that 3D and the usual street map need. */
const noGraphics = (page: Page) =>
  page.addInitScript(() => {
    const own = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...a: unknown[]) {
      return /webgl/.test(k) ? null : (own as (...x: unknown[]) => unknown).call(this, k, ...a);
    } as typeof own;
  });
/** How many different colours a drawn canvas has: an empty one has one. */
const colours = (page: Page, where: string) =>
  page.locator(where).evaluateAll(all => {
    const seen = new Set<string>();
    for (const c of all as HTMLCanvasElement[]) {
      const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data ?? [];
      for (let i = 0; i < d.length; i += 4 * 97) seen.add([d[i], d[i + 1], d[i + 2], d[i + 3]].join());
    }
    return seen.size;
  });

test('without 3D the same ground is still drawn as hills that turn, and flat, with its limits', async ({
  browser,
}, info) => {
  const c = await browser.newContext({ baseURL: info.project.use.baseURL }),
    page = await c.newPage();
  await noGraphics(page);
  await page.goto('/app/maps/twin');
  const hills = page.getByTestId('relief');
  await expect(hills).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => colours(page, 'canvas[data-testid=relief], [data-testid=relief] canvas'))
    .toBeGreaterThan(20);
  const flat = page.getByTestId('flat-terrain');
  await expect(flat).toContainText('this is not a flood map', { timeout: 30_000 });
  await expect(flat).toContainText(/Hospitals?: \d+ of \d+ on ground this low/);
  await noOverflow(page);
  await c.close();
});

const TILES = {
  minZoom: 0,
  maxZoom: 14,
  bounds: [76.1, 7.9, 80.5, 13.7],
  dataTime: null,
  attribution: 'TEST street map',
};
/** Counts the drawing contexts a page has made, so that lost and leaked ones can be seen. */
const contexts = (page: Page) =>
  page.addInitScript(() => {
    const made: WebGL2RenderingContext[] = ((window as any).made = []);
    const own = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, k: string, ...a: unknown[]) {
      const c = (own as (...x: unknown[]) => any).call(this, k, ...a);
      if (c && /webgl/.test(k) && !made.includes(c)) made.push(c);
      return c;
    } as typeof own;
  });
const alive = (page: Page) =>
  page.evaluate(
    () => ((window as any).made as WebGL2RenderingContext[]).filter(c => !c.isContextLost()).length,
  );

test('the street map fills in by itself after its pictures failed for some seconds', async ({
  browser,
}, info) => {
  // the service worker would fetch the pictures itself, past the answers given here
  const c = await browser.newContext({ baseURL: info.project.use.baseURL, serviceWorkers: 'block' }),
    page = await c.newPage();
  let start = 0;
  const refused = new Set<string>(),
    later = new Set<string>();
  await page.route('**/api/basemap/tiles/**', r => {
    const u = r.request().url();
    if (u.endsWith('/info')) return r.fulfill({ json: { success: true, data: TILES } });
    if (!/tiles\/\d/.test(u)) return r.continue();
    start ||= Date.now();
    if (Date.now() - start < 5000) {
      refused.add(u);
      return r.fulfill({ status: 503, body: '' });
    }
    if (refused.has(u)) later.add(u);
    return r.fulfill({ status: 200, contentType: 'application/x-protobuf', body: '' });
  });
  await chosen(page, 9.9252, 78.1198, 'Madurai');
  await page.goto('/app/respond/report');
  await expect(page.locator('[data-streets=on]').first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => refused.size, { timeout: 15_000 }).toBeGreaterThan(0);
  // more may be refused while waiting, so both sides are read each time
  await expect
    .poll(() => later.size > 0 && [...refused].every(u => later.has(u)), { timeout: 30_000 })
    .toBe(true);
  await c.close();
});

test('a way in the hills is drawn on streets without graphics, also when the map does not say what it holds', async ({
  browser,
}, info) => {
  const c = await browser.newContext({ baseURL: info.project.use.baseURL, serviceWorkers: 'block' }),
    page = await c.newPage();
  await noGraphics(page);
  let asked = 0;
  // the map's own description fails; every piece holds one invented lake over its upper left half
  const w = new PbfWriter();
  w.writeMessage(
    3,
    (_: null, l: PbfWriter) => {
      l.writeVarintField(15, 2);
      l.writeStringField(1, 'water');
      l.writeMessage(
        2,
        (_n: null, f: PbfWriter) => {
          f.writeVarintField(3, 3);
          f.writePackedVarint(4, [9, 0, 0, 18, 8192, 0, 8191, 8192, 15]);
        },
        null,
      );
      l.writeVarintField(5, 4096);
    },
    null,
  );
  const lake = Buffer.from(w.finish());
  await page.route('**/api/basemap/tiles/info', r => r.fulfill({ status: 503, body: '' }));
  await page.route(/basemap\/tiles\/\d/, r => {
    asked++;
    return r.fulfill({ status: 200, contentType: 'application/x-protobuf', body: lake });
  });
  await chosen(page, 10.2381, 77.4892, 'Kodaikanal');
  await page.goto('/app/respond/report');
  await expect(page.locator('[data-streets=on]').first()).toBeVisible({ timeout: 40_000 });
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect.poll(() => colours(page, '[data-streets=on] canvas'), { timeout: 20_000 }).toBeGreaterThan(1);
  await c.close();
});

test('the pages open and give the emergency numbers while the server is still starting', async ({
  browser,
}, info) => {
  const c = await browser.newContext({ baseURL: info.project.use.baseURL, serviceWorkers: 'block' }),
    page = await c.newPage();
  let awake = false;
  await page.route('**/api/**', async r => {
    while (!awake) await new Promise(s => setTimeout(s, 200));
    await r.continue().catch(() => {});
  });
  await page.route('https://api.open-meteo.com/**', r => r.abort());
  await page.goto('/app');
  await expect(page.getByText('The server is starting').first()).toBeVisible({ timeout: 10_000 });
  await page.getByRole('button', { name: 'Emergency 112' }).filter({ visible: true }).click();
  await expect(page.getByRole('dialog').getByRole('link', { name: /^112/ })).toBeVisible();
  await page.keyboard.press('Escape');
  awake = true;
  await expect(page.getByText('The server is starting')).toHaveCount(0, { timeout: 20_000 });
  await c.close();
});

test('the street map is drawn again after the browser took its graphics away', async ({ browser }, info) => {
  // the page's service worker would fetch past the stubs
  const c = await browser.newContext({ baseURL: info.project.use.baseURL, serviceWorkers: 'block' }),
    page = await c.newPage();
  await contexts(page);
  await page.route('**/api/basemap/tiles/**', r =>
    r.request().url().endsWith('/info')
      ? r.fulfill({ json: { success: true, data: TILES } })
      : r.fulfill({ status: 200, contentType: 'application/x-protobuf', body: '' }),
  );
  await page.goto('/app/respond/report');
  await expect(page.locator('[data-streets=on]').first()).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => alive(page)).toBeGreaterThan(0);
  await page.evaluate(() =>
    ((window as any).made as WebGL2RenderingContext[]).forEach(c =>
      c.getExtension('WEBGL_lose_context')?.loseContext(),
    ),
  );
  expect(await alive(page)).toBe(0);
  await expect.poll(() => alive(page), { timeout: 20_000 }).toBeGreaterThan(0);
  await expect(page.locator('.maplibregl-canvas').first()).toBeVisible();
  await c.close();
});

test('leaving the 3D page gives its graphics back', async ({ page }) => {
  await contexts(page);
  await page.goto('/app');
  const to = (u: string) =>
    page.evaluate(x => {
      history.pushState({}, '', x);
      dispatchEvent(new PopStateEvent('popstate'));
    }, u);
  for (let i = 0; i < 3; i++) {
    await to('/app/maps/twin');
    await expect(page.locator('[data-testid=twin][data-ready=true]')).toBeVisible({ timeout: 30_000 });
    await to('/app/you/settings');
    await expect(page.getByTestId('twin')).toHaveCount(0);
  }
  await expect.poll(() => alive(page)).toBe(0);
});

test('a satellite comparison with little in common says that it cannot tell, and folds the figures away', async ({
  browser,
}, info) => {
  // the page's service worker would fetch past the stubs
  const c = await browser.newContext({ baseURL: info.project.use.baseURL, serviceWorkers: 'block' }),
    page = await c.newPage();
  const scene = (id: string, day: string) => ({
      id,
      at: `${day}T05:10:00Z`,
      cloudPct: 40,
      satellite: 'Sentinel-2',
      tile: '43PHM',
    }),
    [old, late] = [scene('TEST-A', '2026-11-15'), scene('TEST-B', '2026-11-25')],
    image =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    bounds = [
      [9.8, 78.0],
      [10.0, 78.2],
    ],
    reply = (data: unknown) => ({
      success: true,
      fetchedAt: new Date().toISOString(),
      stale: false,
      source: { key: 'sentinel', name: 'TEST', attribution: 'TEST', licence: 'TEST', limits: '', url: '' },
      data,
    });
  // the test server never asks outside sources; the answers below are made up here
  await page.route('**/api/config/public', async r => {
    const x = await r.fetch(),
      j = await x.json();
    j.features.openData = true;
    await r.fulfill({ response: x, json: j });
  });
  let common = 24;
  await page.route('**/api/open/satellite/**', r => {
    const u = new URL(r.request().url());
    if (u.pathname.endsWith('/scenes')) return r.fulfill({ json: reply([late, old]) });
    if (u.pathname.endsWith('/view'))
      return r.fulfill({
        json: reply({
          scene: u.searchParams.get('scene') === old.id ? old : late,
          view: 'truecolour',
          image,
          bounds,
          metres: 40,
          clearPct: 60,
          stats: { mean: null, waterKm2: null, areaKm2: 400 },
        }),
      });
    if (u.pathname.endsWith('/change'))
      return r.fulfill({
        json: reply({
          before: old,
          after: late,
          image,
          bounds,
          metres: 40,
          comparedPct: common,
          comparedKm2: 4 * common,
          newWaterKm2: 1.5,
          lostWaterKm2: 0.5,
          sameWaterKm2: 3,
        }),
      });
    return r.fulfill({ status: 404, body: '' });
  });
  await page.goto('/app/maps/satellite');
  const box = page.getByTestId('detail-satellite'),
    result = page.getByTestId('change'),
    compare = async () => {
      await box.getByTestId('scene-before').selectOption(old.id);
      await box.getByRole('button', { name: 'Compare and find new water' }).click();
      await expect(result).toContainText(`Compared: ${4 * common} km², ${common}% of this square`);
    };
  await compare();
  await expect(result.getByRole('note')).toContainText('Too cloudy to say how the water changed. Only 24%');
  await expect(result.getByText(/1\.5/).first()).toBeHidden();
  await result.getByText('Figures for that part only').click();
  await expect(result.getByText(/1\.5/).first()).toBeVisible();
  common = 80;
  await compare();
  await expect(result.getByRole('note')).toHaveCount(0);
  await expect(result.getByText(/1\.5/).first()).toBeVisible();
  await c.close();
});

test('the words of the access bar do not lie over each other on a phone in Tamil', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, officer);
  await page.goto('/app');
  await page.getByRole('button', { name: 'தமிழ்' }).first().click();
  const bar = page.getByRole('complementary', { name: 'அணுகல் முறை' });
  await expect(bar.getByRole('button')).toBeVisible();
  const over = await bar.evaluate(b => {
    const r = [...b.children].map(c => {
      const g = document.createRange();
      g.selectNodeContents(c);
      return g.getBoundingClientRect();
    });
    return r.some((p, i) =>
      r.some(
        (q, k) =>
          k > i &&
          p.left < q.right - 1 &&
          q.left < p.right - 1 &&
          p.top < q.bottom - 1 &&
          q.top < p.bottom - 1,
      ),
    );
  });
  expect(over).toBe(false);
});

test('a small phone shows which town each place of one name is near, and a quiet line for low mood', async ({
  browser,
}) => {
  const c = await browser.newContext({ viewport: { width: 320, height: 740 }, serviceWorkers: 'block' });
  const page = await c.newPage();
  const at = (id: string, detail: string, name: string, km: number) => ({
    id,
    kind: 'locality',
    detail,
    name: 'Ramanathapuram',
    nameTa: null,
    lat: 9.37,
    lng: 78.83,
    town: { name, km },
  });
  await page.route('**/api/places/search**', r =>
    r.fulfill({
      json: {
        success: true,
        availability: 'available',
        data: [at('a', 'town', 'Ramanathapuram', 1), at('b', 'suburb', 'Coimbatore', 5)],
      },
    }),
  );
  await page.goto('/app');
  const search = page.getByRole('search').first();
  await search.locator('input').fill('Ramanathapuram');
  const far = search.getByRole('button', { name: 'Ramanathapuram, 5 km from Coimbatore' });
  await expect(far).toBeVisible();
  expect(await far.evaluate(b => b.scrollWidth <= b.clientWidth + 1)).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await search.locator('input').fill('i feel hopeless after the flood');
  await expect(search.getByTestId('talk').getByRole('link')).toHaveAttribute('href', 'tel:14416');
  await c.close();
});
