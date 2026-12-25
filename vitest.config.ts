import { realpathSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

// The real path is needed on Windows: with a lowercase drive letter Vitest loads itself twice and every test file fails.
export default defineConfig(({ mode }) => ({
  root: realpathSync.native(process.cwd()),
  test:
    mode === 'integration'
      ? {
          include: ['tests/integration/**/*.test.ts'],
          environment: 'node',
          globalSetup: ['tests/helpers/globalSetup.ts'],
          fileParallelism: false,
          testTimeout: 30_000,
          hookTimeout: 60_000,
        }
      : { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
}));
