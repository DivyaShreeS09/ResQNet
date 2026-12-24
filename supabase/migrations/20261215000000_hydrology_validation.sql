-- Phase 2C: hydrological telemetry (rainfall gauges, river water-level gauges) acquired from the National Water Data Portal.
--
-- Why dedicated tables: these are station time series (hundreds of thousands of rows), not discrete alerts or facilities. They keep
-- the same provenance model as everything else (data_sources, dataset_evidence, verification_status, snapshot hash) but do NOT
-- force an unconfirmed local clock time into a UTC timestamptz. observed_local is "timestamp without time zone" on purpose:
-- the publisher has not stated the timezone, so no conversion is performed or implied. Nothing here is public: there is no anon
-- grant and no public view; only holders of hydrology.validation.read (through the API) can read it.

INSERT INTO permissions (key, description) VALUES
  ('hydrology.validation.read', 'Read UNAPPROVED hydrological telemetry held for validation (stations, series, coverage)')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (role_key, permission_key) VALUES
  ('system_admin', 'hydrology.validation.read'), ('state_authority', 'hydrology.validation.read')
ON CONFLICT DO NOTHING;

CREATE TYPE hydro_quantity AS ENUM ('rainfall_mm', 'river_water_level_m');

-- One row per downloaded file version. The hash makes imports idempotent and a changed upstream file a NEW snapshot.
CREATE TABLE hydro_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES data_sources(id),
  quantity hydro_quantity NOT NULL,
  resource_id text,                              -- portal resource id, as published in the download URL
  file_name text NOT NULL,
  file_sha256 text NOT NULL CHECK (file_sha256 ~ '^[0-9a-f]{64}$'),
  file_bytes bigint NOT NULL CHECK (file_bytes >= 0),
  source_url text NOT NULL,
  source_last_modified timestamptz,              -- HTTP Last-Modified of the download, when sent
  retrieved_at timestamptz NOT NULL,
  timezone_status text NOT NULL DEFAULT 'unconfirmed' CHECK (timezone_status IN ('unconfirmed', 'confirmed_ist', 'confirmed_utc')),
  rows_total integer,                            -- data rows in the file (header excluded)
  rows_imported integer NOT NULL DEFAULT 0,
  rows_duplicate integer NOT NULL DEFAULT 0,
  rows_rejected integer NOT NULL DEFAULT 0,
  rows_flagged integer NOT NULL DEFAULT 0,       -- imported but carrying a quality flag
  checkpoint_row integer NOT NULL DEFAULT 0,     -- last data row fully processed; an interrupted import resumes after it
  status text NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'complete', 'failed')),
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  note text,
  UNIQUE (source_id, file_sha256)
);

CREATE TABLE hydro_stations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES data_sources(id),
  quantity hydro_quantity NOT NULL,
  station_key text NOT NULL,                     -- lower(trim(name)) || '|' || district LGD code. The files publish NO station id.
  name text NOT NULL,                            -- trimmed; stray whitespace in the published name is not part of the identity
  lgd_state_code integer,
  lgd_district_code integer,
  district_name text,                            -- as published; NOT a verified administrative boundary
  tehsil text, river text, basin text, local_river text,
  location geometry(Point, 4326),                -- WGS84 as published (datum/CRS not stated by the publisher)
  position_variants jsonb NOT NULL DEFAULT '[]', -- every distinct (lat, lon) seen, with the snapshot it first appeared in
  gauge jsonb NOT NULL DEFAULT '{}',             -- river gauges: discharge flag, RL of zero gauge, "MeanSeaLevel" exactly as published
  area_id uuid REFERENCES admin_areas(id),       -- only from app.attribute_point() against VERIFIED boundaries; NULL until then
  first_observed_local timestamp, last_observed_local timestamp,
  CHECK (location IS NULL OR ST_IsValid(location)),
  UNIQUE (source_id, quantity, station_key)
);
CREATE INDEX hydro_stations_geom_idx ON hydro_stations USING gist (location);
CREATE INDEX hydro_stations_district_idx ON hydro_stations (lgd_district_code);

CREATE TABLE hydro_observations (
  station_id uuid NOT NULL REFERENCES hydro_stations(id) ON DELETE RESTRICT,
  quantity hydro_quantity NOT NULL,
  observed_local timestamp NOT NULL,             -- wall-clock exactly as published; timezone UNCONFIRMED (see hydro_snapshots.timezone_status)
  value double precision NOT NULL,               -- original unit: mm for rainfall, metres for water level
  snapshot_id uuid NOT NULL REFERENCES hydro_snapshots(id),
  source_row integer NOT NULL,
  flags text[] NOT NULL DEFAULT '{}',
  verification verification_status NOT NULL DEFAULT 'unverified',
  PRIMARY KEY (station_id, quantity, observed_local)
);
CREATE INDEX hydro_obs_time_idx ON hydro_observations (quantity, observed_local);
CREATE INDEX hydro_obs_snapshot_idx ON hydro_observations (snapshot_id);
-- Absence of a row means "not published", never zero: the rainfall files contain no zero values at all.

CREATE TABLE hydro_rejects (
  id bigserial PRIMARY KEY,
  snapshot_id uuid NOT NULL REFERENCES hydro_snapshots(id),
  source_row integer NOT NULL,
  reason_codes text[] NOT NULL CHECK (cardinality(reason_codes) > 0),
  raw_line text NOT NULL CHECK (char_length(raw_line) <= 2000),
  detail jsonb NOT NULL DEFAULT '{}',
  UNIQUE (snapshot_id, source_row)
);

-- Access: no anon, no authenticated table grants. The API reads through the service role after checking hydrology.validation.read.
ALTER TABLE hydro_snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE hydro_stations ENABLE ROW LEVEL SECURITY;
ALTER TABLE hydro_observations ENABLE ROW LEVEL SECURITY;
ALTER TABLE hydro_rejects ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON hydro_snapshots, hydro_stations TO service_role;
GRANT SELECT, INSERT ON hydro_observations, hydro_rejects TO service_role;
GRANT USAGE ON SEQUENCE hydro_rejects_id_seq TO service_role;

-- Authenticated users may read ONLY if they hold the validation permission (defence in depth; the API is the normal path).
GRANT SELECT ON hydro_snapshots, hydro_stations, hydro_observations, hydro_rejects TO authenticated;
CREATE POLICY hydro_snap_read ON hydro_snapshots FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_stn_read ON hydro_stations FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_obs_read ON hydro_observations FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_rej_read ON hydro_rejects FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
