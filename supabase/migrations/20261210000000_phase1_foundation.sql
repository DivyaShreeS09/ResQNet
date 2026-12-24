-- ResQNet Phase 1 foundation: identity, jurisdictions, provenance, reports,
-- facilities, notifications, audit, simulation isolation, and least-privilege RLS.
--
-- Contains NO operational data. No administrative boundaries, facilities or
-- observations are fabricated here; those arrive from verified sources (Phase 2).
--
-- Assumes the Supabase roles anon / authenticated / service_role and auth.uid()
-- exist (true on hosted Supabase; see infra/db/init for local development).

CREATE EXTENSION IF NOT EXISTS postgis;

CREATE SCHEMA IF NOT EXISTS app;          -- private helpers (not exposed through PostgREST)
CREATE SCHEMA IF NOT EXISTS simulation;   -- isolated simulation storage

-- ---------------------------------------------------------------- enums
CREATE TYPE admin_level AS ENUM ('state', 'district', 'taluk', 'urban_local_body', 'ward', 'village');
CREATE TYPE verification_status AS ENUM ('verified', 'unverified', 'conflicting', 'quarantined');
CREATE TYPE licence_status AS ENUM ('unknown', 'open_licence_confirmed', 'restricted', 'permission_required', 'permission_granted');
CREATE TYPE account_status AS ENUM ('active', 'deactivated');
CREATE TYPE assignment_status AS ENUM ('pending', 'active', 'revoked');
CREATE TYPE report_status AS ENUM ('submitted', 'under_review', 'verified', 'in_progress', 'resolved', 'dismissed');
CREATE TYPE facility_kind AS ENUM ('shelter', 'hospital', 'fire_station', 'police_station', 'other');
CREATE TYPE notification_channel AS ENUM ('in_app', 'push', 'sms', 'cell_broadcast');
CREATE TYPE notification_status AS ENUM ('created', 'queued', 'submitted', 'provider_accepted', 'delivered', 'failed', 'disabled', 'unknown');

-- ---------------------------------------------------------------- provenance sources
CREATE TABLE data_sources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation text NOT NULL,
  name text NOT NULL,
  url text,
  licence licence_status NOT NULL DEFAULT 'unknown',
  licence_note text,
  update_cadence_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organisation, name)
);

-- ---------------------------------------------------------------- jurisdictions
CREATE TABLE admin_areas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level admin_level NOT NULL,
  parent_id uuid REFERENCES admin_areas(id) ON DELETE RESTRICT,
  code_system text,              -- e.g. 'LGD' once an official code list is verified
  official_code text,
  name text NOT NULL,
  name_local text,
  geom geometry(MultiPolygon, 4326),
  verification verification_status NOT NULL DEFAULT 'unverified',
  source_id uuid REFERENCES data_sources(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((level = 'state') = (parent_id IS NULL)),
  CHECK ((code_system IS NULL) = (official_code IS NULL)),
  CHECK (geom IS NULL OR ST_IsValid(geom))
);
CREATE UNIQUE INDEX admin_areas_code_uq ON admin_areas (code_system, official_code) WHERE official_code IS NOT NULL;
CREATE INDEX admin_areas_parent_idx ON admin_areas (parent_id);
CREATE INDEX admin_areas_geom_gix ON admin_areas USING GIST (geom);

-- ---------------------------------------------------------------- identity
CREATE TABLE profiles (
  id uuid PRIMARY KEY,                         -- = auth user id (sub claim)
  email text,
  display_name text,
  phone text,                                  -- personal data: owner + users.manage only
  status account_status NOT NULL DEFAULT 'active',
  deactivated_at timestamptz,
  deactivated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE roles (
  key text PRIMARY KEY,
  description text NOT NULL,
  technical boolean NOT NULL DEFAULT false     -- technical administration, no operational authority
);
CREATE TABLE permissions (
  key text PRIMARY KEY,
  description text NOT NULL
);
CREATE TABLE role_permissions (
  role_key text NOT NULL REFERENCES roles(key) ON DELETE CASCADE,
  permission_key text NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_key, permission_key)
);

