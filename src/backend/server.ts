import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { log } from './logger.js';
import { heldBack } from './services/publicGuard.js';
import { setDefaultAutoSelectFamilyAttemptTimeout } from 'node:net';
import { recordForecasts } from './open/record.js';
import { resetDemo } from './routes/demo.js';

// Node gives each address 250 ms to connect. From Singapore to the United States a connection takes about that long, so good sources looked dead.
setDefaultAutoSelectFamilyAttemptTimeout(5000);

async function main() {
  const config = loadConfig();
  const { app, deps } = createApp(config);
  if (config.demo) {
    const bad = await heldBack(deps.db);
    if (bad.length) throw new Error(`DEMO_MODE refuses this database. It holds: ${bad.join(', ')}`);
  }

  if (config.demo) {
    // A free host sleeps when nobody visits, so every start begins with fresh records; a busy server waits for a quiet half hour.
    const reset = (evenIfBusy: boolean) =>
      resetDemo(deps, evenIfBusy)
        .then(done => done && log.info('demo_records_reset', {}))
        .catch(e => log.error('demo_reset_failed', { error: (e as Error).message }));
    await reset(true);
    setInterval(() => void reset(false), 60 * 60_000).unref();
  }

  if (config.env === 'production' || process.env.SERVE_DIST === 'true') {
    // prebuilt bundle (Docker); otherwise Vite dev middleware
    const dist = path.join(process.cwd(), 'dist');
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(path.join(dist, 'index.html')));
  } else {
    const { createServer } = await import('vite');
    const vite = await createServer({ server: { middlewareMode: true }, appType: 'spa' });
    app.use(vite.middlewares);
  }

  let stopScheduler = () => {};
  if (process.env.INGEST_WORKER_ENABLED === 'true') {
    if (!config.ingestDatabaseUrl)
      log.warn('ingest_worker_not_started', { reason: 'INGEST_DATABASE_URL not set' });
    else {
      const { startScheduler } = await import('./ingest/pipeline.js');
      stopScheduler = startScheduler(deps.ingestDb);
      log.info('ingest_worker_started', {});
    }
  }

  const server = app.listen(config.port, process.env.HOST ?? '::', () =>
    log.info('server_listening', {
      port: config.port,
      env: config.env,
      ai: deps.ai?.name ?? 'none',
      routing: Boolean(deps.routing),
    }),
  );
  // Longer than the proxies in front keep a connection: with Node's 5 s they can send a request into one just closed (502).
  server.keepAliveTimeout = 120_000;
  server.headersTimeout = 125_000;
  /** Keeps the shared open data fresh, one source after another, so pages open at once and still have a copy when a source is down. */
  const refresh = async () => {
    const o = deps.open?.src;
    if (!o) return;
    for (const f of [
      () => o.local(13.0827, 80.2707), // reads the whole state once, so that every other place is answered from the kept copy
      () => o.observed(13.0827, 80.2707),
      o.state,
      () => o.weather(13.0827, 80.2707),
      o.rivers,
      o.sea,
      o.quakes,
      o.alerts,
      o.fires,
      () => o.air(13.0827, 80.2707),
      () => o.normal(13.0827, 80.2707),
      () => o.soil(13.0827, 80.2707),
      () => deps.open!.probe(),
    ])
      await f().catch(() => undefined);
    await recordForecasts(deps.db, o, deps.now()).then(
      n => n && log.info('forecasts_recorded', { n }),
      e => log.warn('forecasts_not_recorded', { why: (e as Error).message }),
    );
    await deps.open!.cache.prune();
  };
  void deps.ai?.warm?.();
  if (deps.open) void refresh();
  const again = deps.open ? setInterval(() => void refresh(), 30 * 60_000) : null;
  again?.unref();
  const shutdown = () => {
    if (again) clearInterval(again);
    stopScheduler();
    deps.hub.closeAll();
    server.close(() => {
      void deps.db.close().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
main().catch(e => {
  log.error('startup_failed', { error: (e as Error).message });
  process.exit(1);
});
