-- ResQNet Phase 2: verified government-data infrastructure.
-- Adds the source registry, ingestion run history, official alert lifecycle, boundary versioning, import batches,
-- quality-issue tracking and a least-privilege ingestion role. Contains NO operational data: every table starts empty.

-- ================================================================ enums
CREATE TYPE source_class AS ENUM (
  'official_observation', 'official_forecast', 'official_warning', 'official_reference', 'official_historical',
  'agency_submission', 'citizen_reported', 'third_party_observation', 'third_party_modelled', 'simulation');
CREATE TYPE access_status AS ENUM (
  'unverified',            -- nothing checked yet
  'homepage_only',         -- the organisation's website loads; no dataset/service verified
  'dataset_accessible',    -- a specific dataset/service URL was fetched successfully (see access_verified_on)
  'requires_credentials',  -- free or paid key/account needed
  'requires_approval',     -- needs permission/MoU from the owner
  'blocked',               -- TLS failure, robots disallow, or otherwise inaccessible by legitimate means
  'retired');
CREATE TYPE run_status AS ENUM ('running', 'succeeded', 'partial', 'failed', 'skipped_unchanged', 'skipped_disabled', 'skipped_throttled');
CREATE TYPE alert_status AS ENUM ('actual', 'exercise', 'system', 'test', 'draft');
CREATE TYPE alert_msg_type AS ENUM ('alert', 'update', 'cancel', 'ack', 'error');
CREATE TYPE import_status AS ENUM ('previewed', 'committed', 'rolled_back', 'failed');

ALTER TYPE facility_kind ADD VALUE IF NOT EXISTS 'health_centre';
ALTER TYPE facility_kind ADD VALUE IF NOT EXISTS 'coordination_centre';

-- ================================================================ source registry
ALTER TABLE data_sources
  ADD COLUMN classification source_class NOT NULL DEFAULT 'official_reference',
  ADD COLUMN website text,
  ADD COLUMN dataset_url text,
  ADD COLUMN description text,
  ADD COLUMN access_method text CHECK (access_method IS NULL OR access_method IN ('rest_api','rss','atom','cap_xml','sachet_index','csv','json','geojson','gis_archive','manual_import','none')),
  ADD COLUMN auth_required boolean NOT NULL DEFAULT false,
  ADD COLUMN credential_env text CHECK (credential_env IS NULL OR credential_env ~ '^[A-Z][A-Z0-9_]{2,63}$'),   -- NAME of an environment variable; never a secret value
  ADD COLUMN geographic_coverage text,
  ADD COLUMN temporal_coverage text,
  ADD COLUMN access_status access_status NOT NULL DEFAULT 'unverified',
  ADD COLUMN access_verified_on date,
  ADD COLUMN access_evidence text,
  ADD COLUMN required_approval text,
  ADD COLUMN contact_channel text,                   -- only an officially published channel
  ADD COLUMN known_limitations text,
  ADD COLUMN allowed_hosts text[] NOT NULL DEFAULT '{}',     -- ingestion may only talk to these exact hostnames
  ADD COLUMN enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN poll_interval_seconds integer CHECK (poll_interval_seconds IS NULL OR poll_interval_seconds >= 60),
  ADD COLUMN freshness_window_seconds integer CHECK (freshness_window_seconds IS NULL OR freshness_window_seconds > 0),  -- per source; no default
  ADD COLUMN raw_retention text NOT NULL DEFAULT 'hash_only' CHECK (raw_retention IN ('hash_only', 'store_raw')),
  ADD COLUMN is_synthetic boolean NOT NULL DEFAULT false,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now(),
  ADD CONSTRAINT data_sources_classification_not_sim CHECK (classification <> 'simulation'),
  -- Live ingestion may only be switched on once reuse is confirmed and a dataset is verified accessible.
  ADD CONSTRAINT data_sources_enable_requires_reuse CHECK (
    enabled = false OR (licence IN ('open_licence_confirmed', 'permission_granted')
                        AND access_status = 'dataset_accessible' AND cardinality(allowed_hosts) > 0 AND poll_interval_seconds IS NOT NULL)),
  ADD CONSTRAINT data_sources_credentials_consistent CHECK (auth_required OR credential_env IS NULL);
