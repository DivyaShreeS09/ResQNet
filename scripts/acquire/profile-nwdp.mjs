// Read-only profiler for National Water Data Portal (NWDP) telemetry CSV files. Never writes to a database.
// Usage: node scripts/acquire/profile-nwdp.mjs <file.csv> [more.csv ...]   (prints JSON; no row data is emitted except short samples of rejected rows)
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { basename } from 'node:path';

const TS = /^(\d{2})-(\d{2})-(\d{4}) (\d{2}):(\d{2})$/;
const num = s => (s !== '' && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN);

async function profile(file) {
  const sha = createHash('sha256'); const st = await stat(file);
  await new Promise((res, rej) => createReadStream(file).on('data', d => sha.update(d)).on('end', res).on('error', rej));
  const rl = createInterface({ input: createReadStream(file, { encoding: 'utf8' }), crlfDelay: Infinity });
  let header = null, n = 0, badCols = 0; const kind = /rwl/i.test(basename(file)) ? 'river' : 'rain';
  const stations = new Map(), districts = new Map(), seen = new Map(); const rej = {}; const samples = [];
  let minT = null, maxT = null, dupSame = 0, dupDiff = 0, minutesNot0 = 0, neg = 0, nonNum = 0, maxV = -Infinity, minV = Infinity, zero = 0, badCoord = 0, outOfTn = 0;
  const years = {}; const bump = (k) => (rej[k] = (rej[k] ?? 0) + 1);
  for await (const line of rl) {
    if (!line) continue;
    if (!header) { header = line.split(','); continue; }
    const c = line.split(','); n++;
    if (c.length !== header.length) { badCols++; bump('column_count'); if (samples.length < 3) samples.push(line.slice(0, 120)); continue; }
    const r = Object.fromEntries(header.map((h, i) => [h, c[i]]));
    const name = r.Station, dcode = r['District LGD Code'], dname = r.District;
    const sk = `${name}|${dcode}`; const s = stations.get(sk) ?? { name, dcode, dname, coords: new Map(), rows: 0, first: null, last: null };
    s.rows++; const ck = `${r.Latitude},${r.Longitude}`; s.coords.set(ck, (s.coords.get(ck) ?? 0) + 1); stations.set(sk, s);
    districts.set(dcode, dname);
    const lat = num(r.Latitude), lon = num(r.Longitude);
    if (!(lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180)) { badCoord++; bump('coordinates'); } else if (!(lat >= 8 && lat <= 14 && lon >= 76 && lon <= 81)) outOfTn++;
    const m = TS.exec(r['Data Acquisition Time']);
    if (!m) { bump('timestamp'); continue; }
    const [, dd, mo, yy, hh, mi] = m; const t = `${yy}-${mo}-${dd}T${hh}:${mi}`;
    if (Number(mo) < 1 || Number(mo) > 12 || Number(dd) < 1 || Number(dd) > 31 || Number(hh) > 23) { bump('timestamp_range'); continue; }
    if (mi !== '00') minutesNot0++;
    if (!minT || t < minT) minT = t; if (!maxT || t > maxT) maxT = t; years[yy] = (years[yy] ?? 0) + 1;
    if (!s.first || t < s.first) s.first = t; if (!s.last || t > s.last) s.last = t;
    const vcol = kind === 'rain' ? 'Telemetry Hourly Rainfall (mm)' : 'River Water Level Telemetry Hourly (meter)';
    const v = num(r[vcol]);
    if (Number.isNaN(v)) { nonNum++; bump('value_not_numeric'); if (samples.length < 6) samples.push(`value=${JSON.stringify(r[vcol])}`); }
    else { if (v < 0) neg++; if (v === 0) zero++; if (v > maxV) maxV = v; if (v < minV) minV = v; }
    const key = `${sk}|${t}`; const prev = seen.get(key);
    if (prev === undefined) seen.set(key, r[vcol]); else if (prev === r[vcol]) dupSame++; else dupDiff++;
  }
  const stList = [...stations.values()];
  return {
    file: basename(file), bytes: st.size, sha256: sha.digest('hex'), kind, header, rowsRead: n, malformedColumnCount: badCols, rejectedByReason: rej,
    stations: stList.length, districts: districts.size, districtList: [...districts].map(([c, nm]) => `${c}:${nm}`).sort(),
    minLocalTimestamp: minT, maxLocalTimestamp: maxT, rowsByYear: years, timestampMinutesNotZero: minutesNot0,
    valueRange: { min: minV, max: maxV, negatives: neg, zeros: zero, nonNumeric: nonNum }, coordinatesInvalid: badCoord, coordinatesOutsideTamilNaduBox: outOfTn,
    duplicateStationTime: { identicalValue: dupSame, conflictingValue: dupDiff },
    stationsWithMultipleCoordinateVariants: stList.filter(s => s.coords.size > 1).length,
    chennaiRows: stList.filter(s => /^chennai$/i.test(s.dname)).reduce((a, s) => a + s.rows, 0),
    chennaiStations: stList.filter(s => /^chennai$/i.test(s.dname)).map(s => s.name).sort(),
    stationList: process.env.LIST_STATIONS ? stList.map(s => `${s.dcode}|${s.dname}|${s.name}|${s.rows}|${s.first}..${s.last}`) : undefined,
    samples,
  };
}
for (const f of process.argv.slice(2)) console.log(JSON.stringify(await profile(f), null, 1));
