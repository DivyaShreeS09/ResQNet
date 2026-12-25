import { createHash } from 'node:crypto';
import type { Db, Queryable } from '../db/db.js';
import { auditIn } from '../audit.js';
import { validateCoordinates } from '../../shared/provenance.js';
import { validateObservation, errorsOf } from './quality.js';
import { storeObservation, type SourceConfig } from './pipeline.js';

export type ImportKind = 'admin_boundaries' | 'facilities' | 'data_records';
export type ImportFormat = 'csv' | 'json' | 'geojson';
export const MAX_IMPORT_BYTES = 5_000_000,
  MAX_ROWS = 20_000;
export class ImportError extends Error {
  constructor(
    public code: string,
    m: string,
  ) {
    super(m);
  }
}

const LEVELS = ['state', 'district', 'taluk', 'urban_local_body', 'ward', 'village'] as const;
const FACILITY_KINDS = [
  'shelter',
  'hospital',
  'fire_station',
  'police_station',
  'health_centre',
  'coordination_centre',
  'other',
];

/** Minimal RFC 4180 parser (quotes, escaped quotes, CRLF). Bounded; no dependency. */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [],
    f = '',
    q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          f += '"';
          i++;
        } else q = false;
      } else f += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      row.push(f);
      f = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(f);
      f = '';
      if (row.some(x => x !== '')) rows.push(row);
      row = [];
      if (rows.length > MAX_ROWS + 1) throw new ImportError('too_many_rows', 'row limit exceeded');
    } else f += c;
  }
  if (q) throw new ImportError('csv_malformed', 'unterminated quote');
  row.push(f);
  if (row.some(x => x !== '')) rows.push(row);
  if (rows.length < 1) return [];
  const head = rows[0].map(h => h.trim().replace(/^﻿/, ''));
  return rows.slice(1).map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()])));
}

interface Row {
  index: number;
  ok: boolean;
  reasons: string[];
  data?: any;
}

function parseRows(kind: ImportKind, format: ImportFormat, buf: Buffer): any[] {
  if (buf.length === 0 || buf.length > MAX_IMPORT_BYTES)
    throw new ImportError('bad_size', 'file empty or too large');
  const text = buf.toString('utf8');
  if (format === 'csv') return parseCsv(text);
  let doc: any;
  try {
    doc = JSON.parse(text);
  } catch {
    throw new ImportError('json_malformed', 'invalid JSON');
  }
  if (format === 'geojson') {
    if (doc?.type !== 'FeatureCollection' || !Array.isArray(doc.features))
      throw new ImportError('geojson_invalid', 'expected a FeatureCollection');
    const crs = doc.crs?.properties?.name;
    if (crs && !/CRS84|EPSG::?4326/i.test(crs))
      throw new ImportError(
        'crs_not_wgs84',
        `declared CRS ${String(crs).slice(0, 40)} is not WGS84; no silent reprojection is performed`,
      );
    if (doc.features.length > MAX_ROWS) throw new ImportError('too_many_rows', 'row limit exceeded');
    return doc.features.map((f: any) => ({ ...(f?.properties ?? {}), __geometry: f?.geometry ?? null }));
  }
  const items = Array.isArray(doc) ? doc : doc?.items;
  if (!Array.isArray(items)) throw new ImportError('json_invalid', 'expected an array');
  if (items.length > MAX_ROWS) throw new ImportError('too_many_rows', 'row limit exceeded');
  return items;
}

/** Is areaId inside the declared import scope? (scope null = statewide: everything is in scope.) */
async function inScope(q: Queryable, scope: string | null, areaId: string | null): Promise<boolean> {
  if (scope === null) return true;
  if (!areaId) return false;
  return (await q.query('SELECT app.area_covers($1, $2) AS ok', [scope, areaId])).rows[0].ok === true;
}