ALTER TABLE data_sources ALTER COLUMN classification DROP DEFAULT;     -- new sources must state their class explicitly
CREATE TRIGGER data_sources_touch BEFORE UPDATE ON data_sources FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE TABLE dataset_definitions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES data_sources(id) ON DELETE RESTRICT,
  key text NOT NULL,
  name text NOT NULL,
  record_type text NOT NULL,
  hazards text[] NOT NULL DEFAULT '{}',
  expected_geometry text CHECK (expected_geometry IS NULL OR expected_geometry IN ('Point','LineString','Polygon','MultiPolygon','none')),
  unit text,                                  -- canonical stored unit (original unit is kept per record)
  value_bounds jsonb,                         -- per-dataset physical bounds {min,max}; NULL = not asserted (no invented thresholds)
  schema_version text NOT NULL DEFAULT '1',
  url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, key)
);

-- ================================================================ ingestion history, raw metadata, health
CREATE TABLE ingestion_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES data_sources(id),
  dataset_id uuid REFERENCES dataset_definitions(id),
  trigger text NOT NULL CHECK (trigger IN ('scheduled', 'manual', 'import', 'fixture_test')),
  triggered_by uuid REFERENCES profiles(id),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  status run_status NOT NULL DEFAULT 'running',
  http_status integer,
  bytes_received bigint CHECK (bytes_received IS NULL OR bytes_received >= 0),
  content_hash text,
  items_seen integer NOT NULL DEFAULT 0, items_stored integer NOT NULL DEFAULT 0,
  items_duplicate integer NOT NULL DEFAULT 0, items_quarantined integer NOT NULL DEFAULT 0,
  error_class text CHECK (error_class IS NULL OR error_class IN
    ('disabled','missing_credentials','host_not_allowed','tls_failure','timeout','http_error','rate_limited','too_large','bad_content_type','redirect_refused','parse_error','schema_error','network_error','internal')),
  error_detail text CHECK (error_detail IS NULL OR char_length(error_detail) <= 500),
  CHECK (finished_at IS NULL OR finished_at >= started_at)
);
CREATE INDEX ingestion_runs_source_idx ON ingestion_runs (source_id, started_at DESC);

CREATE TABLE raw_payloads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES ingestion_runs(id),
  source_id uuid NOT NULL REFERENCES data_sources(id),
  content_hash text NOT NULL,                 -- sha256 hex of the received bytes
  content_type text, size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  body bytea,                                 -- present only when the source's licence/retention allows it
  received_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source_id, content_hash)
);

CREATE VIEW source_health AS
  SELECT s.id AS source_id, s.organisation, s.name, s.enabled, s.access_status, s.licence, s.classification, s.freshness_window_seconds,
         (SELECT max(started_at) FROM ingestion_runs r WHERE r.source_id = s.id AND r.status NOT IN ('skipped_disabled','skipped_throttled')) AS last_attempt_at,
         (SELECT max(finished_at) FROM ingestion_runs r WHERE r.source_id = s.id AND r.status IN ('succeeded','partial','skipped_unchanged')) AS last_success_at,
         (SELECT count(*) FROM (SELECT status FROM ingestion_runs r WHERE r.source_id = s.id AND r.status NOT IN ('skipped_disabled','skipped_throttled') ORDER BY started_at DESC LIMIT 20) x
            WHERE status = 'failed')::int AS failures_in_last_20,
         (SELECT status FROM ingestion_runs r WHERE r.source_id = s.id AND r.status NOT IN ('skipped_disabled','skipped_throttled') ORDER BY started_at DESC LIMIT 1) AS last_status,
         (SELECT error_class FROM ingestion_runs r WHERE r.source_id = s.id AND r.status NOT IN ('skipped_disabled','skipped_throttled') ORDER BY started_at DESC LIMIT 1) AS last_error_class
  FROM data_sources s;

