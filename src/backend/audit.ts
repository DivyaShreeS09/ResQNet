import type { Db, Queryable } from './db/db.js';
import { redact, log } from './logger.js';

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  outcome: 'success' | 'denied' | 'failure';
  requestId?: string;
  meta?: Record<string, unknown>;
}

/** Writes inside the caller's transaction so a privileged change and its audit row commit together. */
export async function auditIn(q: Queryable, e: AuditEntry): Promise<void> {
  // Audit rows are written only by the service role, in the same transaction as the action being audited.
  // The request role is restored afterwards so the rest of the request keeps its own privileges and RLS.
  const prev = (await q.query('SELECT current_user AS u')).rows[0].u as string;
  await q.query("SELECT set_config('role', 'service_role', true)");
  try {
    await q.query(
      `INSERT INTO audit_log (actor_id, action, target_type, target_id, outcome, request_id, meta) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [
        e.actorId ?? null,
        e.action,
        e.targetType ?? null,
        e.targetId ?? null,
        e.outcome,
        e.requestId ?? null,
        JSON.stringify(redact(e.meta ?? {})),
      ],
    );
  } finally {
    await q.query("SELECT set_config('role', $1, true)", [prev]);
  }
}

export interface Audit {
  record(e: AuditEntry): Promise<void>;
}

/** Standalone audit for events with no accompanying data change (denials, rejected tokens). Never throws. */
export function createAudit(db: Db): Audit {
  let lastRejectLog = 0;
  return {
    async record(e) {
      // Token-rejection events can be attacker-driven: throttle them to protect the table.
      if (e.action === 'auth.token_rejected') {
        const now = Date.now();
        if (now - lastRejectLog < 10_000) return;
        lastRejectLog = now;
      }
      try {
        await db.withContext({ kind: 'service' }, q => auditIn(q, e));
      } catch (err) {
        log.error('audit_write_failed', { action: e.action, error: (err as Error).message });
      }
    },
  };
}
