-- LOCAL DEVELOPMENT / TEST ONLY. Never run against a hosted Supabase project.
-- Recreates the pieces of a Supabase database that the migrations depend on:
-- the anon / authenticated / service_role roles and auth.uid().
-- On hosted Supabase (or a real GoTrue container) these already exist.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN NOINHERIT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    CREATE ROLE service_role NOLOGIN NOINHERIT BYPASSRLS;
  END IF;
  -- The role the Express API connects as. It has no BYPASSRLS and no ownership;
  -- it switches (SET LOCAL ROLE) into anon / authenticated / service_role per request.
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'resqnet_api') THEN
    CREATE ROLE resqnet_api LOGIN PASSWORD 'resqnet_api_local_only' NOINHERIT NOBYPASSRLS;
  END IF;
END $$;

GRANT anon, authenticated, service_role TO resqnet_api;

CREATE SCHEMA IF NOT EXISTS auth;
GRANT USAGE ON SCHEMA auth TO anon, authenticated, service_role;

CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

-- Login identity for the ingestion worker (least privilege; member of the NOLOGIN ingest_worker role created by migrations).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ingest_worker') THEN CREATE ROLE ingest_worker NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'resqnet_ingest') THEN
    CREATE ROLE resqnet_ingest LOGIN PASSWORD 'resqnet_ingest_local_only' NOINHERIT NOBYPASSRLS;
  END IF;
END $$;
GRANT ingest_worker TO resqnet_ingest;