async function validateRows(
  q: Queryable,
  kind: ImportKind,
  rows: any[],
  sourceId: string,
  now: Date,
  scope: string | null = null,
): Promise<Row[]> {
  const out: Row[] = [];
  const seen = new Set<string>();
  const okCodes = new Set<string>(); // parents must precede children in the file
  const defs =
    kind === 'data_records'
      ? (
          await q.query(
            'SELECT id, record_type, value_bounds, schema_version FROM dataset_definitions WHERE source_id = $1',
            [sourceId],
          )
        ).rows
      : [];
  for (let index = 0; index < rows.length; index++) {
    const r = rows[index],
      reasons: string[] = [];
    if (kind === 'admin_boundaries') {
      if (!LEVELS.includes(r.level)) reasons.push('invalid_level');
      if (!r.name) reasons.push('missing_name');
      if (!r.official_code || !r.code_system) reasons.push('missing_official_code');
      const g = r.__geometry;
      if (!g || !['Polygon', 'MultiPolygon'].includes(g.type))
        reasons.push('missing_or_non_polygon_geometry');
      else {
        const mp = g.type === 'Polygon' ? { type: 'MultiPolygon', coordinates: [g.coordinates] } : g;
        const bad = JSON.stringify(mp.coordinates).match(/-?\d+(\.\d+)?/g)?.length ? null : 'empty';
        if (bad) reasons.push('empty_geometry');
        else {
          const v = await q
            .query(
              `SELECT ST_IsValid(g) AS valid, ST_IsValidReason(g) AS why, ST_XMin(g) x0, ST_XMax(g) x1, ST_YMin(g) y0, ST_YMax(g) y1 FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) g) t`,
              [JSON.stringify(mp)],
            )
            .catch(() => null);
          if (!v) reasons.push('geometry_unparseable');
          else if (!v.rows[0].valid)
            reasons.push(`invalid_geometry:${String(v.rows[0].why).slice(0, 60)}`); // reported, never repaired
          else if (v.rows[0].x0 < 68 || v.rows[0].x1 > 97.5 || v.rows[0].y0 < 6 || v.rows[0].y1 > 37.5)
            reasons.push('geometry_outside_india_bbox_or_wrong_axis_order');
        }
      }
      const key = `${r.code_system}|${r.official_code}`;
      if (seen.has(key)) reasons.push('duplicate_in_file');
      seen.add(key);
      if (!reasons.length) {
        const ex = await q.query(
          `SELECT id, ST_Equals(geom, ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($3),4326))) AS same FROM admin_areas WHERE code_system=$1 AND official_code=$2 AND valid_to IS NULL`,
          [
            r.code_system,
            r.official_code,
            JSON.stringify(
              r.__geometry.type === 'Polygon'
                ? { type: 'MultiPolygon', coordinates: [r.__geometry.coordinates] }
                : r.__geometry,
            ),
          ],
        );
        if (ex.rowCount)
          reasons.push(ex.rows[0].same ? 'duplicate_existing' : 'version_conflict_needs_explicit_supersede');
        if (r.level !== 'state' && !r.parent_code) reasons.push('missing_parent_code');
        else if (
          r.level !== 'state' &&
          !okCodes.has(`${r.code_system}|${r.parent_code}`) &&
          !(
            await q.query(
              `SELECT 1 FROM admin_areas WHERE code_system=$1 AND official_code=$2 AND valid_to IS NULL`,
              [r.code_system, r.parent_code],
            )
          ).rowCount
        )
          reasons.push('parent_not_found');
      }
      if (scope !== null && !reasons.length) {
        if (r.level === 'state') reasons.push('outside_scope');
        else {
          const pid =
            (
              await q.query(
                `SELECT id FROM admin_areas WHERE code_system=$1 AND official_code=$2 AND valid_to IS NULL`,
                [r.code_system, r.parent_code],
              )
            ).rows[0]?.id ?? null;
          const parentInBatch = okCodes.has(`${r.code_system}|${r.parent_code}`); // parents earlier in the same file were themselves scope-checked
          if (!parentInBatch && !(await inScope(q, scope, pid))) reasons.push('outside_scope');
        }
      }
      if (!reasons.length) okCodes.add(key);
    } else if (kind === 'facilities') {
      if (!r.name) reasons.push('missing_name');
      if (!FACILITY_KINDS.includes(r.kind)) reasons.push('invalid_kind');
      if (!r.official_identifier) reasons.push('missing_official_identifier');
      const hasLat = r.lat !== undefined && r.lat !== '',
        hasLng = r.lng !== undefined && r.lng !== '';
      const lat = hasLat ? Number(r.lat) : r.__geometry?.coordinates?.[1],
        lng = hasLng ? Number(r.lng) : r.__geometry?.coordinates?.[0];
      if (lat === undefined || lng === undefined) {
        // No published coordinates: keep as an ADDRESS-ONLY record (never geocoded here). It cannot become 'verified' without a verified point.
        if (!r.official_address) reasons.push('missing_coordinates_and_address');
      } else validateCoordinates(lat, lng).forEach(i => reasons.push(i.code));
      if (
        r.registered_capacity !== undefined &&
        r.registered_capacity !== '' &&
        !(Number.isInteger(Number(r.registered_capacity)) && Number(r.registered_capacity) >= 0)
      )
        reasons.push('invalid_registered_capacity');
      if (scope !== null) {
        const aid = r.area_code
          ? ((
              await q.query(
                `SELECT id FROM admin_areas WHERE code_system='LGD' AND official_code=$1 AND valid_to IS NULL`,
                [r.area_code],
              )
            ).rows[0]?.id ?? null)
          : null;
        if (!(await inScope(q, scope, aid)))
          reasons.push(aid ? 'outside_scope' : 'area_required_for_scoped_import');
      }
      const key = r.official_identifier;
      if (key && seen.has(key)) reasons.push('duplicate_in_file');
      if (key) seen.add(key);
      if (key && !reasons.length) {
        const ex = await q.query('SELECT 1 FROM facilities WHERE source_id=$1 AND official_identifier=$2', [
          sourceId,
          key,
        ]);
        if (ex.rowCount) reasons.push('duplicate_existing');
      }
      r.__lat = lat ?? null;
      r.__lng = lng ?? null;
    } else {
      const d = defs.find((x: any) => x.record_type === r?.type);
      if (!d) reasons.push('no_dataset_definition_for_type');
      else {
        const v = validateObservation(r, { now, bounds: d.value_bounds });
        if (!v.ok) reasons.push(...errorsOf(v.issues).map(i => i.code));
        else ((r.__norm = v.normalized), (r.__def = d));
      }
    }
    out.push({ index, ok: reasons.length === 0, reasons, data: r });
  }
  return out;
}