CREATE TABLE user_role_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES profiles(id),
  role_key text NOT NULL REFERENCES roles(key),
  area_id uuid REFERENCES admin_areas(id),     -- jurisdiction; NULL only for technical roles
  status assignment_status NOT NULL DEFAULT 'pending',
  created_by uuid NOT NULL REFERENCES profiles(id),
  verification_note text,                      -- how identity/authority was independently verified
  verified_by uuid REFERENCES profiles(id),
  verified_at timestamptz,
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_until timestamptz,
  revoked_at timestamptz,
  revoked_by uuid REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id <> created_by),                                   -- no self-provisioning
  CHECK (verified_by IS NULL OR verified_by <> user_id),           -- no self-verification
  CHECK (status <> 'active' OR (verified_by IS NOT NULL AND verified_at IS NOT NULL AND verification_note IS NOT NULL)),
  CHECK (status <> 'revoked' OR revoked_at IS NOT NULL),
  CHECK (valid_until IS NULL OR valid_until > valid_from)
);
CREATE UNIQUE INDEX user_role_assignments_live_uq
  ON user_role_assignments (user_id, role_key, coalesce(area_id, '00000000-0000-0000-0000-000000000000'::uuid))
  WHERE status <> 'revoked';
CREATE INDEX user_role_assignments_user_idx ON user_role_assignments (user_id, status);

-- ---------------------------------------------------------------- operational data with provenance
CREATE TABLE data_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES data_sources(id),
  source_url text,
  original_record_id text,
  record_type text NOT NULL,                   -- e.g. 'rainfall_observation', 'hazard_boundary', 'official_alert'
  payload jsonb NOT NULL,
  geom geometry(Geometry, 4326),
  area_id uuid REFERENCES admin_areas(id),
  geographic_coverage text,
  spatial_resolution text,
  observed_at timestamptz,
  published_at timestamptz,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,                      -- set per source/use case; never defaulted
  verification verification_status NOT NULL DEFAULT 'unverified',
  schema_version text NOT NULL,
  licence licence_status NOT NULL DEFAULT 'unknown',
  quality_flags text[] NOT NULL DEFAULT '{}',
  missing_fields text[] NOT NULL DEFAULT '{}',
  record_version integer NOT NULL DEFAULT 1 CHECK (record_version >= 1),
  supersedes_id uuid REFERENCES data_records(id),
  is_simulation boolean NOT NULL DEFAULT false CHECK (is_simulation = false),   -- simulations never live here
  CHECK (observed_at IS NULL OR published_at IS NULL OR observed_at <= published_at + interval '5 minutes'),
  CHECK (expires_at IS NULL OR observed_at IS NULL OR expires_at > observed_at),
  CHECK (geom IS NULL OR ST_IsValid(geom))
);
CREATE UNIQUE INDEX data_records_source_orig_ver_uq ON data_records (source_id, original_record_id, record_version) WHERE original_record_id IS NOT NULL;
CREATE INDEX data_records_type_obs_idx ON data_records (record_type, observed_at DESC);
CREATE INDEX data_records_area_idx ON data_records (area_id);
CREATE INDEX data_records_geom_gix ON data_records USING GIST (geom);

CREATE TABLE ingest_quarantine (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid REFERENCES data_sources(id),
  record_type text,
  raw_payload jsonb NOT NULL,
  reason_codes text[] NOT NULL CHECK (cardinality(reason_codes) > 0),
  detected_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES profiles(id),
  reviewed_at timestamptz,
  resolution text
);

-- ---------------------------------------------------------------- facilities and resources
CREATE TABLE facilities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind facility_kind NOT NULL,
  name text NOT NULL,
  area_id uuid REFERENCES admin_areas(id),
  location geometry(Point, 4326),
  source_id uuid REFERENCES data_sources(id),
  original_record_id text,
  verification verification_status NOT NULL DEFAULT 'unverified',
  operational_status text,                     -- NULL = unknown (never assumed open)
  capacity_total integer CHECK (capacity_total IS NULL OR capacity_total >= 0),
  capacity_available integer CHECK (capacity_available IS NULL OR capacity_available >= 0),
  capacity_as_of timestamptz,                  -- required whenever a capacity figure exists
  contact_phone text,                          -- not in the public view
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (capacity_available IS NULL OR capacity_total IS NULL OR capacity_available <= capacity_total),
  CHECK ((capacity_total IS NULL AND capacity_available IS NULL) OR capacity_as_of IS NOT NULL),
  CHECK (location IS NULL OR ST_X(location) BETWEEN 60 AND 100 AND ST_Y(location) BETWEEN 0 AND 40)
);
CREATE INDEX facilities_area_idx ON facilities (area_id);
CREATE INDEX facilities_kind_idx ON facilities (kind);
CREATE INDEX facilities_loc_gix ON facilities USING GIST (location);

