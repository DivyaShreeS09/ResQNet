import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import { loadConfig } from './config.js';
import { createApp } from './app.js';
import { log } from './logger.js';

async function main() {
  const config = loadConfig();
  const { app, deps } = createApp(config);

  if (config.env === 'production' || process.env.SERVE_DIST === 'true') {   // prebuilt bundle (Docker); otherwise Vite dev middleware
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
    if (!config.ingestDatabaseUrl) log.warn('ingest_worker_not_started', { reason: 'INGEST_DATABASE_URL not set' });
    else { const { startScheduler } = await import('./ingest/scheduler.js'); stopScheduler = startScheduler(deps.ingestDb); log.info('ingest_worker_started', {}); }
  }

  const server = app.listen(config.port, process.env.HOST ?? '::', () => log.info('server_listening', { port: config.port, env: config.env, ai: deps.ai?.name ?? 'none', routing: Boolean(deps.routing) }));
  const shutdown = () => { stopScheduler(); deps.hub.closeAll(); server.close(() => { void deps.db.close().finally(() => process.exit(0)); }); setTimeout(() => process.exit(1), 10_000).unref(); };
  process.on('SIGTERM', shutdown); process.on('SIGINT', shutdown);
}
main().catch(e => { log.error('startup_failed', { error: (e as Error).message }); process.exit(1); });