-- ================================================================ data records: provenance additions
ALTER TABLE data_records
  ADD COLUMN classification source_class,
  ADD COLUMN dataset_id uuid REFERENCES dataset_definitions(id),
  ADD COLUMN run_id uuid REFERENCES ingestion_runs(id),
  ADD COLUMN import_batch_id uuid,
  ADD COLUMN content_hash text,
  ADD COLUMN dataset_version text,
  ADD COLUMN last_verified_at timestamptz,
  ADD COLUMN original_unit text,
  ADD COLUMN station_ref text,                -- station/gauge identifier for point observations
  ADD CONSTRAINT data_records_class_not_sim CHECK (classification IS DISTINCT FROM 'simulation');
-- Backfill-free: Phase 1 tables are empty in all environments created from migrations.
CREATE INDEX data_records_hash_idx ON data_records (source_id, content_hash);
CREATE INDEX data_records_station_idx ON data_records (record_type, station_ref, observed_at DESC) WHERE station_ref IS NOT NULL;

ALTER TABLE ingest_quarantine
  ADD COLUMN run_id uuid REFERENCES ingestion_runs(id),
  ADD COLUMN content_hash text,
  ADD COLUMN status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reprocessed', 'rejected')),
  ADD COLUMN resulting_record_id uuid REFERENCES data_records(id);

CREATE TABLE data_quality_issues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid REFERENCES data_sources(id),
  run_id uuid REFERENCES ingestion_runs(id),
  subject_table text NOT NULL, subject_id uuid,
  code text NOT NULL, severity text NOT NULL CHECK (severity IN ('info', 'warning', 'error')),
  detail text CHECK (detail IS NULL OR char_length(detail) <= 500),
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz, resolved_by uuid REFERENCES profiles(id)
);
CREATE INDEX data_quality_issues_open_idx ON data_quality_issues (source_id, code) WHERE resolved_at IS NULL;

-- ================================================================ official alerts (CAP 1.2 lifecycle)
CREATE TABLE official_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES data_sources(id),
  run_id uuid REFERENCES ingestion_runs(id),
  identifier text NOT NULL,                   -- CAP <identifier>, exactly as published
  sender text NOT NULL,
  sent_at timestamptz NOT NULL,
  status alert_status NOT NULL,
  msg_type alert_msg_type NOT NULL,
  scope text,
  language text,
  category text, event text,
  urgency text, severity text, certainty text,
  effective_at timestamptz, onset_at timestamptz, expires_at timestamptz,
  headline text, description text, instruction text,    -- original text, never rewritten or generated
  is_machine_translation boolean NOT NULL DEFAULT false CHECK (is_machine_translation = false),   -- only original-language text is stored here
  area_desc text,
  geocodes jsonb NOT NULL DEFAULT '[]',                 -- [{system, value}] e.g. LGD district code
  polygon geometry(MultiPolygon, 4326),
  polygon_url text,
  area_ids uuid[] NOT NULL DEFAULT '{}',                -- admin_areas resolved from geocodes (never guessed)
  refs jsonb NOT NULL DEFAULT '[]',                     -- [{sender, identifier, sent}] from <references>
  superseded_by uuid REFERENCES official_alerts(id),
  cancelled_by uuid REFERENCES official_alerts(id),
  content_hash text NOT NULL,
  source_url text,
  ingested_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  licence licence_status NOT NULL DEFAULT 'unknown',
  classification source_class NOT NULL DEFAULT 'official_warning' CHECK (classification = 'official_warning'),
  quality_flags text[] NOT NULL DEFAULT '{}',
  is_synthetic boolean NOT NULL DEFAULT false,          -- test fixtures only; excluded from public views
  UNIQUE (source_id, identifier),
  CHECK (polygon IS NULL OR ST_IsValid(polygon)),
  CHECK (expires_at IS NULL OR effective_at IS NULL OR expires_at > effective_at)
);
CREATE INDEX official_alerts_active_idx ON official_alerts (expires_at) WHERE superseded_by IS NULL AND cancelled_by IS NULL;
CREATE INDEX official_alerts_poly_gix ON official_alerts USING GIST (polygon);
CREATE INDEX official_alerts_areas_gin ON official_alerts USING GIN (area_ids);

