import type { Db } from '../db/db.js';
import { runSource } from './pipeline.js';
import { log } from '../logger.js';

/**
 * In-process scheduler (single instance). It only polls sources that are enabled in the registry, and runSource itself enforces
 * the per-source interval and exponential backoff, so a tight tick cannot cause a request storm. Disabled unless explicitly started.
 */
export function startScheduler(db: Db, tickMs = 60_000): () => void {
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      const ids = await db.withContext({ kind: 'worker' }, async q =>
        (await q.query('SELECT id FROM data_sources WHERE enabled = true')).rows.map(r => r.id as string),
      );
      for (const id of ids) {
        const r = await runSource(db, id, { trigger: 'scheduled' });
        if (r.errorClass && r.errorClass !== 'rate_limited')
          log.warn('scheduled_ingest', { sourceId: id, status: r.status, class: r.errorClass });
      }
    } catch (e) {
      log.error('scheduler_tick_failed', { error: (e as Error).message });
    } finally {
      busy = false;
    }
  };
  const t = setInterval(() => void tick(), tickMs);
  t.unref();
  return () => clearInterval(t);
}
