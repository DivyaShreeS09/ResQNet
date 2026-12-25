// Starts Vitest from the canonical path. On Windows a lowercase-drive cwd (c:\...) loads Vitest under two path casings
// and every suite fails ("failed to find the runner" / "reading 'config'"); setting `root` in the config is too late.
import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import path from 'node:path';
const cwd = realpathSync.native(process.cwd());
const r = spawnSync(
  process.execPath,
  [path.join(cwd, 'node_modules/vitest/vitest.mjs'), ...process.argv.slice(2)],
  { cwd, stdio: 'inherit' },
);
process.exit(r.status ?? 1);
