import type { Db } from '../db/db.js';

/** What a public demonstration database must not hold: gauge readings, and records from a source that has not cleared publication. The names are for the operator's log only. */
export async function heldBack(db: Db): Promise<string[]> {
  return db.withContext({ kind: 'service' }, async q => {
    const found: string[] = [];
    if ((await q.query('SELECT 1 FROM hydro_observations LIMIT 1')).rowCount)
      found.push('government gauge readings');
    if (
      (
        await q.query(
          `SELECT 1 FROM facilities f JOIN data_sources s ON s.id=f.source_id WHERE s.licence NOT IN ('open_licence_confirmed','permission_granted') LIMIT 1`,
        )
      ).rowCount
    )
      found.push('relief centres from a source without permission');
    if (
      (
        await q.query(
          `SELECT 1 FROM data_records WHERE licence NOT IN ('open_licence_confirmed','permission_granted') LIMIT 1`,
        )
      ).rowCount
    )
      found.push('records without an open licence');
    if (
      (
        await q.query(
          `SELECT 1 FROM hazard_records h JOIN data_sources s ON s.id=h.source_id WHERE s.organisation !~ '^(NASA|NOAA|United States Geological Survey)' LIMIT 1`,
        )
      ).rowCount
    )
      found.push('hazard records from a source without an open licence');
    return found;
  });
}
