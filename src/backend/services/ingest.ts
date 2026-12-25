import type { Db } from '../db/db.js';
import { validateRecordForIngest } from '../../shared/provenance.js';

/**
 * Single entry point for operational data. Invalid records are quarantined with reason
 * codes and never reach `data_records`.
 */
export async function ingestRecord(
  db: Db,
  raw: unknown,
  now = new Date(),
): Promise<{ stored: boolean; id?: string; reasons?: string[] }> {
  const v = validateRecordForIngest(raw, now);
  return db.withContext({ kind: 'service' }, async q => {
    if (v.ok === false) {
      const r = (raw ?? {}) as Record<string, unknown>;
      const sourceId =
        typeof r.sourceId === 'string' && /^[0-9a-f-]{36}$/i.test(r.sourceId) ? r.sourceId : null;
      await q.query(
        'INSERT INTO ingest_quarantine (source_id, record_type, raw_payload, reason_codes) VALUES ($1,$2,$3,$4)',
        [
          sourceId,
          typeof r.recordType === 'string' ? r.recordType.slice(0, 80) : null,
          JSON.stringify(raw ?? null),
          v.reasons,
        ],
      );
      return { stored: false, reasons: v.reasons };
    }
    const r = (v as { ok: true; record: import('../../shared/provenance.js').DataRecordInput }).record;
    const res = await q.query(
      `INSERT INTO data_records (source_id, source_url, original_record_id, record_type, payload, geom, area_id, geographic_coverage,
         spatial_resolution, observed_at, published_at, expires_at, schema_version, licence, missing_fields, verification)
       VALUES ($1,$2,$3,$4,$5, CASE WHEN $6::text IS NULL THEN NULL ELSE ST_SetSRID(ST_GeomFromGeoJSON($6), 4326) END,
               $7,$8,$9,$10,$11,$12,$13,$14,$15,'unverified') RETURNING id`,
      [
        r.sourceId,
        r.sourceUrl ?? null,
        r.originalRecordId ?? null,
        r.recordType,
        JSON.stringify(r.payload),
        r.geometry ? JSON.stringify(r.geometry) : null,
        r.areaId ?? null,
        r.geographicCoverage ?? null,
        r.spatialResolution ?? null,
        r.observedAt ?? null,
        r.publishedAt ?? null,
        r.expiresAt ?? null,
        r.schemaVersion,
        r.licence,
        r.missingFields,
      ],
    );
    return { stored: true, id: res.rows[0].id };
  });
}
