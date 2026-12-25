// Builds the one archive a public demonstration may use: the map layers plus the openly licensed satellite and climate studies, with a list of every file.
// Left out: anything made from restricted gauge readings (ml-river-gap), evaluation output and logs. Large pictures are halved; no value is changed.
//   node scripts/science/publishable.mjs <basemap folder> <science folder> <new output folder>      then: tar -czf resqnet-basemap-<version>.tar.gz -C <output folder> .
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from '@playwright/test';

const [map, science, out] = process.argv.slice(2);
if (!out || fs.existsSync(out))
  throw new Error('Give the map folder, the science folder and an output folder that does not exist yet');
const to = path.join(out, 'science');
fs.mkdirSync(to, { recursive: true });
for (const f of fs.readdirSync(map)) fs.copyFileSync(path.join(map, f), path.join(out, f));
const files = ['climate-power.json', 'exposure-2015.json'],
  big = [];
for (const study of ['s1-flood-2015', 's2-reservoirs-2019']) {
  const text = fs.readFileSync(path.join(science, `${study}.json`), 'utf8');
  files.push(`${study}.json`);
  for (const [, f] of text.matchAll(/"([a-z0-9-]+\.(?:png|geojson))"/g))
    if (!/-ndvi\./.test(f)) (/-(vv|falsecolour)\./.test(f) ? big : files).push(f);
}
for (const f of files) fs.copyFileSync(path.join(science, f), path.join(to, f));
const browser = await chromium.launch(),
  page = await browser.newPage();
for (const f of big) {
  const half = await page.evaluate(
    async b64 => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = Math.round(img.width / 2);
      c.height = Math.round(img.height / 2);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/png').split(',')[1];
    },
    fs.readFileSync(path.join(science, f)).toString('base64'),
  );
  fs.writeFileSync(path.join(to, f), Buffer.from(half, 'base64'));
}
await browser.close();
fs.writeFileSync(
  path.join(to, 'PUBLISHABLE.json'),
  JSON.stringify(
    {
      note: 'Every file in this folder may be redistributed with the credits in ATTRIBUTION.txt.',
      files: [...files, ...big].sort(),
    },
    null,
    1,
  ),
);
fs.writeFileSync(
  path.join(out, 'ATTRIBUTION.txt'),
  `Map layers and studies for ResQNet. Context only: not verified boundaries, not a government source, not an official warning or flood record.
states, coast, rivers, lakes, places: Natural Earth, public domain.
osm-*: (c) OpenStreetMap contributors, Open Database License 1.0 (https://opendatacommons.org/licenses/odbl/1-0/). These layers are offered under the same licence.
terrain*: produced using Copernicus WorldDEM-30 (c) DLR e.V. 2010-2014 and (c) Airbus Defence and Space GmbH 2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.
science/s1-*, s2-*: contains modified Copernicus Sentinel data 2015, 2018 and 2019, processed for ResQNet. Pictures are at half size.
science/exposure-2015.json: made from the Sentinel-1 result and OpenStreetMap, under the same Open Database License.
science/climate-power.json: NASA POWER (nasa.gov), modelled values, not station measurements.
`,
);
