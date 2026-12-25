import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';

const csv = z
  .string()
  .optional()
  .transform(v =>
    v
      ? v
          .split(',')
          .map(s => s.trim())
          .filter(Boolean)
      : [],
  );
const bool = z
  .enum(['true', 'false'])
  .optional()
  .transform(v => (v === undefined ? undefined : v === 'true'));

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),

  DATABASE_URL: z.string().optional(),
  INGEST_DATABASE_URL: z.string().optional(), // login as the least-privilege ingestion role; unset => manual ingestion runs are unavailable
  RATE_LIMIT_STORE: z.enum(['memory', 'postgres']).default('memory'), // 'postgres' shares counters across instances (fails open)
  COVERAGE_EXPECTED_DISTRICTS: z.coerce.number().int().min(1).max(1000).default(38), // target count for coverage reporting, not data

  // Identity: tokens are issued by an external provider (Supabase Auth / GoTrue). ResQNet never issues them.
  AUTH_ISSUER: z.string().optional(),
  AUTH_AUDIENCE: z.string().default('authenticated'),
  AUTH_JWKS_URL: z.string().url().optional(),
  AUTH_JWT_SECRET: z.string().min(32).optional(),
  AUTH_PUBLIC_URL: z.string().url().optional(), // browser-facing auth server URL
  AUTH_PUBLIC_ANON_KEY: z.string().optional(), // public (anon) key by design

  CORS_ALLOWED_ORIGINS: csv,
  REQUIRE_TWO_PERSON_VERIFICATION: bool,
  SIMULATION_ENABLED: bool,
  TRAINING_MODE: bool, // shows a permanent "made up for practice" banner; refused in production

  DEMO_MODE: bool, // public demonstration: made-up data only, no personal details, nothing sent to anyone

  AI_PROVIDER: z.enum(['none', 'gemini', 'ollama']).default('none'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  OLLAMA_BASE_URL: z.string().url().optional(),
  OLLAMA_MODEL: z.string().optional(),
  AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(20000),

  OPEN_DATA_ENABLED: bool, // weather, satellite and hazard data from open sources (src/backend/open/cache.ts)
  OPEN_DATA_DIR: z.string().optional(), // where fetched copies are kept, so the last known data survives a restart or a lost connection
  MAPS_DIR: z.string().optional(), // tamilnadu.pmtiles: the detailed street map
  MAPS_URL: z.string().url().optional(), // the same map cut into parts on a file host (scripts/demo/split-file.mjs)
  ROUTING_VALHALLA_URL: z.string().url().optional(), // street routing engine run by this deployment
  ROUTING_OSRM_URL: z.string().url().optional(),
  ROUTING_TIMEOUT_MS: z.coerce.number().int().min(500).max(30000).default(8000),
});

export interface AppConfig {
  env: 'development' | 'test' | 'production';
  port: number;
  trustProxy: number;
  databaseUrl?: string;
  ingestDatabaseUrl?: string;
  expectedDistricts: number;
  rateLimitStore: 'memory' | 'postgres';
  auth: {
    issuer?: string;
    audience: string;
    jwksUrl?: string;
    jwtSecret?: string;
    publicUrl?: string;
    publicAnonKey?: string;
  };
  corsAllowedOrigins: string[];
  requireTwoPersonVerification: boolean;
  simulationEnabled: boolean;
  training: boolean;
  demo: boolean;
  ai: {
    provider: 'none' | 'gemini' | 'ollama';
    geminiKey?: string;
    geminiModel?: string;
    ollamaUrl?: string;
    ollamaModel?: string;
    timeoutMs: number;
  };
  openData: { enabled: boolean; dir: string | null };
  mapsDir?: string;
  mapsUrl?: string;
  routing: { osrmUrl?: string; valhallaUrl?: string; timeoutMs: number };
}

