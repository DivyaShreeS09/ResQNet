import { realpathSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
// Canonical root: a lowercase-drive cwd (c:\...) made Vitest load itself under two path casings
// and fail every suite with "failed to find the runner". realpathSync.native normalizes the casing.
export default defineConfig({
  root: realpathSync.native(process.cwd()),
  test: { include: ['tests/unit/**/*.test.ts'], environment: 'node' },
});