export interface Preview {
  batchId: string;
  contentHash: string;
  total: number;
  valid: number;
  invalid: number;
  duplicates: number;
  sample: { index: number; reasons: string[] }[];
  message: string;
}

const hashOf = (b: Buffer) => createHash('sha256').update(b).digest('hex');

export async function previewImport(
  db: Db,
  a: {
    kind: ImportKind;
    format: ImportFormat;
    content: Buffer;
    sourceId: string;
    filename?: string;
    datasetVersion?: string;
    userId: string;
    scopeAreaId?: string | null;
    now?: Date;
  },
): Promise<Preview> {
  const rows = parseRows(a.kind, a.format, a.content);
  return db.withContext({ kind: 'service' }, async q => {
    if (!(await q.query('SELECT 1 FROM data_sources WHERE id=$1', [a.sourceId])).rowCount)
      throw new ImportError('unknown_source', 'source not registered');
    const scope = a.scopeAreaId ?? null;
    if (scope && !(await q.query('SELECT 1 FROM admin_areas WHERE id=$1', [scope])).rowCount)
      throw new ImportError('unknown_scope', 'scope area not found');
    const v = await validateRows(q, a.kind, rows, a.sourceId, a.now ?? new Date(), scope);
    const valid = v.filter(x => x.ok).length,
      dups = v.filter(x => x.reasons.some(r => r.startsWith('duplicate'))).length;
    const hash = hashOf(a.content);
    const b = await q.query(
      `INSERT INTO import_batches (source_id, kind, format, filename, content_hash, size_bytes, dataset_version, status, created_by, summary, scope_area_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'previewed',$8,$9,$10) ON CONFLICT (source_id, kind, content_hash, status) DO UPDATE SET summary = EXCLUDED.summary, scope_area_id = EXCLUDED.scope_area_id RETURNING id`,
      [
        a.sourceId,
        a.kind,
        a.format,
        a.filename?.slice(0, 200) ?? null,
        hash,
        a.content.length,
        a.datasetVersion ?? null,
        a.userId,
        JSON.stringify({ total: v.length, valid, invalid: v.length - valid, duplicates: dups }),
        scope,
      ],
    );
    await auditIn(q, {
      actorId: a.userId,
      action: 'import.previewed',
      targetType: 'import_batch',
      targetId: b.rows[0].id,
      outcome: 'success',
      meta: { kind: a.kind, total: v.length, valid },
    });
    return {
      batchId: b.rows[0].id,
      contentHash: hash,
      total: v.length,
      valid,
      invalid: v.length - valid,
      duplicates: dups,
      sample: v
        .filter(x => !x.ok)
        .slice(0, 20)
        .map(x => ({ index: x.index, reasons: x.reasons })),
      message:
        'Dry run only. Nothing was written to operational tables. Commit by re-sending the identical file.',
    };
  });
}

