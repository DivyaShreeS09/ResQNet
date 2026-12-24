/**
 * Stages the Survey of India village boundaries for Tamil Nadu (as republished by the Geological Survey of India on the National
 * Water Data Portal, file vb_soi_tn.GeoJSON, CRS EPSG:7755) into a scratch schema of a LOCAL validation database and reports
 * structural findings. It imports NOTHING into admin_areas, publishes nothing, and never repairs geometry.
 *   DATABASE_ADMIN_URL=postgres://postgres:...@127.0.0.1:55440/resqnet_validation \
 *     npx tsx scripts/acquire/stage-soi-villages.ts <vb_soi_tn.GeoJSON>
 */
import 'dotenv/config';
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import pg from 'pg';

const [file] = process.argv.slice(2); const url = process.env.DATABASE_ADMIN_URL;
if (!file || !url) { console.error('usage: DATABASE_ADMIN_URL=... stage-soi-villages.ts <vb_soi_tn.GeoJSON>'); process.exit(2); }
if (!['127.0.0.1', 'localhost'].includes(new URL(url).hostname) || !/validation$/.test(new URL(url).pathname)) { console.error('Refusing: only a local *validation database is allowed'); process.exit(2); }

const buf = fs.readFileSync(file); const sha = createHash('sha256').update(buf).digest('hex');
const doc = JSON.parse(buf.toString('utf8'));
const crs = doc.crs?.properties?.name as string | undefined;
if (crs !== 'urn:ogc:def:crs:EPSG::7755') { console.error(`Unexpected CRS ${crs}; stopping (no guessing).`); process.exit(3); }
const t = (v: unknown) => (typeof v === 'string' ? v.trim() : v == null ? null : String(v));

const c = new pg.Client({ connectionString: url }); await c.connect();
try {
  await c.query(`CREATE SCHEMA IF NOT EXISTS acq_staging`);
  await c.query(`DROP TABLE IF EXISTS acq_staging.soi_villages`);   // scratch table owned by this script, in a validation DB only
  await c.query(`CREATE TABLE acq_staging.soi_villages (n int PRIMARY KEY, vlcode text, village text, sdcode text, subdistrict text, dtcode text, district text, stcode text, src_agency text, geom_src geometry(MultiPolygon, 7755), geom geometry(MultiPolygon, 4326))`);
  const feats = doc.features as any[];
  for (let i = 0; i < feats.length; i += 400) {
    const part = feats.slice(i, i + 400);
    const vals: unknown[] = []; const rows = part.map((f, j) => {
      const p = f.properties ?? {}; const o = vals.length;
      vals.push(i + j + 1, t(p.vlcode), t(p.village), t(p.sdcode), t(p.subdistric), t(p.dtcode), t(p.district), t(p.stcode), t(p.src_agency), JSON.stringify(f.geometry));
      return `($${o + 1},$${o + 2},$${o + 3},$${o + 4},$${o + 5},$${o + 6},$${o + 7},$${o + 8},$${o + 9}, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($${o + 10}),7755)))`;
    });
    await c.query(`INSERT INTO acq_staging.soi_villages (n, vlcode, village, sdcode, subdistrict, dtcode, district, stcode, src_agency, geom_src) VALUES ${rows.join(',')}`, vals);
  }
  await c.query(`UPDATE acq_staging.soi_villages SET geom = ST_Transform(geom_src, 4326)`);
  const one = async (sql: string) => (await c.query(sql)).rows;
  const report = {
    file: file.split(/[\\/]/).pop(), sha256: sha, bytes: buf.length, crsDeclared: crs, features: feats.length,
    srid7755Name: (await one(`SELECT split_part(srtext, '"', 2) AS n FROM spatial_ref_sys WHERE srid = 7755`))[0]?.n,
    invalidGeometries: (await one(`SELECT count(*)::int n FROM acq_staging.soi_villages WHERE NOT ST_IsValid(geom_src)`))[0].n,
    invalidReasonsSample: await one(`SELECT n, vlcode, ST_IsValidReason(geom_src) AS why FROM acq_staging.soi_villages WHERE NOT ST_IsValid(geom_src) ORDER BY n LIMIT 5`),
    emptyGeometries: (await one(`SELECT count(*)::int n FROM acq_staging.soi_villages WHERE ST_IsEmpty(geom_src)`))[0].n,
    blankVillageCode: (await one(`SELECT count(*)::int n FROM acq_staging.soi_villages WHERE coalesce(vlcode,'') = ''`))[0].n,
    duplicateVillageCodes: (await one(`SELECT count(*)::int n, coalesce(sum(c),0)::int rows FROM (SELECT vlcode, count(*) c FROM acq_staging.soi_villages GROUP BY 1 HAVING count(*) > 1) d`))[0],
    duplicateVillageCodeSample: await one(`SELECT vlcode, string_agg(village || ' (' || district || ')', '; ') AS who FROM acq_staging.soi_villages GROUP BY 1 HAVING count(*) > 1 ORDER BY 1 LIMIT 5`),
    extentWgs84: (await one(`SELECT round(ST_XMin(e)::numeric,4) x0, round(ST_YMin(e)::numeric,4) y0, round(ST_XMax(e)::numeric,4) x1, round(ST_YMax(e)::numeric,4) y1 FROM (SELECT ST_Extent(geom) e FROM acq_staging.soi_villages) t`))[0],
    outsideTamilNaduBox: (await one(`SELECT count(*)::int n FROM acq_staging.soi_villages WHERE ST_XMin(geom) < 76 OR ST_XMax(geom) > 81 OR ST_YMin(geom) < 7.5 OR ST_YMax(geom) > 14`))[0].n,
    overlappingVillagePairsOver1000sqm: (await one(`SELECT count(*)::int n FROM acq_staging.soi_villages a JOIN acq_staging.soi_villages b ON a.n < b.n AND a.geom_src && b.geom_src AND ST_Overlaps(a.geom_src, b.geom_src) AND ST_Area(ST_Intersection(a.geom_src, b.geom_src)) > 1000`))[0].n,
    districts: await one(`SELECT dtcode, district, count(*)::int villages, round((sum(ST_Area(geom_src))/1e6)::numeric, 1) AS villages_area_km2 FROM acq_staging.soi_villages GROUP BY 1,2 ORDER BY dtcode::int`),
    districtCodeNameConflicts: (await one(`SELECT count(*)::int n FROM (SELECT dtcode FROM acq_staging.soi_villages GROUP BY 1 HAVING count(DISTINCT district) > 1) x`))[0].n,
    stateCodes: await one(`SELECT stcode, count(*)::int n FROM acq_staging.soi_villages GROUP BY 1`),
  };
  console.log(JSON.stringify(report, null, 1));
} finally { await c.end(); }
