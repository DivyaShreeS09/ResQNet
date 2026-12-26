import express, { type Express, type Request, type RequestHandler } from 'express';
import helmet from 'helmet';
import cors from 'cors';
import { rateLimit, type Store } from 'express-rate-limit';
import { PgRateLimitStore } from './rateLimit.js';
import type { AppConfig } from './config.js';
import { createDb, type Db } from './db.js';
import { createAudit, type Audit } from './audit.js';
import { createVerifier, type TokenVerifier, authenticate, requestContext, holdsPermission } from './auth.js';
import { errorHandler, HttpError, notFoundHandler } from './errors.js';
import { createEventHub } from './services/events.js';
import { createAiProvider, type AiProvider } from './services/ai.js';
import { createOsrmProvider, type RoutingProvider, createStreets } from './services/routing.js';
import { createLocalRoads } from './services/roadGraph.js';
import { defaultProviders, type ProviderRegistry } from './services/notifications.js';
import type { Deps } from './routes/shared.js';
import { incidentRoutes } from './routes/incidents.js';
import { recoveryRoutes } from './routes/recovery.js';
import { publicRoutes } from './routes/public.js';
import { meRoutes } from './routes/me.js';
import { adminRoutes } from './routes/admin.js';
import { reportRoutes } from './routes/reports.js';
import { opsRoutes } from './routes/ops.js';
import { dataPublicRoutes, dataAdminRoutes } from './routes/data.js';
import { basemapRoutes, intelRoutes } from './routes/intel.js';
import { analysisRoutes } from './routes/analysis.js';
import { placeRoutes } from './routes/places.js';
import { openRoutes } from './routes/open.js';
import { hydrologyRoutes } from './routes/hydrology.js';
import { demoRoutes } from './routes/demo.js';
import { aiRoutes, routingRoutes, simulationRoutes, eventRoutes } from './routes/services.js';

export interface Overrides {
  db?: Db;
  ingestDb?: Db;
  verifier?: TokenVerifier;
  ai?: AiProvider | null;
  routing?: RoutingProvider | null;
  providers?: ProviderRegistry;
  now?: () => Date;
  photoDayBytes?: number;
  openFetch?: typeof fetch;
  limits?: Partial<
    Record<
      'global' | 'reports' | 'track' | 'staff' | 'routing' | 'ai' | 'admin' | 'imagery' | 'tiles',
      { windowMs: number; max: number }
    >
  >;
}

const DEFAULT_LIMITS = {
  global: { windowMs: 60_000, max: 600 },
  reports: { windowMs: 10 * 60_000, max: 30 },
  track: { windowMs: 10 * 60_000, max: 60 }, // following a report never uses up the allowance for sending one
  staff: { windowMs: 60_000, max: 240 }, // per signed-in person, so an office behind one address cannot block itself or the public
  routing: { windowMs: 60_000, max: 30 },
  ai: { windowMs: 60_000, max: 10 },
  tiles: { windowMs: 60_000, max: 3000 },
  imagery: { windowMs: 60_000, max: 30 }, // each one reads parts of large satellite files
  admin: { windowMs: 60_000, max: 60 },
};

/** Limit responses are explicit and carry retry guidance: a throttled report is never silently dropped. */
function limiter(
  cfg: { windowMs: number; max: number },
  what: string,
  hint?: string,
  store?: Store,
  perPerson = false,
): RequestHandler {
  return rateLimit({
    ...(store ? { store } : {}),
    ...(perPerson ? { keyGenerator: (req: Request) => req.principal!.id } : {}),
    windowMs: cfg.windowMs,
    limit: cfg.max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (_req, res, _next, opts) => {
      const retry = Math.ceil(opts.windowMs / 1000);
      res.setHeader('Retry-After', String(retry));
      res.status(429).json({
        success: false,
        error: {
          code: 'rate_limited',
          message: `Too many ${what} requests. ${hint ?? ''}`.trim(),
          retryAfterSeconds: retry,
        },
      });
    },
  });
}