-- ================================================================ boundary versioning
ALTER TABLE admin_areas
  ADD COLUMN valid_from date,
  ADD COLUMN valid_to date,
  ADD COLUMN boundary_version text,
  ADD COLUMN boundary_source_note text,
  ADD COLUMN source_crs text,                          -- CRS of the file the geometry came from (stored geometry is always EPSG:4326)
  ADD COLUMN transformation_note text,                 -- every reprojection/simplification, recorded, never silent
  ADD COLUMN import_batch_id uuid,
  ADD CONSTRAINT admin_areas_validity CHECK (valid_to IS NULL OR valid_from IS NULL OR valid_to >= valid_from);
DROP INDEX admin_areas_code_uq;
CREATE UNIQUE INDEX admin_areas_code_live_uq ON admin_areas (code_system, official_code) WHERE official_code IS NOT NULL AND valid_to IS NULL;

ALTER TABLE facilities
  ADD COLUMN official_identifier text,
  ADD COLUMN official_address text,
  ADD COLUMN designation text,                         -- e.g. the official designation order; REQUIRED for verified shelters
  ADD COLUMN designation_reference text,
  ADD COLUMN last_verified_at timestamptz,
  ADD COLUMN import_batch_id uuid,
  ADD COLUMN classification source_class,
  ADD CONSTRAINT facilities_shelter_needs_designation CHECK (kind <> 'shelter' OR verification <> 'verified' OR (designation IS NOT NULL AND designation_reference IS NOT NULL)),
  ADD CONSTRAINT facilities_verified_needs_source CHECK (verification <> 'verified' OR (source_id IS NOT NULL AND location IS NOT NULL AND last_verified_at IS NOT NULL));
CREATE UNIQUE INDEX facilities_official_id_uq ON facilities (source_id, official_identifier) WHERE official_identifier IS NOT NULL;

-- ================================================================ authorised manual imports
CREATE TABLE import_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES data_sources(id),
  kind text NOT NULL CHECK (kind IN ('admin_boundaries', 'facilities', 'data_records')),
  format text NOT NULL CHECK (format IN ('csv', 'json', 'geojson')),
  filename text CHECK (filename IS NULL OR char_length(filename) <= 200),
  content_hash text NOT NULL, size_bytes integer NOT NULL CHECK (size_bytes > 0),
  dataset_version text,
  status import_status NOT NULL,
  created_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  committed_at timestamptz, rolled_back_at timestamptz, rolled_back_by uuid REFERENCES profiles(id),
  summary jsonb NOT NULL DEFAULT '{}',
  UNIQUE (source_id, kind, content_hash, status)
);
ALTER TABLE data_records ADD CONSTRAINT data_records_import_fk FOREIGN KEY (import_batch_id) REFERENCES import_batches(id);
ALTER TABLE admin_areas ADD CONSTRAINT admin_areas_import_fk FOREIGN KEY (import_batch_id) REFERENCES import_batches(id);
ALTER TABLE facilities ADD CONSTRAINT facilities_import_fk FOREIGN KEY (import_batch_id) REFERENCES import_batches(id);

-- ================================================================ permissions
INSERT INTO permissions (key, description) VALUES
  ('data.import', 'Preview and commit authorised manual dataset imports (lands as unverified)'),
  ('data.verify', 'Promote imported/ingested records to verified (must differ from the importer)'),
  ('ingest.run', 'Trigger a read-only ingestion run for an enabled source');
INSERT INTO role_permissions (role_key, permission_key) VALUES
  ('system_admin', 'data.import'), ('system_admin', 'ingest.run'),
  ('state_authority', 'data.import'), ('state_authority', 'data.verify'), ('state_authority', 'ingest.run');
-- NOTE: system_admin is technical and deliberately lacks data.verify: the person who loads data cannot be the only one who vouches for it.

-- ================================================================ guard: only service/worker identities may set 'verified'
-- Closes a Phase 1 gap: RLS let area authorities write facilities directly; nothing stopped them self-labelling 'verified'.
CREATE FUNCTION app.guard_verified() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.verification = 'verified'
     AND (TG_OP = 'INSERT' OR OLD.verification IS DISTINCT FROM 'verified')
     AND current_user NOT IN ('service_role', 'postgres', 'supabase_admin') THEN
    RAISE EXCEPTION 'verification may only be set by the verification workflow' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER facilities_guard_verified BEFORE INSERT OR UPDATE ON facilities FOR EACH ROW EXECUTE FUNCTION app.guard_verified();