CREATE TABLE resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL,
  label text NOT NULL,
  area_id uuid NOT NULL REFERENCES admin_areas(id),
  location geometry(Point, 4326),
  status text,                                 -- NULL = unknown
  status_as_of timestamptz,
  source_id uuid REFERENCES data_sources(id),
  verification verification_status NOT NULL DEFAULT 'unverified',
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status IS NULL OR status_as_of IS NOT NULL)
);
CREATE INDEX resources_area_idx ON resources (area_id);

-- ---------------------------------------------------------------- citizen reports
CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_request_id text UNIQUE,               -- idempotency for retried / offline submissions
  reporter_id uuid REFERENCES profiles(id),    -- NULL = anonymous
  contact_phone text,
  hazard_type text NOT NULL CHECK (hazard_type IN
    ('waterlogging','flood','road_blocked','trapped_persons','medical_emergency','fire','building_collapse',
     'power_outage','gas_leak','landslide','storm_damage','other')),
  reported_severity text NOT NULL CHECK (reported_severity IN ('low','medium','high','critical')),
  description text NOT NULL CHECK (char_length(description) BETWEEN 1 AND 2000),
  location geometry(Point, 4326),
  location_text text CHECK (location_text IS NULL OR char_length(location_text) <= 300),
  area_id uuid REFERENCES admin_areas(id),     -- NULL until routed to a jurisdiction
  status report_status NOT NULL DEFAULT 'submitted',
  public_summary text CHECK (public_summary IS NULL OR char_length(public_summary) <= 300),
  triaged_by uuid REFERENCES profiles(id),
  triaged_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (location IS NOT NULL OR location_text IS NOT NULL),
  CHECK (location IS NULL OR (ST_X(location) BETWEEN 60 AND 100 AND ST_Y(location) BETWEEN 0 AND 40))
);
CREATE INDEX reports_area_status_idx ON reports (area_id, status, created_at DESC);
CREATE INDEX reports_reporter_idx ON reports (reporter_id);
CREATE INDEX reports_loc_gix ON reports USING GIST (location);

-- ---------------------------------------------------------------- notifications
CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  channel notification_channel NOT NULL,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  area_id uuid NOT NULL REFERENCES admin_areas(id),
  created_by uuid NOT NULL REFERENCES profiles(id),
  content_origin text NOT NULL DEFAULT 'human' CHECK (content_origin = 'human'),  -- AI text is never sendable
  is_official boolean NOT NULL DEFAULT false CHECK (is_official = false),         -- this platform issues no official alerts
  status notification_status NOT NULL DEFAULT 'created',
  status_reason text,
  provider text,
  provider_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_area_idx ON notifications (area_id, created_at DESC);

CREATE TABLE notification_events (
  id bigserial PRIMARY KEY,
  notification_id uuid NOT NULL REFERENCES notifications(id),
  status notification_status NOT NULL,
  detail text,
  evidence jsonb,                              -- provider receipt; required to claim 'delivered'
  at timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'delivered' OR evidence IS NOT NULL)
);

-- ---------------------------------------------------------------- audit log (append-only, hash chained)
CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT now(),
  actor_id uuid,
  action text NOT NULL,
  target_type text,
  target_id text,
  outcome text NOT NULL CHECK (outcome IN ('success', 'denied', 'failure')),
  request_id text,
  meta jsonb NOT NULL DEFAULT '{}',
  prev_hash bytea,
  row_hash bytea NOT NULL
);