export function createApp(config: AppConfig, o: Overrides = {}): { app: Express; deps: Deps } {
  const db = o.db ?? createDb(config.databaseUrl);
  const audit: Audit = createAudit(db);
  const hub = createEventHub(db);
  const verifier = o.verifier ?? createVerifier(config.auth, { allowAnonymous: config.demo });
  const ai = o.ai !== undefined ? o.ai : createAiProvider(config.ai);
  const routing =
    o.routing !== undefined
      ? o.routing
      : config.routing.valhallaUrl
        ? createStreets(config.routing.valhallaUrl, process.env.BASEMAP_DIR ? createLocalRoads() : null)
        : config.routing.osrmUrl
          ? createOsrmProvider(config.routing.osrmUrl)
          : process.env.BASEMAP_DIR
            ? createLocalRoads()
            : null;
  const providers =
    o.providers ??
    defaultProviders(n => {
      void hub.publish({
        type: 'notification.published',
        audience: 'scoped',
        permission: 'notifications.read',
        areaId: n.areaId,
        data: { id: n.id, title: n.title },
      });
    });
  const ingestDb = o.ingestDb ?? createDb(config.ingestDatabaseUrl);
  const deps: Deps = {
    config,
    db,
    ingestDb,
    audit,
    hub,
    ai,
    routing,
    providers,
    now: o.now ?? (() => new Date()),
    openFetch: o.openFetch,
    photoDayBytes: o.photoDayBytes,
  };
  const L = { ...DEFAULT_LIMITS, ...o.limits };

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(requestContext);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: [
            "'self'",
            'data:',
            'blob:',
            'https://tile.openstreetmap.org',
            'https://*.tile.openstreetmap.org',
          ],
          connectSrc: [
            "'self'",
            'https://api.open-meteo.com',
            ...(config.auth.publicUrl ? [new URL(config.auth.publicUrl).origin] : []),
          ],
          objectSrc: ["'none'"],
          upgradeInsecureRequests: config.env === 'production' ? [] : null,
          frameAncestors: ["'none'"],
          baseUri: ["'self'"],
          formAction: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  if (config.corsAllowedOrigins.length)
    app.use(
      cors({
        origin: config.corsAllowedOrigins,
        methods: ['GET', 'POST', 'PATCH'],
        allowedHeaders: ['Authorization', 'Content-Type', 'X-Tracking-Code'],
        maxAge: 600,
      }),
    );
  if (config.demo)
    app.use((_req, res, next) => {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      next();
    }); // nobody should find a demonstration while searching for help
  app.use(express.json({ limit: '32kb' })); // photos use their own raw-body route (routes/reports.ts)
  const lim = (
    cfg: { windowMs: number; max: number },
    what: string,
    hint?: string,
    id = what,
    failClosed = false,
    perPerson = false,
  ) =>
    limiter(
      cfg,
      what,
      hint,
      config.rateLimitStore === 'postgres' ? new PgRateLimitStore(db, id, failClosed) : undefined,
      perPerson,
    );
  // Map pieces have their own, larger allowance: moving a map asks for dozens at once and must not use up the one for reports.
  const tiles = /^\/(basemap\/tiles|open\/satellite\/tile)\//,
    global = lim(L.global, 'API'),
    pieces = lim(L.tiles, 'map', undefined, 'tiles');
  // The host asks for /health to decide whether this server lives, so it must not wait for the database that counts requests.
  app.use('/api', (req, res, next) =>
    req.path === '/health'
      ? next()
      : (req.method === 'GET' && tiles.test(req.path) ? pieces : global)(req, res, next),
  );

  const authn = authenticate({ db, verifier, audit });
  app.use('/api', publicRoutes(deps));
  app.use('/api', dataPublicRoutes(deps));
  app.use('/api/open', openRoutes(deps, lim(L.imagery, 'satellite', 'Retry shortly.')));
  app.use('/api/places', placeRoutes(deps));
  app.use('/api', basemapRoutes(config.mapsDir, config.mapsUrl));
  if (config.demo) {
    app.use('/api/demo', authn, demoRoutes(deps));
    // Visitors may look at the administration pages, but one visitor must not change another's access.
    app.use('/api/admin', (req, _res, next) =>
      next(
        req.method === 'GET'
          ? undefined
          : new HttpError(
              403,
              'demo_read_only',
              'Administration can only be looked at in this demonstration.',
            ),
      ),
    );
  }
  app.use('/api/me', authn, meRoutes(deps));
  app.use(
    '/api/admin/data',
    lim(L.admin, 'admin', undefined, 'admin-data', true),
    authn,
    dataAdminRoutes(deps),
  );
  app.use(
    '/api/validation/hydrology',
    lim(L.admin, 'admin', undefined, 'validation-hydrology', true),
    authn,
    hydrologyRoutes(deps),
  );
  app.use('/api/intel', authn, intelRoutes(deps));
  app.use('/api/admin', lim(L.admin, 'admin', undefined, 'admin', true), authn, adminRoutes(deps));
  // Sign-in is checked first so the right allowance applies. Forged tokens are still held back by the per-address limit above.
  const intake = lim(
      L.reports,
      'report',
      'Your report was NOT submitted. If anyone is in danger call 112, or retry after the delay.',
    ),
    track = lim(L.track, 'status', 'Your report is still stored. Retry shortly.', 'report-track'),
    staff = lim(L.staff, 'staff', 'Retry shortly.', 'staff', false, true);
  app.use(
    '/api/reports',
    authn,
    (req, res, next) =>
      (req.principal && holdsPermission(req.principal, 'reports.read')
        ? staff
        : ['/track', '/withdraw-details'].includes(req.path)
          ? track
          : intake)(req, res, next),
    reportRoutes(deps),
  );
  app.use(
    '/api/incidents',
    authn,
    (req, res, next) => (req.principal ? staff(req, res, next) : next()),
    incidentRoutes(deps),
  );
  app.use(
    '/api/recovery',
    authn,
    (req, res, next) => (req.principal ? staff(req, res, next) : next()),
    recoveryRoutes(deps),
  );
  const ops = opsRoutes(deps);
  app.use('/api/facility-admin', authn, ops.facilities);
  app.use('/api/resources', authn, ops.resources);
  app.use('/api/notifications', authn, ops.notifications);
  app.use(
    '/api/routing',
    lim(L.routing, 'routing', 'Retry shortly, or follow official instructions.'),
    routingRoutes(deps),
  );
  app.use('/api/ai', lim(L.ai, 'AI'), authn, aiRoutes(deps));
  app.use('/api/analysis', lim(L.ai, 'analysis'), authn, analysisRoutes(deps));
  app.use('/api/simulation', authn, simulationRoutes(deps));
  app.use('/api/events', eventRoutes(deps, authn));

  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  return { app, deps };
}
