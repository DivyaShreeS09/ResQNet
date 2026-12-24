/** LOCAL ONLY manual check: creates a throwaway user in the local GoTrue (docker compose --profile auth), then verifies the API accepts its real token and rejects a forged one. Uses the local-dev secret from docker-compose.yml. */
import { SignJWT } from 'jose';
import request from 'supertest';
import { loadConfig } from '../src/backend/config';
import { createApp } from '../src/backend/app';
import { createDb } from '../src/backend/db/db';
import { createVerifier } from '../src/backend/auth/verifier';

const SECRET = 'local-dev-jwt-secret-change-me-0123456789';
const AUTH = 'http://127.0.0.1:9999';
const DB = 'postgres://resqnet_api:resqnet_api_local_only@127.0.0.1:55440/resqnet';
(async () => {
  const admin = await new SignJWT({ role: 'service_role' }).setProtectedHeader({ alg: 'HS256' }).setIssuer(AUTH).setExpirationTime('5m').sign(new TextEncoder().encode(SECRET));
  const email = `e2e-${Date.now()}@example.invalid`; const password = 'correct-horse-battery-1';
  const mk = await fetch(`${AUTH}/admin/users`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${admin}` }, body: JSON.stringify({ email, password, email_confirm: true }) });
  console.log('create user', mk.status);
  const tok = await (await fetch(`${AUTH}/token?grant_type=password`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password }) })).json() as any;
  const claims = JSON.parse(Buffer.from(tok.access_token.split('.')[1], 'base64url').toString());
  console.log('token claim keys:', Object.keys(claims).join(','), 'iss=', claims.iss, 'role=', claims.role, 'aud=', claims.aud);
  const config = loadConfig({ NODE_ENV: 'development', DATABASE_URL: DB, AUTH_ISSUER: claims.iss, AUTH_AUDIENCE: 'authenticated', AUTH_JWT_SECRET: SECRET } as any);
  const db = createDb(DB); const { app } = createApp(config, { db, verifier: createVerifier(config.auth), ai: null, routing: null });
  const me = await request(app).get('/api/me').set('Authorization', `Bearer ${tok.access_token}`);
  console.log('GET /api/me with real GoTrue token ->', me.status, 'assignments:', JSON.stringify(me.body.assignments));
  const adm = await request(app).get('/api/admin/users').set('Authorization', `Bearer ${tok.access_token}`);
  console.log('GET /api/admin/users as new citizen ->', adm.status);
  const forged = await new SignJWT({ role: 'authenticated' }).setProtectedHeader({ alg: 'HS256' }).setSubject(claims.sub).setIssuer(claims.iss).setAudience('authenticated').setExpirationTime('5m').sign(new TextEncoder().encode('wrong-secret-wrong-secret-wrong-secret-xx'));
  console.log('forged token ->', (await request(app).get('/api/me').set('Authorization', `Bearer ${forged}`)).status);
  await db.close();
})().catch(e => { console.error('E2E FAILED', e.message); process.exit(1); });