export async function commitImport(
  db: Db,
  a: { batchId: string; content: Buffer; userId: string; now?: Date },
): Promise<{ imported: number; quarantined: number }> {
  return db.withContext({ kind: 'service' }, async q => {
    const b = (await q.query('SELECT * FROM import_batches WHERE id = $1 FOR UPDATE', [a.batchId])).rows[0];
    if (!b) throw new ImportError('unknown_batch', 'batch not found');
    if (b.status !== 'previewed') throw new ImportError('batch_not_previewable', `batch is ${b.status}`);
    if (hashOf(a.content) !== b.content_hash)
      throw new ImportError('content_changed', 'file differs from the previewed file');
    const rows = parseRows(b.kind, b.format, a.content),
      now = a.now ?? new Date();
    const v = await validateRows(q, b.kind, rows, b.source_id, now, b.scope_area_id ?? null);
    const src = (await q.query('SELECT * FROM data_sources WHERE id=$1', [b.source_id]))
      .rows[0] as SourceConfig;
    let imported = 0,
      quarantined = 0;
    const codeToId = new Map<string, string>();
    for (const r of v) {
      if (!r.ok) {
        if (r.reasons.every(x => x.startsWith('duplicate'))) continue; // duplicates are skipped, not quarantined
        quarantined++;
        await q.query(
          'INSERT INTO ingest_quarantine (source_id, record_type, raw_payload, reason_codes, content_hash) VALUES ($1,$2,$3,$4,$5)',
          [
            b.source_id,
            b.kind,
            JSON.stringify({ ...r.data, __geometry: undefined, __def: undefined, __norm: undefined }),
            r.reasons.slice(0, 10),
            b.content_hash,
          ],
        );
        continue;
      }
      const d = r.data;
      if (b.kind === 'admin_boundaries') {
        const g =
          d.__geometry.type === 'Polygon'
            ? { type: 'MultiPolygon', coordinates: [d.__geometry.coordinates] }
            : d.__geometry;
        const parent = d.parent_code
          ? (codeToId.get(`${d.code_system}|${d.parent_code}`) ??
            (
              await q.query(
                `SELECT id FROM admin_areas WHERE code_system=$1 AND official_code=$2 AND valid_to IS NULL`,
                [d.code_system, d.parent_code],
              )
            ).rows[0]?.id)
          : null;
        if (d.level !== 'state' && !parent) {
          quarantined++;
          await q.query(
            'INSERT INTO ingest_quarantine (source_id, record_type, raw_payload, reason_codes, content_hash) VALUES ($1,$2,$3,$4,$5)',
            [
              b.source_id,
              b.kind,
              JSON.stringify({ name: d.name, official_code: d.official_code }),
              ['parent_not_found'],
              b.content_hash,
            ],
          );
          continue;
        }
        const ins = await q.query(
          `INSERT INTO admin_areas (level, parent_id, code_system, official_code, name, name_local, geom, verification, source_id, valid_from, boundary_version, source_crs, transformation_note, import_batch_id)
           VALUES ($1,$2,$3,$4,$5,$6,ST_SetSRID(ST_GeomFromGeoJSON($7),4326),'unverified',$8,$9,$10,'EPSG:4326','none (geometry stored exactly as supplied; no repair, simplification or reprojection)',$11) RETURNING id`,
          [
            d.level,
            parent,
            d.code_system,
            d.official_code,
            d.name,
            d.name_local || null,
            JSON.stringify(g),
            b.source_id,
            d.valid_from || null,
            b.dataset_version,
            b.id,
          ],
        );
        codeToId.set(`${d.code_system}|${d.official_code}`, ins.rows[0].id);
      } else if (b.kind === 'facilities') {
        const area = d.area_code
          ? (
              await q.query(
                `SELECT id FROM admin_areas WHERE code_system='LGD' AND official_code=$1 AND valid_to IS NULL`,
                [d.area_code],
              )
            ).rows[0]?.id
          : null;
        // Live availability fields (capacity_total/available, beds) are never taken from a file; a published "registered capacity" is kept separately.
        const regCap =
          d.registered_capacity !== undefined && d.registered_capacity !== ''
            ? Number(d.registered_capacity)
            : null;
        const attrs: Record<string, string> = {};
        for (const k of ['source_zone', 'source_ward', 'source_serial'])
          if (d[k] !== undefined && d[k] !== '') attrs[k] = String(d[k]);
        await q.query(
          `INSERT INTO facilities (kind, name, area_id, location, source_id, original_record_id, official_identifier, official_address, designation, designation_reference, contact_phone, verification, import_batch_id, classification, registered_capacity, registered_capacity_note, source_attributes)
           VALUES ($1,$2,$3, CASE WHEN $4::float8 IS NULL THEN NULL ELSE ST_SetSRID(ST_MakePoint($4,$5),4326) END,$6,$7,$7,$8,$9,$10,$11,'unverified',$12,$13,$14,$15,$16)`,
          [
            d.kind,
            d.name,
            area ?? null,
            d.__lng,
            d.__lat,
            b.source_id,
            d.official_identifier,
            d.official_address || null,
            d.designation || null,
            d.designation_reference || null,
            d.phone || null,
            b.id,
            src.classification,
            regCap,
            regCap === null ? null : 'Capacity as published by the source. It is NOT live availability.',
            JSON.stringify(attrs),
          ],
        );
      } else {
        const out = await storeObservation(
          q,
          src,
          d.__def,
          null as unknown as string,
          d.__norm,
          hashOf(Buffer.from(JSON.stringify(d.__norm))),
          now,
          b.id,
        );
        if (out === 'duplicate') continue;
      }
      imported++;
    }
    await q.query(
      `UPDATE import_batches SET status='committed', committed_at=now(), summary = summary || $2::jsonb WHERE id = $1`,
      [b.id, JSON.stringify({ imported, quarantined })],
    );
    await auditIn(q, {
      actorId: a.userId,
      action: 'import.committed',
      targetType: 'import_batch',
      targetId: b.id,
      outcome: 'success',
      meta: { kind: b.kind, imported, quarantined },
    });
    return { imported, quarantined };
  });
}