-- ---------------------------------------------------------------- simulation (isolated)
CREATE TABLE simulation.runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  kind text NOT NULL,
  seed bigint NOT NULL,
  params jsonb NOT NULL,
  result jsonb NOT NULL,
  is_simulation boolean NOT NULL DEFAULT true CHECK (is_simulation = true),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ================================================================ seeded configuration (not operational data)
INSERT INTO roles (key, description, technical) VALUES
  ('emergency_responder', 'Fire, rescue, police and similar field responders', false),
  ('medical_personnel',   'Verified medical staff', false),
  ('shelter_manager',     'Manages a specific shelter / relief facility', false),
  ('verified_volunteer',  'Administrator-verified volunteer', false),
  ('ngo_coordinator',     'Administrator-verified NGO coordinator', false),
  ('local_authority',     'Ward / urban local body / taluk level authority', false),
  ('district_authority',  'District level authority', false),
  ('state_authority',     'State level authority', false),
  ('system_admin',        'Technical administration only; no operational emergency authority', true);

INSERT INTO permissions (key, description) VALUES
  ('reports.read',          'Read full report details (precise location, contact) within jurisdiction'),
  ('reports.triage',        'Change report status within jurisdiction'),
  ('facilities.read_detail','Read non-public facility fields within jurisdiction'),
  ('facilities.write',      'Create/update facilities within jurisdiction'),
  ('resources.read',        'Read internal resource records within jurisdiction'),
  ('resources.write',       'Create/update internal resource records within jurisdiction'),
  ('notifications.read',    'Read notification records within jurisdiction'),
  ('notifications.send',    'Create notifications within jurisdiction'),
  ('simulation.access',     'Run isolated simulations'),
  ('ai.use',                'Use AI-assisted drafting tools (advisory only)'),
  ('users.manage',          'View accounts, deactivate / reactivate accounts'),
  ('roles.assign',          'Create pending role assignments'),
  ('roles.verify',          'Verify (activate) or revoke role assignments'),
  ('areas.manage',          'Create administrative areas'),
  ('datasources.manage',    'Manage data source registry and review quarantine'),
  ('audit.read',            'Read audit log');

INSERT INTO role_permissions (role_key, permission_key) VALUES
  ('emergency_responder','reports.read'), ('emergency_responder','reports.triage'),
  ('emergency_responder','resources.read'), ('emergency_responder','facilities.read_detail'),
  ('medical_personnel','reports.read'), ('medical_personnel','facilities.read_detail'),
  ('shelter_manager','facilities.read_detail'), ('shelter_manager','facilities.write'),
  ('verified_volunteer','reports.read'),
  ('ngo_coordinator','reports.read'), ('ngo_coordinator','resources.read'),
  ('local_authority','reports.read'), ('local_authority','reports.triage'), ('local_authority','facilities.read_detail'),
  ('local_authority','facilities.write'), ('local_authority','resources.read'), ('local_authority','resources.write'),
  ('local_authority','notifications.read'), ('local_authority','notifications.send'), ('local_authority','simulation.access'), ('local_authority','ai.use'),
  ('district_authority','reports.read'), ('district_authority','reports.triage'), ('district_authority','facilities.read_detail'),
  ('district_authority','facilities.write'), ('district_authority','resources.read'), ('district_authority','resources.write'),
  ('district_authority','notifications.read'), ('district_authority','notifications.send'), ('district_authority','simulation.access'), ('district_authority','ai.use'),
  ('district_authority','datasources.manage'),
  ('state_authority','reports.read'), ('state_authority','reports.triage'), ('state_authority','facilities.read_detail'),
  ('state_authority','facilities.write'), ('state_authority','resources.read'), ('state_authority','resources.write'),
  ('state_authority','notifications.read'), ('state_authority','notifications.send'), ('state_authority','simulation.access'), ('state_authority','ai.use'),
  ('state_authority','datasources.manage'),
  ('system_admin','users.manage'), ('system_admin','roles.assign'), ('system_admin','roles.verify'),
  ('system_admin','areas.manage'), ('system_admin','datasources.manage'), ('system_admin','audit.read');