CREATE TRIGGER admin_areas_guard_verified BEFORE INSERT OR UPDATE ON admin_areas FOR EACH ROW EXECUTE FUNCTION app.guard_verified();
CREATE TRIGGER data_records_guard_verified BEFORE INSERT OR UPDATE ON data_records FOR EACH ROW EXECUTE FUNCTION app.guard_verified();
CREATE TRIGGER resources_guard_verified BEFORE INSERT OR UPDATE ON resources FOR EACH ROW EXECUTE FUNCTION app.guard_verified();

-- ================================================================ spatial lookups
-- Deepest CURRENT verified area(s) covering a point. Several rows at the same level mean overlapping boundaries:
-- callers must treat that as ambiguous, never pick one silently.
CREATE FUNCTION app.areas_at_point(lng double precision, lat double precision)
RETURNS TABLE (id uuid, level admin_level, name text, official_code text, depth int) LANGUAGE sql STABLE AS $$
  WITH RECURSIVE chain AS (
    SELECT a.id, a.parent_id, 0 AS depth FROM admin_areas a
     WHERE a.geom IS NOT NULL AND a.valid_to IS NULL AND a.verification = 'verified'
       AND ST_Covers(a.geom, ST_SetSRID(ST_MakePoint(lng, lat), 4326))
  )
  SELECT a.id, a.level, a.name, a.official_code,
         CASE a.level WHEN 'state' THEN 1 WHEN 'district' THEN 2 WHEN 'taluk' THEN 3 WHEN 'urban_local_body' THEN 3 WHEN 'ward' THEN 4 ELSE 5 END
  FROM chain c JOIN admin_areas a ON a.id = c.id ORDER BY 5 DESC, a.name
$$;

-- ================================================================ least-privilege ingestion role
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ingest_worker') THEN CREATE ROLE ingest_worker NOLOGIN NOINHERIT NOBYPASSRLS; END IF;
END $$;
GRANT USAGE ON SCHEMA public, app TO ingest_worker;
GRANT SELECT ON data_sources, dataset_definitions, admin_areas, facilities TO ingest_worker;
GRANT SELECT, INSERT, UPDATE ON ingestion_runs TO ingest_worker;
GRANT INSERT ON raw_payloads, data_quality_issues, ingest_quarantine TO ingest_worker;
GRANT SELECT (id, source_id, content_hash) ON raw_payloads TO ingest_worker;   -- needed for ON CONFLICT dedup; bodies are not readable
GRANT SELECT ON ingest_quarantine, data_records, official_alerts TO ingest_worker;
GRANT INSERT ON data_records TO ingest_worker;
GRANT INSERT, UPDATE (superseded_by, cancelled_by, last_seen_at, area_ids, quality_flags) ON official_alerts TO ingest_worker;
GRANT EXECUTE ON FUNCTION app.areas_at_point(double precision, double precision) TO ingest_worker, anon, authenticated;
-- The worker never touches users, roles, reports, notifications, simulation, imports or the audit log.

-- ================================================================ privileges and RLS for new objects
REVOKE ALL ON dataset_definitions, ingestion_runs, raw_payloads, data_quality_issues, official_alerts, import_batches FROM PUBLIC, anon, authenticated;
-- Source registry: public transparency view WITHOUT credential names, contacts or internal notes; base table is admin-only.
REVOKE SELECT ON data_sources FROM anon, authenticated;
DROP POLICY sources_public_read ON data_sources;
CREATE VIEW public_data_sources AS
  SELECT id, organisation, name, classification, website, dataset_url, description, access_method, geographic_coverage, temporal_coverage,
         access_status, access_verified_on, licence, licence_note, update_cadence_note, known_limitations, enabled, is_synthetic
  FROM data_sources WHERE is_synthetic = false;
CREATE VIEW public_dataset_definitions AS
  SELECT d.id, d.source_id, d.key, d.name, d.record_type, d.hazards, d.expected_geometry, d.unit, d.url
  FROM dataset_definitions d JOIN data_sources s ON s.id = d.source_id WHERE s.is_synthetic = false;
