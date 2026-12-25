/** Loads the past events typed from the cited public pages (supabase/seed/hazard-events.json). Used by the hazard import, the public demonstration and GitHub's checks. */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

/** `needTracks`: every named cyclone must match exactly one recorded storm track. Without the track archive the event is kept and simply has no track. */
export async function seedEvents(c: pg.Client, needTracks: boolean): Promise<number> {
  const doc = JSON.parse(fs.readFileSync(path.resolve('supabase/seed/hazard-events.json'), 'utf8'));
  await c.query('BEGIN');
  try {
    for (const e of doc.events) {
      const refs = new Set(e.refs.map((r: any) => r.ref));
      for (const f of e.facts)
        if (!refs.has(f.ref)) throw new Error(`${e.slug}: fact without reference ${f.ref}`);
      let sid = null;
      if (e.cycloneName) {
        const m = await c.query(
          `SELECT DISTINCT properties->>'sid' s FROM hazard_records WHERE kind='cyclone_position' AND properties->>'name'=$1 AND (properties->>'season')::int=$2`,
          [e.cycloneName, e.season],
        );
        if (m.rowCount !== 1 && (needTracks || m.rowCount))
          throw new Error(`${e.slug}: ${m.rowCount} tracks match`);
        sid = m.rows[0]?.s ?? null;
      }
      const id = (
        await c.query(
          `INSERT INTO hazard_events (slug,name,hazards,starts_on,ends_on,dates_basis,areas,facts,uncertainty,cyclone_sid,evidence) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
        ON CONFLICT (slug) DO UPDATE SET name=EXCLUDED.name,hazards=EXCLUDED.hazards,starts_on=EXCLUDED.starts_on,ends_on=EXCLUDED.ends_on,dates_basis=EXCLUDED.dates_basis,areas=EXCLUDED.areas,facts=EXCLUDED.facts,uncertainty=EXCLUDED.uncertainty,cyclone_sid=EXCLUDED.cyclone_sid,evidence=EXCLUDED.evidence RETURNING id`,
          [
            e.slug,
            e.name,
            e.hazards,
            e.startsOn,
            e.endsOn,
            e.datesBasis,
            e.areas,
            JSON.stringify(e.facts),
            e.uncertainty,
            sid,
            JSON.stringify(e.evidence ?? {}),
          ],
        )
      ).rows[0].id;
      for (const r of e.refs)
        await c.query(
          `INSERT INTO hazard_event_references (event_id,ref,organisation,title,url,authority,excerpt,accessed_on) VALUES ($1,$2,$3,$4,$5,$6,$7,'2026-12-24') ON CONFLICT (event_id,ref) DO UPDATE SET organisation=EXCLUDED.organisation,title=EXCLUDED.title,url=EXCLUDED.url,authority=EXCLUDED.authority,excerpt=EXCLUDED.excerpt`,
          [id, r.ref, r.organisation, r.title, r.url, r.authority, r.excerpt],
        );
    }
    await c.query('COMMIT');
    return doc.events.length;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  }
}
if (process.argv[1] && /seed-events\.ts$/.test(process.argv[1])) {
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url || !['127.0.0.1', 'localhost'].includes(new URL(url).hostname)) {
    console.error('DATABASE_ADMIN_URL must name a database on this computer');
    process.exit(1);
  }
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  try {
    console.log(`events: ${await seedEvents(c, false)}`);
  } finally {
    await c.end();
  }
}
