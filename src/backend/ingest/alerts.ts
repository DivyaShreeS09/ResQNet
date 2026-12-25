import type { Queryable } from '../db/db.js';
import type { CapAlert, CapInfo } from './cap.js';
import { stableHash } from './quality.js';

export interface SourceRow {
  id: string;
  licence: string;
  is_synthetic: boolean;
}
export type AlertOutcome = 'inserted' | 'duplicate' | 'conflict_quarantined';

/** Chooses one <info>: prefer English, never translate, and flag that other languages were not stored. */
export function pickInfo(infos: CapInfo[]): { info: CapInfo | null; flags: string[] } {
  if (!infos.length) return { info: null, flags: ['no_info_block'] };
  const en = infos.find(i => /^en/i.test(i.language ?? ''));
  const info = en ?? infos[0];
  return { info, flags: infos.length > 1 ? ['additional_info_blocks_not_stored'] : [] };
}

export async function storeAlert(
  q: Queryable,
  src: SourceRow,
  cap: CapAlert,
  ctx: { runId: string; sourceUrl?: string | null },
): Promise<AlertOutcome> {
  const { info, flags } = pickInfo(cap.infos);
  const hash = stableHash(cap);
  const ex = await q.query(
    'SELECT id, content_hash FROM official_alerts WHERE source_id = $1 AND identifier = $2',
    [src.id, cap.identifier],
  );
  if (ex.rowCount) {
    if (ex.rows[0].content_hash === hash) {
      await q.query('UPDATE official_alerts SET last_seen_at = now() WHERE id = $1', [ex.rows[0].id]);
      return 'duplicate';
    }
    // A CAP identifier must be unique; the same identifier with different content is preserved as-is and the new copy is quarantined.
    await q.query(
      'INSERT INTO ingest_quarantine (source_id, record_type, raw_payload, reason_codes, run_id, content_hash) VALUES ($1,$2,$3,$4,$5,$6)',
      [
        src.id,
        'official_alert',
        JSON.stringify(cap),
        ['identifier_reused_with_different_content'],
        ctx.runId,
        hash,
      ],
    );
    return 'conflict_quarantined';
  }
  const areas = info?.areas ?? [];
  const geocodes = areas.flatMap(a => a.geocodes);
  const rings = areas.flatMap(a => a.polygons);
  const ids = new Set<string>();
  for (const g of geocodes) {
    const r = await q.query(
      `SELECT id FROM admin_areas WHERE code_system = 'LGD' AND official_code = $1 AND valid_to IS NULL AND verification = 'verified'`,
      [g.value],
    );
    // The LGD district code namespace is only trusted when the geocode names it as such.
    if (/^LGD/i.test(g.system) && r.rowCount) r.rows.forEach(x => ids.add(x.id));
    else flags.push('geocode_unresolved');
  }
  let polyJson: string | null = null;
  if (rings.length) {
    polyJson = JSON.stringify({ type: 'MultiPolygon', coordinates: rings.map(r => [r]) });
    const valid = await q.query(`SELECT ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON($1),4326)) AS v`, [
      polyJson,
    ]);
    if (!valid.rows[0].v) {
      polyJson = null;
      flags.push('invalid_polygon_not_repaired');
    } // official geometry is never silently "fixed"
  }
  if (!cap.infos.every(i => i.expires)) flags.push('expiry_missing');
  const ins = await q.query(
    `INSERT INTO official_alerts (source_id, run_id, identifier, sender, sent_at, status, msg_type, scope, language, category, event, urgency, severity, certainty,
        effective_at, onset_at, expires_at, headline, description, instruction, area_desc, geocodes, polygon, polygon_url, area_ids, refs, content_hash, source_url,
        licence, quality_flags, is_synthetic)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,
        CASE WHEN $23::text IS NULL THEN NULL ELSE ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON($23),4326)) END,$24,$25,$26,$27,$28,$29,$30,$31) RETURNING id`,
    [
      src.id,
      ctx.runId,
      cap.identifier,
      cap.sender,
      cap.sentAt,
      cap.status,
      cap.msgType,
      cap.scope,
      info?.language ?? null,
      info?.category ?? null,
      info?.event ?? null,
      info?.urgency ?? null,
      info?.severity ?? null,
      info?.certainty ?? null,
      info?.effective ?? null,
      info?.onset ?? null,
      info?.expires ?? null,
      info?.headline ?? null,
      info?.description ?? null,
      info?.instruction ?? null,
      areas
        .map(a => a.desc)
        .filter(Boolean)
        .join('; ') || null,
      JSON.stringify(geocodes),
      polyJson,
      info?.polygonUrl ?? null,
      [...ids],
      JSON.stringify(cap.references),
      hash,
      ctx.sourceUrl ?? null,
      src.licence,
      [...new Set(flags)],
      src.is_synthetic,
    ],
  );
  const id = ins.rows[0].id as string;
  // Lifecycle. A later message supersedes (update) or cancels (cancel) the alerts it references.
  if (cap.references.length && (cap.msgType === 'update' || cap.msgType === 'cancel')) {
    const col = cap.msgType === 'cancel' ? 'cancelled_by' : 'superseded_by';
    for (const r of cap.references)
      await q.query(
        `UPDATE official_alerts SET ${col} = $1 WHERE source_id = $2 AND identifier = $3 AND sender = $4 AND id <> $1 AND sent_at <= $5`,
        [id, src.id, r.identifier, r.sender, cap.sentAt],
      );
  }
  // Out-of-order arrival: the referenced alert may arrive after the message that replaced/cancelled it.
  if (cap.msgType === 'alert' || cap.msgType === 'update') {
    const later = await q.query(
      `SELECT id, msg_type FROM official_alerts WHERE source_id = $1 AND sent_at >= $2 AND id <> $3 AND msg_type IN ('update','cancel')
         AND refs @> $4::jsonb ORDER BY sent_at DESC LIMIT 1`,
      [src.id, cap.sentAt, id, JSON.stringify([{ identifier: cap.identifier }])],
    );
    if (later.rowCount)
      await q.query(
        `UPDATE official_alerts SET ${later.rows[0].msg_type === 'cancel' ? 'cancelled_by' : 'superseded_by'} = $2 WHERE id = $1`,
        [id, later.rows[0].id],
      );
  }
  return 'inserted';
}