-- ================================================================ helper functions
-- Is `descendant` the same as, or inside, `ancestor`?
CREATE FUNCTION app.area_covers(ancestor uuid, descendant uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH RECURSIVE chain(id, parent_id) AS (
    SELECT id, parent_id FROM admin_areas WHERE id = descendant
    UNION
    SELECT a.id, a.parent_id FROM admin_areas a JOIN chain c ON a.id = c.parent_id
  )
  SELECT ancestor IS NOT NULL AND descendant IS NOT NULL AND EXISTS (SELECT 1 FROM chain WHERE id = ancestor)
$$;

-- Does the current user hold `perm` for `target_area` through an ACTIVE, in-date assignment?
-- target_area NULL (an unrouted record) is only visible to holders at STATE level.
CREATE FUNCTION app.has_permission(perm text, target_area uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM user_role_assignments a
    JOIN profiles p ON p.id = a.user_id AND p.status = 'active'
    JOIN role_permissions rp ON rp.role_key = a.role_key AND rp.permission_key = perm
    LEFT JOIN admin_areas aa ON aa.id = a.area_id
    WHERE a.user_id = auth.uid()
      AND a.status = 'active'
      AND a.valid_from <= now()
      AND (a.valid_until IS NULL OR a.valid_until > now())
      AND (
        (target_area IS NULL AND aa.level = 'state')
        OR (target_area IS NOT NULL AND (a.area_id IS NULL OR app.area_covers(a.area_id, target_area)))
      )
  )
$$;

-- Technical permission check with no geographic scope (system_admin, etc.)
CREATE FUNCTION app.has_global_permission(perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM user_role_assignments a
    JOIN profiles p ON p.id = a.user_id AND p.status = 'active'
    JOIN role_permissions rp ON rp.role_key = a.role_key AND rp.permission_key = perm
    JOIN roles r ON r.key = a.role_key AND r.technical
    WHERE a.user_id = auth.uid() AND a.status = 'active'
      AND a.valid_from <= now() AND (a.valid_until IS NULL OR a.valid_until > now())
  )
$$;

-- Any active, in-date assignment granting `perm`, regardless of jurisdiction (e.g. simulation access).
CREATE FUNCTION app.has_any_permission(perm text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM user_role_assignments a
    JOIN profiles p ON p.id = a.user_id AND p.status = 'active'
    JOIN role_permissions rp ON rp.role_key = a.role_key AND rp.permission_key = perm
    WHERE a.user_id = auth.uid() AND a.status = 'active'
      AND a.valid_from <= now() AND (a.valid_until IS NULL OR a.valid_until > now())
  )
$$;

CREATE FUNCTION app.touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
CREATE TRIGGER facilities_touch BEFORE UPDATE ON facilities FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER reports_touch BEFORE UPDATE ON reports FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TRIGGER notifications_touch BEFORE UPDATE ON notifications FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

-- Role assignments for non-technical roles must carry a jurisdiction.
CREATE FUNCTION app.check_assignment_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE is_tech boolean;
BEGIN
  SELECT technical INTO is_tech FROM roles WHERE key = NEW.role_key;
  IF NOT is_tech AND NEW.area_id IS NULL THEN
    RAISE EXCEPTION 'operational roles require a jurisdiction (area_id)';
  END IF;
  IF is_tech AND NEW.area_id IS NOT NULL THEN
    RAISE EXCEPTION 'technical roles must not carry an operational jurisdiction';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER user_role_assignments_scope BEFORE INSERT OR UPDATE ON user_role_assignments
  FOR EACH ROW EXECUTE FUNCTION app.check_assignment_scope();

-- Audit: serialised hash chain; updates/deletes/truncates are rejected for everyone.
CREATE FUNCTION app.audit_chain() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE prev bytea;
BEGIN
  PERFORM pg_advisory_xact_lock(7203001);
  SELECT row_hash INTO prev FROM audit_log ORDER BY id DESC LIMIT 1;
  NEW.prev_hash := prev;
  NEW.row_hash := sha256(convert_to(
    coalesce(encode(prev, 'hex'), '') || '|' || extract(epoch from NEW.at)::text || '|' || coalesce(NEW.actor_id::text, '') || '|' ||
    NEW.action || '|' || coalesce(NEW.target_type, '') || '|' || coalesce(NEW.target_id, '') || '|' ||
    NEW.outcome || '|' || coalesce(NEW.request_id, '') || '|' || NEW.meta::text, 'UTF8'));
  RETURN NEW;
END $$;
CREATE TRIGGER audit_log_chain BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION app.audit_chain();

CREATE FUNCTION app.audit_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'audit_log is append-only'; END $$;
CREATE TRIGGER audit_log_no_update BEFORE UPDATE OR DELETE ON audit_log FOR EACH ROW EXECUTE FUNCTION app.audit_immutable();
CREATE TRIGGER audit_log_no_truncate BEFORE TRUNCATE ON audit_log FOR EACH STATEMENT EXECUTE FUNCTION app.audit_immutable();
CREATE TRIGGER notification_events_no_update BEFORE UPDATE OR DELETE ON notification_events FOR EACH ROW EXECUTE FUNCTION app.audit_immutable();

-- ================================================================ public views (deliberate, minimal public surface)
-- Owned by the migration role, so they read through RLS on purpose. They expose no personal data.
CREATE VIEW public_reports AS
  SELECT id, hazard_type, status, public_summary, area_id,
         ST_SnapToGrid(location, 0.01) AS approx_location,   -- ~1 km grid; precise location stays private
         created_at
  FROM reports
  WHERE status IN ('verified', 'in_progress');

CREATE VIEW public_facilities AS
  SELECT id, kind, name, area_id, location, verification, operational_status,
         capacity_total, capacity_available, capacity_as_of, source_id, updated_at
  FROM facilities
  WHERE verification = 'verified';

CREATE VIEW public_data_records AS
  SELECT id, source_id, source_url, original_record_id, record_type, payload, geom, area_id,
         geographic_coverage, spatial_resolution, observed_at, published_at, ingested_at, expires_at,
         verification, schema_version, licence, quality_flags, missing_fields, record_version
  FROM data_records
  WHERE verification <> 'quarantined' AND licence IN ('open_licence_confirmed', 'permission_granted');

-- ================================================================ privileges
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;   -- future tables are private by default
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SCHEMA app FROM PUBLIC;
REVOKE ALL ON SCHEMA simulation FROM PUBLIC;
GRANT USAGE ON SCHEMA app TO anon, authenticated, service_role;
GRANT USAGE ON SCHEMA simulation TO authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO anon, authenticated, service_role;

GRANT ALL ON ALL TABLES IN SCHEMA public TO service_role;
GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO service_role;
GRANT ALL ON ALL TABLES IN SCHEMA simulation TO service_role;
REVOKE UPDATE, DELETE, TRUNCATE ON audit_log FROM service_role;         -- append-only even for the service role
REVOKE UPDATE, DELETE, TRUNCATE ON notification_events FROM service_role;

-- Public reads: only the sanitised views and reference tables.
GRANT SELECT ON public_reports, public_facilities, public_data_records TO anon, authenticated;
GRANT SELECT ON admin_areas, data_sources TO anon, authenticated;

-- Authenticated users: own profile (two columns writable), scoped reads/writes under RLS.
GRANT SELECT ON profiles, user_role_assignments, role_permissions, roles, permissions TO authenticated;
GRANT UPDATE (display_name, phone) ON profiles TO authenticated;
GRANT SELECT ON reports, facilities, resources, notifications, notification_events, data_records, ingest_quarantine TO authenticated;
GRANT UPDATE (status, public_summary, triaged_by, triaged_at, area_id) ON reports TO authenticated;
GRANT INSERT, UPDATE, DELETE ON facilities, resources TO authenticated;
GRANT SELECT ON audit_log TO authenticated;
GRANT SELECT, INSERT ON simulation.runs TO authenticated;

-- ================================================================ row level security
ALTER TABLE data_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_areas ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE role_permissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_role_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingest_quarantine ENABLE ROW LEVEL SECURITY;
ALTER TABLE facilities ENABLE ROW LEVEL SECURITY;
ALTER TABLE resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE notification_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE simulation.runs ENABLE ROW LEVEL SECURITY;

-- Reference data readable by anyone (deliberate public information).
CREATE POLICY areas_public_read ON admin_areas FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY sources_public_read ON data_sources FOR SELECT TO anon, authenticated USING (true);
CREATE POLICY roles_read ON roles FOR SELECT TO authenticated USING (true);
CREATE POLICY permissions_read ON permissions FOR SELECT TO authenticated USING (true);
CREATE POLICY role_permissions_read ON role_permissions FOR SELECT TO authenticated USING (true);

-- profiles: own row, or account managers.
CREATE POLICY profiles_self_read ON profiles FOR SELECT TO authenticated
  USING (id = auth.uid() OR app.has_global_permission('users.manage'));
CREATE POLICY profiles_self_update ON profiles FOR UPDATE TO authenticated
  USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- assignments: own rows, or role administrators. Writes only through the service role.
CREATE POLICY assignments_read ON user_role_assignments FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR app.has_global_permission('roles.assign') OR app.has_global_permission('roles.verify'));

