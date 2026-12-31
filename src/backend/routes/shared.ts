import type { Request } from 'express';
import { z } from 'zod';
import type { Db, DbContext } from '../db.js';
import type { Audit } from '../audit.js';
import type { AppConfig } from '../config.js';
import type { EventHub } from '../services/events.js';
import type { AiProvider } from '../services/ai.js';
import type { RoutingProvider } from '../services/routing.js';
import type { ProviderRegistry } from '../services/notifications.js';
import { unauthenticated, HttpError } from '../errors.js';

export interface Deps {
  config: AppConfig;
  db: Db;
  ingestDb: Db; // least-privilege ingestion role (or an unavailable stub)
  audit: Audit;
  hub: EventHub;
  ai: AiProvider | null;
  routing: RoutingProvider | null;
  providers: ProviderRegistry;
  now: () => Date;
  photoDayBytes?: number; // tests use a small one
  openFetch?: typeof fetch; // tests pass a stand-in, so they never reach the network
  open?: {
    src: import('../open/sources.js').OpenSources;
    cache: import('../open/cache.js').OpenCache;
    probe: () => Promise<void>;
  } | null; // set by openRoutes; null when switched off
}

export const userCtx = (req: Request): DbContext => {
  if (!req.principal) throw unauthenticated();
  return { kind: 'user', userId: req.principal.id, claims: req.principal.claims };
};
const callerCtx = (req: Request): DbContext => (req.principal ? userCtx(req) : { kind: 'anon' });

export const uuid = z.string().uuid();
export const idParam = (req: Request, name = 'id'): string => {
  const p = uuid.safeParse(req.params[name]);
  if (!p.success) throw new HttpError(400, 'invalid_id', 'Malformed identifier');
  return p.data;
};
export const lat = z.number().min(6).max(37.5);
export const lng = z.number().min(68).max(97.5);
export const phone = z.string().regex(/^\+?[0-9][0-9 \-]{6,18}$/, 'invalid phone number');

export const clampInt = (v: unknown, def: number, min: number, max: number) => {
  const n = Number.parseInt(String(v ?? ''), 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : def;
};
