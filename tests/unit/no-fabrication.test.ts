import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}
const rel = (p: string) => path.relative(ROOT, p).replace(/\\/g, '/');
const operational = walk(path.join(ROOT, 'src')).filter(f => !rel(f).startsWith('src/simulation/'));

describe('repository guard: no fabricated operational data', () => {
  const banned: [string, RegExp][] = [
    ['random values', /Math\.random\s*\(/],
    ['TLS verification override', /NODE_TLS_REJECT_UNAUTHORIZED|rejectUnauthorized\s*:\s*false/],
    [
      'mock/demo seed constants',
      /\b(MOCK_[A-Z_]+|INITIAL_(INCIDENTS|ZONES|SENSORS|SHELTERS|HOSPITALS|RESOURCES|REPORTS)\w*)\b/,
    ],
    ['fake delivery claims', /(SMS|messages?) (sent|delivered) to \d|delivered to \$\{/i],
    [
      'fabricated percentage labels',
      /safetyScore|% Verified|% SAFE|Lives Protected|aiValidationScore|credibilityScore/,
    ],
    ['unsupported realtime claims', /Real-Time AI|live satellite|Sentinel-1 SAR|NASA FIRMS/i],
  ];
  for (const [name, re] of banned)
    it(`has no ${name} outside the simulation module`, () => {
      const hits = operational.filter(f => re.test(fs.readFileSync(f, 'utf8'))).map(rel);
      // NASA FIRMS is now really read by the server; its name may stand only where the source is defined.
      expect(hits).toEqual(name === 'unsupported realtime claims' ? ['src/backend/open/cache.ts'] : []);
    });
  it('the source file may name NASA FIRMS and makes no other live claim', () => {
    expect(
      fs
        .readFileSync(path.join(ROOT, 'src/backend/open/cache.ts'), 'utf8')
        .match(/Real-Time AI|live satellite|Sentinel-1 SAR/i),
    ).toBeNull();
  });
  it('the simulation module is imported only by the gated simulation route', () => {
    const importers = operational
      .filter(f => /from\s+['"][./]*(?:\.\.\/)*simulation\//.test(fs.readFileSync(f, 'utf8')))
      .map(rel);
    expect(importers.sort()).toEqual(['src/backend/routes/services.ts', 'src/backend/services/simulate.ts']);
    const callers = operational.filter(f => /\/simulate\.js/.test(fs.readFileSync(f, 'utf8')));
    expect(callers.map(rel)).toEqual(['src/backend/routes/services.ts']);
  });
  it('the browser bundle never imports server-only or simulation code', () => {
    const browser = operational.filter(
      f => !rel(f).startsWith('src/backend/') && !rel(f).startsWith('src/shared/'),
    );
    const bad = browser
      .filter(f =>
        /from\s+['"][./]*(?:\.\.\/)*(backend|simulation)\/|service_role|SERVICE_ROLE/.test(
          fs.readFileSync(f, 'utf8'),
        ),
      )
      .map(rel);
    expect(bad).toEqual([]);
  });
});
