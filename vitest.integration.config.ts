import { realpathSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
// Canonical root: see vitest.unit.config.ts.
export default defineConfig({
  root: realpathSync.native(process.cwd()),
  test: {
    include: ['tests/integration/**/*.test.ts'],
    environment: 'node',
    globalSetup: ['tests/helpers/globalSetup.ts'],
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
  },
});