/** A folder made for publication lists every file it may hold (scripts/science/publishable.mjs). One file that is not listed, or no list, and the demonstration refuses the folder. */
function publishable(dir: string): boolean {
  try {
    const ok = new Set<string>([
      'PUBLISHABLE.json',
      ...JSON.parse(fs.readFileSync(path.join(dir, 'PUBLISHABLE.json'), 'utf8')).files,
    ]);
    return fs.readdirSync(dir).every(f => ok.has(f));
  } catch {
    return false;
  }
}
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const e = schema.parse(env);
  const prod = e.NODE_ENV === 'production';
  const cfg: AppConfig = {
    env: e.NODE_ENV,
    port: e.PORT,
    trustProxy: e.TRUST_PROXY,
    databaseUrl: e.DATABASE_URL,
    ingestDatabaseUrl: e.INGEST_DATABASE_URL,
    expectedDistricts: e.COVERAGE_EXPECTED_DISTRICTS,
    rateLimitStore: e.RATE_LIMIT_STORE,
    auth: {
      issuer: e.AUTH_ISSUER,
      audience: e.AUTH_AUDIENCE,
      jwksUrl: e.AUTH_JWKS_URL,
      jwtSecret: e.AUTH_JWT_SECRET,
      publicUrl: e.AUTH_PUBLIC_URL,
      publicAnonKey: e.AUTH_PUBLIC_ANON_KEY,
    },
    corsAllowedOrigins: e.CORS_ALLOWED_ORIGINS,
    requireTwoPersonVerification: e.REQUIRE_TWO_PERSON_VERIFICATION ?? prod,
    simulationEnabled: e.SIMULATION_ENABLED ?? !prod,
    training: e.TRAINING_MODE ?? false,
    demo: e.DEMO_MODE ?? false,
    ai: {
      provider: e.AI_PROVIDER,
      geminiKey: e.GEMINI_API_KEY,
      geminiModel: e.GEMINI_MODEL,
      ollamaUrl: e.OLLAMA_BASE_URL,
      ollamaModel: e.OLLAMA_MODEL,
      timeoutMs: e.AI_TIMEOUT_MS,
    },
    openData: { enabled: e.OPEN_DATA_ENABLED ?? false, dir: e.OPEN_DATA_DIR ?? null },
    mapsDir: e.MAPS_DIR,
    mapsUrl: e.MAPS_URL,
    routing: {
      osrmUrl: e.ROUTING_OSRM_URL,
      valhallaUrl: e.ROUTING_VALHALLA_URL,
      timeoutMs: e.ROUTING_TIMEOUT_MS,
    },
  };
  if (cfg.ai.provider === 'gemini' && (!cfg.ai.geminiKey || !cfg.ai.geminiModel))
    throw new Error('AI_PROVIDER=gemini requires GEMINI_API_KEY and GEMINI_MODEL');
  if (cfg.ai.provider === 'ollama' && (!cfg.ai.ollamaUrl || !cfg.ai.ollamaModel))
    throw new Error('AI_PROVIDER=ollama requires OLLAMA_BASE_URL and OLLAMA_MODEL');
  if (cfg.demo) {
    // fail closed: a public demonstration must not be able to reach government files or a paid or outside service.
    // Open sources need no key and hold no restricted data; the routing engine may only be the one inside this container.
    const bad = [
      cfg.training && 'TRAINING_MODE',
      env.SCIENCE_DIR && !publishable(env.SCIENCE_DIR) && 'SCIENCE_DIR',
      cfg.ingestDatabaseUrl && 'INGEST_DATABASE_URL',
      env.INGEST_WORKER_ENABLED === 'true' && 'INGEST_WORKER_ENABLED',
      cfg.routing.osrmUrl && 'ROUTING_OSRM_URL',
      cfg.routing.valhallaUrl &&
        !['127.0.0.1', 'localhost'].includes(new URL(cfg.routing.valhallaUrl).hostname) &&
        'ROUTING_VALHALLA_URL',
      cfg.ai.provider !== 'none' && 'AI_PROVIDER',
    ].filter(Boolean);
    if (bad.length) throw new Error(`DEMO_MODE cannot be combined with ${bad.join(', ')}`);
  }
  if (prod) {
    if (cfg.training) throw new Error('TRAINING_MODE cannot be used in production');
    if (!cfg.databaseUrl) throw new Error('DATABASE_URL is required in production');
    if (!cfg.auth.issuer || !(cfg.auth.jwksUrl || cfg.auth.jwtSecret))
      throw new Error('AUTH_ISSUER and AUTH_JWKS_URL (or AUTH_JWT_SECRET) are required in production');
    if (cfg.requireTwoPersonVerification === false)
      throw new Error('REQUIRE_TWO_PERSON_VERIFICATION cannot be disabled in production');
  }
  return cfg;
}
