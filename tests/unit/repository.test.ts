import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

/** Every file git tracks, or would add. Restricted government data must never be among them. */
const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
  encoding: 'utf8',
})
  .split('\n')
  .filter(f => f && fs.existsSync(f));
describe('what may enter the repository', () => {
  it('no data files, database copies or map archives', () => {
    expect(
      files.filter(f =>
        /\.(csv|tsv|dump|pmtiles|geojson|parquet|tiff?|nc|grib2?|bin|sqlite|db|gz|zip|7z|tar|xlsx?|onnx|pt|pkl|hdr|mbtiles)$/i.test(
          f,
        ),
      ),
    ).toEqual([]);
  });
  it('no large file', () => {
    expect(files.filter(f => fs.statSync(f).size > 1_000_000)).toEqual([]);
  });
  it('no text file carries runs of gauge readings, relief-centre lists or practice passwords', () => {
    const bad = files
      .filter(f => /\.(ts|tsx|mts|mjs|js|json|md|txt|sql|ya?ml|py|sh|html|css|svg)$/.test(f))
      .filter(f => {
        const s = fs.readFileSync(f, 'utf8');
        return (
          (s.match(/^\d+,[^,\n]+,Tamil Nadu SW GW,33,/gm) ?? []).length > 20 ||
          (s.match(/"observed_?[aA]t"/g) ?? []).length > 200 ||
          (s.match(/relief cent(re|er)[^\n]{0,80}\b(1[23]\.\d{4,})/gi) ?? []).length > 10 ||
          /\bDrill-[A-Za-z0-9_-]{12}\b/.test(s)
        );
      });
    expect(bad).toEqual([]);
  });
  it('git and Docker both ignore data files wherever they are', () => {
    const files = [
      'x/y.csv',
      'z.dump',
      'public/map.pmtiles',
      'a/training-accounts.txt',
      '.env',
      'ResQNet-data/raw/a.html',
    ];
    const ignored = execFileSync('git', ['check-ignore', ...files], { encoding: 'utf8' });
    expect(ignored.trim().split(/\r?\n/)).toEqual(files);
    const d = fs.readFileSync('.dockerignore', 'utf8');
    for (const x of ['**/*.csv', '**/*.dump', '**/*.pmtiles', '.env*']) expect(d).toContain(x);
  });
});