-- data_records / quarantine
CREATE POLICY data_records_read ON data_records FOR SELECT TO authenticated
  USING (verification <> 'quarantined' AND licence IN ('open_licence_confirmed', 'permission_granted')
         OR app.has_global_permission('datasources.manage'));
CREATE POLICY quarantine_read ON ingest_quarantine FOR SELECT TO authenticated
  USING (app.has_global_permission('datasources.manage') OR app.has_permission('datasources.manage', NULL));

-- facilities / resources
CREATE POLICY facilities_read ON facilities FOR SELECT TO authenticated
  USING (app.has_permission('facilities.read_detail', area_id));
CREATE POLICY facilities_insert ON facilities FOR INSERT TO authenticated
  WITH CHECK (area_id IS NOT NULL AND app.has_permission('facilities.write', area_id));
CREATE POLICY facilities_update ON facilities FOR UPDATE TO authenticated
  USING (app.has_permission('facilities.write', area_id))
  WITH CHECK (area_id IS NOT NULL AND app.has_permission('facilities.write', area_id));
CREATE POLICY facilities_delete ON facilities FOR DELETE TO authenticated
  USING (app.has_permission('facilities.write', area_id));

CREATE POLICY resources_read ON resources FOR SELECT TO authenticated USING (app.has_permission('resources.read', area_id));
CREATE POLICY resources_insert ON resources FOR INSERT TO authenticated WITH CHECK (app.has_permission('resources.write', area_id));
CREATE POLICY resources_update ON resources FOR UPDATE TO authenticated
  USING (app.has_permission('resources.write', area_id)) WITH CHECK (app.has_permission('resources.write', area_id));
