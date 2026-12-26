import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import request from 'supertest';
import pg from 'pg';
import { API_URL, admin, buildApp } from '../helpers/env';
import { createDb } from '../../src/backend/db.js';
import { PgRateLimitStore } from '../../src/backend/rateLimit.js';

const closers: (() => Promise<void>)[] = [];
afterAll(async () => {
  for (const c of closers) await c();
});
beforeEach(async () => {
  await admin(c => c.query('TRUNCATE rate_limit_hits'));
});
const inst = async (max: number, store = 'postgres') => {
  const x = await buildApp({ limits: { global: { windowMs: 60_000, max } } }, { RATE_LIMIT_STORE: store });
  closers.push(x.close);
  return x.app;
};

describe('shared (Postgres) rate-limit store', () => {
  it('counts requests across two app instances and answers with explicit retry guidance', async () => {
    const a = await inst(3),
      b = await inst(3);
    expect((await request(a).get('/api/config/public')).status).toBe(200);
    expect((await request(b).get('/api/config/public')).status).toBe(200);
    expect((await request(a).get('/api/config/public')).status).toBe(200);
    const r = await request(b).get('/api/config/public');
    expect(r.status).toBe(429);
    expect(r.headers['retry-after']).toBeDefined();
    expect(r.body.error).toMatchObject({ code: 'rate_limited' });
    expect(r.body.error.retryAfterSeconds).toBeGreaterThan(0);
  });
  it('the default in-memory store does not share counts between instances (documents why the shared store exists)', async () => {
    const a = await inst(2, 'memory'),
      b = await inst(2, 'memory');
    for (let i = 0; i < 2; i++) {
      await request(a).get('/api/config/public');
      await request(b).get('/api/config/public');
    }
    expect((await request(a).get('/api/config/public')).status).toBe(429);
    expect((await request(b).get('/api/config/public')).status).toBe(429); // each instance counted only its own 2
  });
  it('windows expire and counters restart', async () => {
    const db = createDb(API_URL);
    closers.push(() => db.close());
    const s = new PgRateLimitStore(db, 'exp');
    s.init({ windowMs: 1000 } as never);
    expect((await s.increment('k')).totalHits).toBe(1);
    expect((await s.increment('k')).totalHits).toBe(2);
    await new Promise(r => setTimeout(r, 1100));
    expect((await s.increment('k')).totalHits).toBe(1);
  });
  it('fails OPEN when the database is unavailable: an emergency report is never dropped by the limiter', async () => {
    const dead = createDb(undefined);
    const s = new PgRateLimitStore(dead, 'x');
    s.init({ windowMs: 60_000 } as never);
    const r = await s.increment('k');
    expect(r.totalHits).toBe(1);
  });
  it('anonymous callers cannot read or write the counter table directly, nor use absurd windows', async () => {
    const c = new pg.Client({ connectionString: API_URL });
    await c.connect();
    try {
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE anon');
      await expect(c.query('SELECT * FROM rate_limit_hits')).rejects.toThrow(/permission denied/);
      await c.query('ROLLBACK');
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE anon');
      await expect(c.query(`INSERT INTO rate_limit_hits VALUES ('x', 1, now())`)).rejects.toThrow(
        /permission denied/,
      );
      await c.query('ROLLBACK');
      await c.query('BEGIN');
      await c.query('SET LOCAL ROLE anon');
      await expect(c.query(`SELECT * FROM app.rate_limit_hit('x', 1)`)).rejects.toThrow(/invalid window/);
      await c.query('ROLLBACK');
    } finally {
      await c.end();
    }
  });
  it('the report limiter response says the report was NOT submitted', async () => {
    const x = await buildApp(
      { limits: { reports: { windowMs: 60_000, max: 1 }, global: { windowMs: 60_000, max: 1000 } } },
      { RATE_LIMIT_STORE: 'postgres' },
    );
    closers.push(x.close);
    await request(x.app).post('/api/reports').send({});
    const r = await request(x.app).post('/api/reports').send({});
    expect(r.status).toBe(429);
    expect(r.body.error.message).toMatch(/NOT submitted/);
    expect(r.body.error.message).toMatch(/112/);
  });
});
