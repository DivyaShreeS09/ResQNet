-- Phase 2D: station identity registry (versioned), immutable measurements, separate quality assessments.
-- Government station identifiers have NOT been found for these stations; internal ids are provisional and say so.

-- 1. Station identity -------------------------------------------------------------------------------------------------
CREATE SEQUENCE hydro_provisional_seq;
ALTER TABLE hydro_stations
  ADD COLUMN provisional_id text,
  ADD COLUMN government_station_id text,               -- only from an authoritative source; null until one is found
  ADD COLUMN government_id_source text,
  ADD COLUMN identity_status text NOT NULL DEFAULT 'provisional' CHECK (identity_status IN ('provisional', 'reviewed', 'conflict', 'merged')),
  ADD COLUMN merged_into uuid REFERENCES hydro_stations(id),
  ADD COLUMN identity_reviewed_by uuid REFERENCES profiles(id),
  ADD COLUMN identity_reviewed_at timestamptz,
  ADD COLUMN identity_note text;
UPDATE hydro_stations SET provisional_id = 'PROV-' || CASE quantity WHEN 'rainfall_mm' THEN 'R' ELSE 'W' END || '-' || lpad(nextval('hydro_provisional_seq')::text, 5, '0') WHERE provisional_id IS NULL;
ALTER TABLE hydro_stations ALTER COLUMN provisional_id SET NOT NULL;
ALTER TABLE hydro_stations ALTER COLUMN provisional_id SET DEFAULT 'PROV-X-' || lpad(nextval('hydro_provisional_seq')::text, 5, '0');
CREATE UNIQUE INDEX hydro_stations_prov_uq ON hydro_stations (provisional_id);
CREATE UNIQUE INDEX hydro_stations_govid_uq ON hydro_stations (government_id_source, government_station_id) WHERE government_station_id IS NOT NULL;
-- A merge needs a named reviewer and a target; a government id needs its source. Nothing merges automatically.
ALTER TABLE hydro_stations ADD CONSTRAINT hydro_identity_merge_chk CHECK (identity_status <> 'merged' OR (merged_into IS NOT NULL AND identity_reviewed_by IS NOT NULL AND identity_reviewed_at IS NOT NULL AND merged_into <> id));
ALTER TABLE hydro_stations ADD CONSTRAINT hydro_identity_govid_chk CHECK (government_station_id IS NULL OR government_id_source IS NOT NULL);
ALTER TABLE hydro_stations ADD CONSTRAINT hydro_identity_reviewed_chk CHECK (identity_status NOT IN ('reviewed', 'merged') OR (identity_reviewed_by IS NOT NULL AND identity_reviewed_at IS NOT NULL));

