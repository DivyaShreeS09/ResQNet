-- Phase 2B: jurisdiction-scoped data permissions, address-only facilities, licence-gated public facilities,
-- and a dataset evidence register whose acquisition stages are recorded separately (never one "verified" flag).

-- ================================================================ jurisdiction scope for data operations
-- NULL scope = statewide / national dataset. A district-level assignment must never authorise a statewide action.
ALTER TABLE data_sources   ADD COLUMN scope_area_id uuid REFERENCES admin_areas(id);
ALTER TABLE import_batches ADD COLUMN scope_area_id uuid REFERENCES admin_areas(id);
CREATE INDEX import_batches_scope_idx ON import_batches (scope_area_id);

-- May `uid` exercise `perm` for data scoped to `scope`?
--   * technical assignments (area_id NULL, e.g. system_admin) cover every scope;
--   * a statewide scope (NULL) needs an assignment whose area is the STATE;
--   * an area scope needs an assignment whose area covers it (itself or an ancestor).
-- Assignments must be active, in date, and the account active. Evaluated server-side from database state only.
CREATE FUNCTION app.user_may(uid uuid, perm text, scope uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM user_role_assignments a
    JOIN profiles p ON p.id = a.user_id AND p.status = 'active'
    JOIN role_permissions rp ON rp.role_key = a.role_key AND rp.permission_key = perm
    LEFT JOIN admin_areas aa ON aa.id = a.area_id
    WHERE a.user_id = uid AND a.status = 'active'
      AND a.valid_from <= now() AND (a.valid_until IS NULL OR a.valid_until > now())
      AND (
        a.area_id IS NULL
        OR (scope IS NULL AND aa.level = 'state')
        OR (scope IS NOT NULL AND app.area_covers(a.area_id, scope))
      )
  )
$$;
REVOKE ALL ON FUNCTION app.user_may(uuid, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.user_may(uuid, text, uuid) TO service_role;

-- ================================================================ facilities: address-only records, registered capacity
-- A relief centre published only with an address stays address-only: location NULL, never geocoded by us.
-- Registered capacity is a figure the source published; it is NOT live availability and never feeds capacity_available.
ALTER TABLE facilities
  ADD COLUMN registered_capacity integer CHECK (registered_capacity IS NULL OR registered_capacity >= 0),
  ADD COLUMN registered_capacity_note text,
  ADD COLUMN source_attributes jsonb NOT NULL DEFAULT '{}'::jsonb;   -- source-native references (e.g. GCC zone / ward / serial); not LGD codes

-- Public facilities additionally require a licence-cleared source (verified alone is not enough).
CREATE OR REPLACE VIEW public_facilities AS
  SELECT f.id, f.kind, f.name, f.area_id, f.location, f.verification, f.operational_status,
         f.capacity_total, f.capacity_available, f.capacity_as_of, f.source_id, f.updated_at
  FROM facilities f JOIN data_sources s ON s.id = f.source_id
  WHERE f.verification = 'verified' AND s.licence IN ('open_licence_confirmed', 'permission_granted') AND s.is_synthetic = false;

-- ================================================================ dataset evidence register
CREATE TYPE temporal_class AS ENUM ('current_observation', 'forecast', 'warning', 'reference', 'historical');
CREATE TABLE dataset_evidence (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{2,80}$'),
  source_id uuid REFERENCES data_sources(id),
  title text NOT NULL,
  authority text NOT NULL,
  landing_url text NOT NULL,
  access_url text,                                  -- exact download / API endpoint, only if actually verified
  file_name text,
  format text,
  schema_summary text,
  record_count integer CHECK (record_count IS NULL OR record_count >= 0),
  expected_record_count integer CHECK (expected_record_count IS NULL OR expected_record_count >= 0),
  expected_count_basis text,                        -- where an independent denominator comes from; NULL = none exists
  geographic_coverage text,
  publication_date date,
  latest_observation date,
  update_frequency text,
  temporal_class temporal_class NOT NULL,
  hazards text[] NOT NULL DEFAULT '{}',
  licence licence_status NOT NULL DEFAULT 'unknown',
  licence_evidence text,
  licence_url text,
  attribution text,
  redistribution_note text,
  file_sha256 text CHECK (file_sha256 IS NULL OR file_sha256 ~ '^[0-9a-f]{64}$'),
  quality jsonb NOT NULL DEFAULT '{}'::jsonb,
  missing_fields text[] NOT NULL DEFAULT '{}',
  intended_use text,
  limitations text,
  required_action text,                             -- what unblocks it, if blocked
  -- Stages are independent timestamps. NULL = not achieved.
  discovered_at timestamptz NOT NULL DEFAULT now(),
  access_verified_at timestamptz,
  licence_checked_at timestamptz,                   -- evidence was read; licence column says what it permits
  downloaded_at timestamptz,
  schema_validated_at timestamptz,
  quality_validated_at timestamptz,
  imported_at timestamptz,
  approved_at timestamptz,
  approved_for text[] NOT NULL DEFAULT '{}',
  blocked_reason text,
  rejected_reason text,
  import_batch_id uuid REFERENCES import_batches(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- A stage cannot be claimed without the evidence that precedes it.
  CHECK (downloaded_at IS NULL OR (access_verified_at IS NOT NULL AND file_sha256 IS NOT NULL)),
  CHECK (schema_validated_at IS NULL OR downloaded_at IS NOT NULL),
  CHECK (quality_validated_at IS NULL OR schema_validated_at IS NOT NULL),
  CHECK (imported_at IS NULL OR quality_validated_at IS NOT NULL),
  CHECK (approved_at IS NULL OR (imported_at IS NOT NULL AND licence_checked_at IS NOT NULL
         AND licence IN ('open_licence_confirmed', 'permission_granted') AND cardinality(approved_for) > 0)),
  CHECK (rejected_reason IS NULL OR approved_at IS NULL),
  CHECK (expected_record_count IS NULL OR expected_count_basis IS NOT NULL)
);
CREATE INDEX dataset_evidence_source_idx ON dataset_evidence (source_id);
ALTER TABLE dataset_evidence ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON dataset_evidence FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON dataset_evidence TO service_role;

-- Public transparency view: what stage each dataset has genuinely reached. No file hashes of restricted material, no action notes.
CREATE VIEW public_dataset_evidence AS
  SELECT slug, title, authority, landing_url, format, geographic_coverage, publication_date, latest_observation, update_frequency, temporal_class, hazards,
         licence, attribution, record_count, intended_use, limitations,
         (access_verified_at IS NOT NULL) AS access_verified, (licence_checked_at IS NOT NULL) AS licence_checked, (downloaded_at IS NOT NULL) AS downloaded,
         (schema_validated_at IS NOT NULL) AS schema_validated, (quality_validated_at IS NOT NULL) AS quality_validated, (imported_at IS NOT NULL) AS imported,
         (approved_at IS NOT NULL) AS approved, approved_for, (blocked_reason IS NOT NULL) AS blocked, (rejected_reason IS NOT NULL) AS rejected
  FROM dataset_evidence;
GRANT SELECT ON public_dataset_evidence TO anon, authenticated, service_role;

-- ================================================================ REST API connector support
-- Declarative mapping from a source's field names to our observation shape. NULL until a person has seen the real fields.
ALTER TABLE dataset_definitions ADD COLUMN field_map jsonb;
-- What the source said it holds, next to what we actually retrieved (items_seen). A gap is reported, never hidden.
ALTER TABLE ingestion_runs ADD COLUMN items_available integer CHECK (items_available IS NULL OR items_available >= 0);
