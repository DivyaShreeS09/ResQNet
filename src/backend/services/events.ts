import type { Request, Response } from 'express';
import type { Principal } from '../auth/principal.js';
import type { Db } from '../db/db.js';

export interface HubEvent {
  type: string;
  data: Record<string, unknown>;
  /** Visibility. 'public' goes to everyone; 'scoped' only to principals whose jurisdiction covers areaId. */
  audience: 'public' | 'scoped';
  permission?: string;
  areaId?: string | null;
}

interface Client {
  res: Response;
  principal?: Principal;
  timer: NodeJS.Timeout;
  expiry?: NodeJS.Timeout;
}

/** Server-sent events with scoped fan-out, heartbeat, connection caps and cleanup. */
export function createEventHub(db: Db, limits = { total: 1000, perUser: 5, heartbeatMs: 25_000 }) {
  const clients = new Set<Client>();

  function remove(c: Client) {
    clearInterval(c.timer);
    if (c.expiry) clearTimeout(c.expiry);
    clients.delete(c);
  }

  function open(req: Request, res: Response, principal?: Principal): boolean {
    // Visitors can fill at most half of the places, so staff can always connect.
    if (
      clients.size >= limits.total ||
      (!principal && [...clients].filter(c => !c.principal).length >= limits.total / 2)
    ) {
      res
        .status(503)
        .set('Retry-After', '30')
        .json({
          success: false,
          error: {
            code: 'too_many_connections',
            message: 'Event stream is at capacity, retry shortly',
            retryAfterSeconds: 30,
          },
        });
      return false;
    }
    if (principal && [...clients].filter(c => c.principal?.id === principal.id).length >= limits.perUser) {
      res
        .status(429)
        .set('Retry-After', '10')
        .json({
          success: false,
          error: {
            code: 'too_many_streams',
            message: 'Too many open event streams for this account',
            retryAfterSeconds: 10,
          },
        });
      return false;
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write(
      `retry: 5000\nevent: connected\ndata: ${JSON.stringify({ at: new Date().toISOString(), scope: principal ? 'private' : 'public' })}\n\n`,
    );
    const c: Client = {
      res,
      principal,
      timer: setInterval(() => {
        try {
          res.write(': hb\n\n');
        } catch {
          remove(c);
        }
      }, limits.heartbeatMs),
    };
    if (principal) {
      // Close when the access token expires so a stream can never outlive its credential.
      const ms = Math.max(0, principal.tokenExp * 1000 - Date.now());
      c.expiry = setTimeout(() => {
        try {
          res.write(`event: auth_expired\ndata: {}\n\n`);
          res.end();
        } catch {
          /* gone */
        }
        remove(c);
      }, ms);
    }
    clients.add(c);
    req.on('close', () => remove(c));
    return true;
  }

  async function ancestors(areaId: string): Promise<Set<string>> {
    const r = await db.withContext({ kind: 'service' }, q =>
      q.query(
        `WITH RECURSIVE c(id, parent_id) AS (SELECT id, parent_id FROM admin_areas WHERE id = $1
         UNION SELECT a.id, a.parent_id FROM admin_areas a JOIN c ON a.id = c.parent_id) SELECT id FROM c`,
        [areaId],
      ),
    );
    return new Set(r.rows.map(x => x.id));
  }

  async function publish(e: HubEvent): Promise<void> {
    const payload = `event: ${e.type}\ndata: ${JSON.stringify({ ...e.data, at: new Date().toISOString() })}\n\n`;
    let chain: Set<string> | null = null;
    if (e.audience === 'scoped' && e.areaId) {
      try {
        chain = await ancestors(e.areaId);
      } catch {
        return;
      }
    }
    for (const c of [...clients]) {
      let ok = false;
      if (e.audience === 'public') ok = true;
      else if (c.principal && e.permission) {
        // Unrouted records (no area) are never pushed over streams; state-level users fetch them via the API.
        ok =
          !!e.areaId &&
          c.principal.assignments.some(
            a => a.permissions.includes(e.permission!) && chain !== null && chain.has(a.areaId ?? ''),
          );
      }
      if (!ok) continue;
      try {
        c.res.write(payload);
      } catch {
        remove(c);
      }
    }
  }

  return {
    open,
    publish,
    size: () => clients.size,
    closeAll: () => {
      for (const c of [...clients]) {
        try {
          c.res.end();
        } catch {
          /* */
        }
        remove(c);
      }
    },
  };
}
export type EventHub = ReturnType<typeof createEventHub>;
