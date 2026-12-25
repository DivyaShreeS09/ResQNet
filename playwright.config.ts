import { defineConfig, devices } from '@playwright/test';

/**
 * Every project runs the production bundle on its own port with its own throw-away database (scripts/e2e-server.mjs), so projects can run side by side
 * and none can change development or validation data. Nothing outside this machine is contacted. Tests are never retried.
 * `resqnet_validation` must exist; the map, satellite and 3D tests also need BASEMAP_DIR and SCIENCE_DIR and are skipped, not passed, without them.
 */
const chrome = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 1000 } };
const P = [
  ['app', /app\.spec/, chrome],
  ['mobile', /app\.spec/, devices['Pixel 5']],
  ['hydrology', /hydrology\.spec/, chrome],
  ['operations', /operations\.spec/, chrome],
  ['intel_chromium', /intelligence\.spec/, devices['Desktop Chrome']],
  ['intel_firefox', /intelligence\.spec/, devices['Desktop Firefox']],
  ['intel_webkit', /intelligence\.spec/, devices['Desktop Safari']],
  ['ops_firefox', /operations\.spec/, devices['Desktop Firefox']],
  ['ops_webkit', /operations\.spec/, devices['Desktop Safari']],
  ['workspace', /workspace\.spec/, { ...chrome, viewport: { width: 1440, height: 1000 } }],
  ['workspace_mobile', /workspace\.spec/, devices['Pixel 5']],
] as const;
const only = process.argv.flatMap((a, i, all) =>
  a === '--project' ? [all[i + 1]] : a.startsWith('--project=') ? [a.slice(10)] : [],
);
const port = (n: string) => 3100 + P.findIndex(p => p[0] === n); // start only the servers that are needed
export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 3,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  projects: P.map(([name, testMatch, use]) => ({
    name,
    testMatch,
    use: { ...use, baseURL: `http://127.0.0.1:${port(name)}`, trace: 'retain-on-failure' as const },
  })),
  webServer: P.filter(p => !only.length || only.includes(p[0])).map(([name]) => ({
    command: `node scripts/e2e-server.mjs ${name} ${port(name)}`,
    url: `http://127.0.0.1:${port(name)}/api/health`,
    reuseExistingServer: false,
    timeout: 180_000,
  })),
});