/** Safe correction: nothing is deleted. Imported rows leave the public views (quarantined) and boundaries are closed out. */
export async function rollbackImport(
  db: Db,
  a: { batchId: string; userId: string },
): Promise<{ withdrawn: number }> {
  return db.withContext({ kind: 'service' }, async q => {
    const b = (await q.query('SELECT * FROM import_batches WHERE id = $1 FOR UPDATE', [a.batchId])).rows[0];
    if (!b || b.status !== 'committed')
      throw new ImportError('batch_not_committed', 'only a committed batch can be rolled back');
    let n = 0;
    n +=
      (
        await q.query(
          `UPDATE data_records SET verification='quarantined', quality_flags = array_append(quality_flags,'import_rolled_back') WHERE import_batch_id=$1`,
          [b.id],
        )
      ).rowCount ?? 0;
    n +=
      (await q.query(`UPDATE facilities SET verification='quarantined' WHERE import_batch_id=$1`, [b.id]))
        .rowCount ?? 0;
    n +=
      (
        await q.query(
          `UPDATE admin_areas SET verification='quarantined', valid_to = current_date WHERE import_batch_id=$1`,
          [b.id],
        )
      ).rowCount ?? 0;
    await q.query(
      `UPDATE import_batches SET status='rolled_back', rolled_back_at=now(), rolled_back_by=$2 WHERE id=$1`,
      [b.id, a.userId],
    );
    await auditIn(q, {
      actorId: a.userId,
      action: 'import.rolled_back',
      targetType: 'import_batch',
      targetId: b.id,
      outcome: 'success',
      meta: { withdrawn: n },
    });
    return { withdrawn: n };
  });
}