-- Alerts: only licence-cleared, real (non-synthetic), non-exercise, still-current messages are public.
CREATE VIEW public_alerts AS
  SELECT id, source_id, identifier, sender, sent_at, status, msg_type, language, category, event, urgency, severity, certainty,
         effective_at, onset_at, expires_at, headline, description, instruction, area_desc, geocodes, area_ids, polygon, source_url,
         superseded_by, cancelled_by, ingested_at, last_seen_at
  FROM official_alerts
  WHERE is_synthetic = false AND licence IN ('open_licence_confirmed', 'permission_granted');
CREATE VIEW public_active_alerts AS
  SELECT * FROM public_alerts
  WHERE status = 'actual' AND msg_type IN ('alert', 'update') AND superseded_by IS NULL AND cancelled_by IS NULL
    AND expires_at IS NOT NULL AND expires_at > now() AND (effective_at IS NULL OR effective_at <= now() + interval '24 hours');
GRANT SELECT ON public_data_sources, public_dataset_definitions, public_alerts, public_active_alerts TO anon, authenticated;
-- source_health is read through the service role after an explicit permission check (the view runs as its owner).
GRANT SELECT ON data_sources, dataset_definitions, ingestion_runs, data_quality_issues, official_alerts, import_batches TO authenticated;   -- narrowed by RLS below

ALTER TABLE dataset_definitions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ingestion_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE raw_payloads ENABLE ROW LEVEL SECURITY;
ALTER TABLE data_quality_issues ENABLE ROW LEVEL SECURITY;
ALTER TABLE official_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE import_batches ENABLE ROW LEVEL SECURITY;

CREATE POLICY sources_admin_read ON data_sources FOR SELECT TO authenticated USING (app.has_global_permission('datasources.manage'));
CREATE POLICY datasets_admin_read ON dataset_definitions FOR SELECT TO authenticated USING (app.has_global_permission('datasources.manage'));
CREATE POLICY runs_admin_read ON ingestion_runs FOR SELECT TO authenticated USING (app.has_global_permission('datasources.manage'));
CREATE POLICY quality_admin_read ON data_quality_issues FOR SELECT TO authenticated USING (app.has_global_permission('datasources.manage'));
CREATE POLICY alerts_admin_read ON official_alerts FOR SELECT TO authenticated USING (app.has_global_permission('datasources.manage'));
CREATE POLICY imports_admin_read ON import_batches FOR SELECT TO authenticated
  USING (app.has_global_permission('data.import') OR app.has_global_permission('data.verify'));
-- raw_payloads: no policy for authenticated => not readable through the API role at all.
-- The views above run as the migration owner and read through RLS on purpose.

CREATE POLICY worker_sources ON data_sources FOR SELECT TO ingest_worker USING (true);
CREATE POLICY worker_datasets ON dataset_definitions FOR SELECT TO ingest_worker USING (true);
CREATE POLICY worker_runs ON ingestion_runs FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_raw ON raw_payloads FOR INSERT TO ingest_worker WITH CHECK (true);
CREATE POLICY worker_raw_read ON raw_payloads FOR SELECT TO ingest_worker USING (true);
CREATE POLICY worker_quality ON data_quality_issues FOR INSERT TO ingest_worker WITH CHECK (true);
CREATE POLICY worker_alerts ON official_alerts FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_records_read ON data_records FOR SELECT TO ingest_worker USING (true);
CREATE POLICY worker_records_ins ON data_records FOR INSERT TO ingest_worker WITH CHECK (verification IN ('unverified', 'conflicting', 'quarantined'));
CREATE POLICY worker_quarantine ON ingest_quarantine FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_areas_read ON admin_areas FOR SELECT TO ingest_worker USING (true);
CREATE POLICY worker_facilities_read ON facilities FOR SELECT TO ingest_worker USING (true);

GRANT SELECT, INSERT, UPDATE ON data_sources, dataset_definitions, import_batches, ingestion_runs, raw_payloads, data_quality_issues, official_alerts TO service_role;
GRANT UPDATE ON data_records, ingest_quarantine, admin_areas, facilities TO service_role;
GRANT INSERT ON data_records, ingest_quarantine, admin_areas, facilities TO service_role;
GRANT SELECT ON source_health, public_alerts, public_active_alerts, public_data_sources, public_dataset_definitions TO service_role;
