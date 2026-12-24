/**
 * Loads historical hazard records and the event registry from files already downloaded to <raw-dir> (source addresses are in
 * supabase/seed/source-registry.json). Idempotent. Local databases only; run `npm run registry:seed` first so the sources exist.
 *   DATABASE_ADMIN_URL=... tsx scripts/acquire/import-hazards.ts <raw-dir> <basemap-dir>
 */
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import pg from 'pg';

type Rec = { id: string; kind: string; at: string | null; on: string; lat: number; lon: number; p: Record<string, unknown> };
const num = (s: unknown) => { const t = String(s ?? '').trim(); return t === '' || !Number.isFinite(Number(t)) ? null : Number(t); };

export function parseNcs(html: string): Rec[] {
  return [...html.matchAll(/data-json='([^']+)'/g)].flatMap(m => {
    let e: any; try { e = JSON.parse(m[1]); } catch { return []; }
    const [lat, lon] = String(e.lat_long).split(',').map(Number); const md = /M:\s*([\d.]+)\s*,\s*D:\s*([\d.]+)/.exec(e.magnitude_depth); const t = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d:\d\d) IST$/.exec(e.origin_time);
    if (!md || !t || !Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const at = new Date(`${t[1]}T${t[2]}+05:30`).toISOString();
    return [{ id: e.event_id, kind: 'earthquake', at, on: t[1], lat, lon, p: { magnitude: Number(md[1]), depthKm: Number(md[2]), place: String(e.event_name).replace(/^M:\s*[\d.]+\s*-\s*/, ''), review: e.event_type } }];
  });
}
export function parseUsgs(j: any): Rec[] {
  return j.features.map((f: any) => { const at = new Date(f.properties.time).toISOString(); return { id: f.id, kind: 'earthquake', at, on: at.slice(0, 10), lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0], p: { magnitude: f.properties.mag, magnitudeType: f.properties.magType, depthKm: f.geometry.coordinates[2], place: f.properties.place, review: f.properties.status, url: f.properties.url } }; });
}
/** Every position of every storm that came inside a box around Tamil Nadu (7.5 to 14.5 N, 76.5 to 82 E). */
export function parseIbtracs(csv: string): Rec[] {
  const L = csv.split(/\r?\n/); const h = L[0].split(','); const ix = Object.fromEntries(h.map((x, i) => [x, i])); const by = new Map<string, Rec[]>(); const near = new Set<string>();
  for (const line of L.slice(2)) {
    if (!line) continue; const c = line.split(','); const g = (k: string) => c[ix[k]]; const lat = num(g('LAT')), lon = num(g('LON')); if (lat === null || lon === null || g('TRACK_TYPE') !== 'main') continue;
    const sid = g('SID'); const at = g('ISO_TIME').replace(' ', 'T') + 'Z';
    if (lat >= 7.5 && lat <= 14.5 && lon >= 76.5 && lon <= 82) near.add(sid);
    if (!by.has(sid)) by.set(sid, []);
    by.get(sid)!.push({ id: `${sid}@${at}`, kind: 'cyclone_position', at, on: at.slice(0, 10), lat, lon, p: { sid, name: g('NAME'), season: num(g('SEASON')), nature: g('NATURE'), windNewDelhiKt: num(g('NEWDELHI_WIND')), pressureNewDelhiMb: num(g('NEWDELHI_PRES')), windUsaKt: num(g('USA_WIND')) } });
  }
  return [...near].flatMap(s => by.get(s)!);
}
export function parseTsunami(items: any[]): Rec[] {
  return items.filter(i => i.latitude > 7.5 && i.latitude < 14 && i.longitude > 76.5 && i.longitude < 81 && i.year >= 1800 && i.month && i.day && i.doubtful !== 'y').map(i => {
    const on = `${i.year}-${String(i.month).padStart(2, '0')}-${String(i.day).padStart(2, '0')}`;
    return { id: String(i.id), kind: 'tsunami_observation', at: null, on, lat: i.latitude, lon: i.longitude, p: { place: i.locationName, heightM: i.runupHt ?? null, inlandM: i.runupHoriz ?? null, measurementType: i.typeMeasurementId, sourceMagnitude: i.sourceEqMagnitude ?? null } };
  });
}
export function insideRings(lon: number, lat: number, rings: number[][][]): boolean {
  let inside = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside; }
  return inside;
}
async function* fires(dir: string, rings: number[][][]): AsyncGenerator<Rec> {
  for (const f of fs.readdirSync(dir).filter(x => /^viirs-snpp_\d{4}_India\.csv$/.test(x)).sort()) {
    let h: Record<string, number> | null = null;
    for await (const line of createInterface({ input: fs.createReadStream(path.join(dir, f)) })) {
      const c = line.split(','); if (!h) { h = Object.fromEntries(c.map((x, i) => [x, i])); continue; }
      const lat = Number(c[h.latitude]), lon = Number(c[h.longitude]); if (lat < 7.9 || lat > 13.7 || lon < 76.1 || lon > 80.5 || c[h.confidence] === 'l' || !insideRings(lon, lat, rings)) continue;
      const t = c[h.acq_time].padStart(4, '0'), on = c[h.acq_date];
      yield { id: `${on}T${t}|${c[h.latitude]}|${c[h.longitude]}`, kind: 'fire_detection', at: `${on}T${t.slice(0, 2)}:${t.slice(2)}:00Z`, on, lat, lon, p: { confidence: c[h.confidence], frpMw: num(c[h.frp]), type: num(c[h.type]), dayNight: c[h.daynight] } };
    }
  }
}