-- One row per station per file in which it appears: the metadata exactly as that file published it.
CREATE TABLE hydro_station_versions (
  station_id uuid NOT NULL REFERENCES hydro_stations(id) ON DELETE RESTRICT,
  snapshot_id uuid NOT NULL REFERENCES hydro_snapshots(id) ON DELETE RESTRICT,
  name_as_published text NOT NULL,
  district_name text, tehsil text, river text, basin text, local_river text,
  lat double precision NOT NULL, lon double precision NOT NULL,
  gauge jsonb NOT NULL DEFAULT '{}',
  rows_in_snapshot integer NOT NULL DEFAULT 0,
  first_local timestamp, last_local timestamp,
  PRIMARY KEY (station_id, snapshot_id)
);
CREATE TABLE hydro_station_aliases (
  station_id uuid NOT NULL REFERENCES hydro_stations(id) ON DELETE RESTRICT,
  alias text NOT NULL,                                  -- the name text exactly as published (case and whitespace preserved)
  snapshot_id uuid NOT NULL REFERENCES hydro_snapshots(id) ON DELETE RESTRICT,
  rows integer NOT NULL DEFAULT 0,
  PRIMARY KEY (station_id, alias, snapshot_id)
);
-- Possible identity problems found by analysis. They are findings for a human reviewer, never automatic merges.
CREATE TABLE hydro_identity_findings (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('name_text_variants', 'position_changed', 'same_position_different_names', 'same_base_name_same_district', 'same_name_different_districts')),
  station_ids uuid[] NOT NULL CHECK (cardinality(station_ids) > 0),
  detail jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed_distinct', 'reviewed_same', 'dismissed')),
  detected_at timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid REFERENCES profiles(id), reviewed_at timestamptz,
  CHECK (status = 'open' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE UNIQUE INDEX hydro_findings_uq ON hydro_identity_findings (kind, station_ids);

-- Every observation points at the version of its station in the file that supplied it. NOT VALID: existing rows are
-- backfilled by scripts/acquire/backfill-station-versions.ts and the constraint is then validated; new rows are checked now.
ALTER TABLE hydro_observations ADD CONSTRAINT hydro_obs_version_fk FOREIGN KEY (station_id, snapshot_id) REFERENCES hydro_station_versions (station_id, snapshot_id) NOT VALID;

-- 2. Measurements are immutable ---------------------------------------------------------------------------------------
-- Value, time, station, snapshot and source row can never change, and a measurement can never be deleted. Quality
-- assessments live in separate tables. (A database superuser can still disable triggers: tamper-evident, not tamper-proof.)
CREATE FUNCTION hydro_obs_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'hydro_observations rows are immutable and cannot be deleted' USING ERRCODE = '42501'; END IF;
  IF NEW.station_id IS DISTINCT FROM OLD.station_id OR NEW.quantity IS DISTINCT FROM OLD.quantity OR NEW.observed_local IS DISTINCT FROM OLD.observed_local
     OR NEW.value IS DISTINCT FROM OLD.value OR NEW.snapshot_id IS DISTINCT FROM OLD.snapshot_id OR NEW.source_row IS DISTINCT FROM OLD.source_row OR NEW.flags IS DISTINCT FROM OLD.flags THEN
    RAISE EXCEPTION 'hydro_observations measurements and import flags are immutable' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hydro_obs_immutable_upd BEFORE UPDATE ON hydro_observations FOR EACH ROW EXECUTE FUNCTION hydro_obs_immutable();
CREATE TRIGGER hydro_obs_immutable_del BEFORE DELETE ON hydro_observations FOR EACH ROW EXECUTE FUNCTION hydro_obs_immutable();

-- 3. Quality assessments (separate from the measurements) -----------------------------------------------------------------
-- Which assessment run produced a row, so results are reproducible and re-runs never overwrite history silently.
CREATE TABLE hydro_quality_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  started_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz,
  method_version text NOT NULL,
  observations_assessed bigint, stations_assessed integer,
  note text
);
CREATE TABLE hydro_station_quality (
  run_id uuid NOT NULL REFERENCES hydro_quality_runs(id) ON DELETE CASCADE,
  station_id uuid NOT NULL REFERENCES hydro_stations(id) ON DELETE RESTRICT,
  quantity hydro_quantity NOT NULL,
  observations integer NOT NULL, first_local timestamp, last_local timestamp, days_with_data integer,
  median_interval_min double precision, p95_interval_min double precision, share_exactly_hourly double precision,
  off_hour_rows integer NOT NULL DEFAULT 0, flagged_rows integer NOT NULL DEFAULT 0,
  longest_gap_hours double precision, longest_gap_from timestamp, longest_gap_to timestamp,
  gaps_over_24h integer NOT NULL DEFAULT 0, largest_gaps jsonb NOT NULL DEFAULT '[]',
  value_min double precision, value_p50 double precision, value_p95 double precision, value_p99 double precision, value_max double precision,
  rows_over_review_level integer NOT NULL DEFAULT 0,
  distinct_positions integer NOT NULL DEFAULT 1, max_position_shift_m double precision, name_text_variants integer NOT NULL DEFAULT 1,
  snapshots integer NOT NULL DEFAULT 1,
  yearly jsonb NOT NULL DEFAULT '[]', monthly jsonb NOT NULL DEFAULT '[]',
  PRIMARY KEY (run_id, station_id)
);
-- Evidence per reading that needs scientific review. 'assessment' stays 'unresolved' unless evidence supports a stated cause.
CREATE TABLE hydro_quality_flags (
  run_id uuid NOT NULL REFERENCES hydro_quality_runs(id) ON DELETE CASCADE,
  station_id uuid NOT NULL REFERENCES hydro_stations(id) ON DELETE RESTRICT,
  quantity hydro_quantity NOT NULL,
  observed_local timestamp NOT NULL,
  value double precision NOT NULL,
  flag text NOT NULL CHECK (flag IN ('rainfall_above_review_level')),
  assessment text NOT NULL DEFAULT 'unresolved' CHECK (assessment IN ('unresolved')),
  evidence jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (run_id, station_id, quantity, observed_local, flag)
);
CREATE INDEX hydro_qflags_station_idx ON hydro_quality_flags (station_id, observed_local);

-- 4. Access: same rule as the other hydrology tables (service role for the API; authenticated only with the permission) ------
ALTER TABLE hydro_station_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE hydro_station_aliases ENABLE ROW LEVEL SECURITY;
ALTER TABLE hydro_identity_findings ENABLE ROW LEVEL SECURITY;
ALTER TABLE hydro_quality_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE hydro_station_quality ENABLE ROW LEVEL SECURITY;
ALTER TABLE hydro_quality_flags ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON hydro_station_versions, hydro_quality_runs TO service_role;
GRANT SELECT, INSERT, UPDATE ON hydro_station_aliases TO service_role;
GRANT SELECT, INSERT ON hydro_station_quality, hydro_quality_flags TO service_role;
GRANT SELECT, INSERT, UPDATE ON hydro_identity_findings TO service_role;
GRANT USAGE ON SEQUENCE hydro_provisional_seq, hydro_identity_findings_id_seq TO service_role;
GRANT SELECT ON hydro_station_versions, hydro_station_aliases, hydro_identity_findings, hydro_quality_runs, hydro_station_quality, hydro_quality_flags TO authenticated;
CREATE POLICY hydro_ver_read ON hydro_station_versions FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_ali_read ON hydro_station_aliases FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_fnd_read ON hydro_identity_findings FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_qrun_read ON hydro_quality_runs FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_qst_read ON hydro_station_quality FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_qfl_read ON hydro_quality_flags FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
-- hydro_stations identity columns are changed only by the service role (the API will gate any review action by permission).