CREATE POLICY resources_delete ON resources FOR DELETE TO authenticated USING (app.has_permission('resources.write', area_id));

-- reports: reporter sees own; responders see their jurisdiction. NO insert policy:
-- intake happens only through the API (validation, rate limiting, idempotency).
CREATE POLICY reports_read ON reports FOR SELECT TO authenticated
  USING (reporter_id = auth.uid() OR app.has_permission('reports.read', area_id));
CREATE POLICY reports_triage ON reports FOR UPDATE TO authenticated
  USING (app.has_permission('reports.triage', area_id))
  WITH CHECK (app.has_permission('reports.triage', area_id));

-- notifications (inserts and lifecycle updates only through the API / service role)
CREATE POLICY notifications_read ON notifications FOR SELECT TO authenticated USING (app.has_permission('notifications.read', area_id));
CREATE POLICY notification_events_read ON notification_events FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM notifications n WHERE n.id = notification_id AND app.has_permission('notifications.read', n.area_id)));

-- audit: readable by audit readers only; inserts only via service role
CREATE POLICY audit_read ON audit_log FOR SELECT TO authenticated USING (app.has_global_permission('audit.read'));

-- simulation: a user only ever sees / creates their own runs, and only with the permission
CREATE POLICY sim_runs_read ON simulation.runs FOR SELECT TO authenticated
  USING (created_by = auth.uid() AND app.has_any_permission('simulation.access'));
CREATE POLICY sim_runs_insert ON simulation.runs FOR INSERT TO authenticated
  WITH CHECK (created_by = auth.uid() AND app.has_any_permission('simulation.access'));