async function main() {
  const [raw, basemap] = process.argv.slice(2); const url = process.env.DATABASE_ADMIN_URL;
  if (!raw || !basemap || !url) throw new Error('usage: DATABASE_ADMIN_URL=... import-hazards.ts <raw-dir> <basemap-dir>');
  if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) throw new Error('Refusing a non-local database');
  const c = new pg.Client({ connectionString: url }); await c.connect();
  const src = async (name: string) => { const r = await c.query('SELECT id FROM data_sources WHERE name=$1 AND is_synthetic=false', [name]); if (!r.rowCount) throw new Error(`Source not registered: ${name}`); return r.rows[0].id as string; };
  const put = async (source: string, rows: Rec[]) => {
    let n = 0; const id = await src(source);
    for (let i = 0; i < rows.length; i += 2000) {
      const b = rows.slice(i, i + 2000);
      n += (await c.query(`INSERT INTO hazard_records (source_id, record_id, kind, observed_at, observed_on, location, properties) SELECT $1, u.i, u.k, u.a, u.o, ST_SetSRID(ST_MakePoint(u.x,u.y),4326), u.p FROM unnest($2::text[],$3::text[],$4::timestamptz[],$5::date[],$6::float8[],$7::float8[],$8::jsonb[]) AS u(i,k,a,o,x,y,p) ON CONFLICT DO NOTHING`,
        [id, b.map(r => r.id), b.map(r => r.kind), b.map(r => r.at), b.map(r => r.on), b.map(r => r.lon), b.map(r => r.lat), b.map(r => JSON.stringify(r.p))])).rowCount ?? 0;
    }
    console.log(`${source}: ${rows.length} read, ${n} new`);
  };
  const json = (p: string) => JSON.parse(fs.readFileSync(path.join(raw, p), 'utf8'));
  try {
    await put('NCS earthquake catalogue', parseNcs(fs.readFileSync(path.join(raw, 'ncs/catalogue-sindia.html'), 'utf8')));
    await put('USGS earthquake catalogue (ComCat)', parseUsgs(json('usgs/query.geojson')));
    await put('IBTrACS v04r01 tropical cyclone best tracks', parseIbtracs(fs.readFileSync(path.join(raw, 'ibtracs/ibtracs.NI.list.v04r01.csv'), 'utf8')));
    await put('NOAA Global Historical Tsunami Database', parseTsunami([...json('noaa/tsunami-runups-india.json').items, ...json('noaa/tsunami-runups-india-p2.json').items]));
    const tn = JSON.parse(fs.readFileSync(path.join(basemap, 'states.geojson'), 'utf8')).features.find((f: any) => f.properties.name === 'Tamil Nadu');
    const rings: number[][][] = tn.geometry.type === 'Polygon' ? tn.geometry.coordinates : tn.geometry.coordinates.flat();
    const all: Rec[] = []; for await (const f of fires(path.join(raw, 'firms'), rings)) all.push(f);
    await put('NASA FIRMS VIIRS S-NPP active fire archive', all);
    const doc = JSON.parse(fs.readFileSync(path.resolve('supabase/seed/hazard-events.json'), 'utf8'));
    await c.query('BEGIN');
    for (const e of doc.events) {
      const refs = new Set(e.refs.map((r: any) => r.ref)); for (const f of e.facts) if (!refs.has(f.ref)) throw new Error(`${e.slug}: fact without reference ${f.ref}`);
      let sid = null;
      if (e.cycloneName) { const m = await c.query(`SELECT DISTINCT properties->>'sid' s FROM hazard_records WHERE kind='cyclone_position' AND properties->>'name'=$1 AND (properties->>'season')::int=$2`, [e.cycloneName, e.season]); if (m.rowCount !== 1) throw new Error(`${e.slug}: ${m.rowCount} tracks match`); sid = m.rows[0].s; }
      const id = (await c.query(`INSERT INTO hazard_events (slug,name,hazards,starts_on,ends_on,dates_basis,areas,facts,uncertainty,cyclone_sid,evidence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name,hazards=EXCLUDED.hazards,starts_on=EXCLUDED.starts_on,ends_on=EXCLUDED.ends_on,dates_basis=EXCLUDED.dates_basis,areas=EXCLUDED.areas,facts=EXCLUDED.facts,uncertainty=EXCLUDED.uncertainty,cyclone_sid=EXCLUDED.cyclone_sid,evidence=EXCLUDED.evidence RETURNING id`,
        [e.slug, e.name, e.hazards, e.startsOn, e.endsOn, e.datesBasis, e.areas, JSON.stringify(e.facts), e.uncertainty, sid, JSON.stringify(e.evidence ?? {})])).rows[0].id;
      for (const r of e.refs) await c.query(`INSERT INTO hazard_event_references (event_id,ref,organisation,title,url,authority,excerpt,accessed_on) VALUES ($1,$2,$3,$4,$5,$6,$7,'2026-12-24') ON CONFLICT (event_id,ref) DO UPDATE SET organisation=EXCLUDED.organisation,title=EXCLUDED.title,url=EXCLUDED.url,authority=EXCLUDED.authority,excerpt=EXCLUDED.excerpt`, [id, r.ref, r.organisation, r.title, r.url, r.authority, r.excerpt]);
    }
    await c.query('COMMIT'); console.log(`events: ${doc.events.length}`);
  } catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; } finally { await c.end(); }
}
if (process.argv[1] && /import-hazards\.ts$/.test(process.argv[1])) main().catch(e => { console.error(e.message); process.exit(1); });
