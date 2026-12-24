-- Phase 2D: which published files the refresh job watches, and what it last saw. Conditional-request state, health and freshness.
CREATE TABLE hydro_resources (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source_id uuid NOT NULL REFERENCES data_sources(id) ON DELETE RESTRICT,
  quantity hydro_quantity NOT NULL,
  resource_url text NOT NULL CHECK (resource_url ~ '^https://'),
  file_name text NOT NULL,
  resource_id text,
  etag text, last_modified_header text,                         -- from the last successful full download, for conditional requests
  last_checked_at timestamptz, last_changed_at timestamptz, last_snapshot_id uuid REFERENCES hydro_snapshots(id),
  last_http_status integer, last_error_class text, consecutive_failures integer NOT NULL DEFAULT 0 CHECK (consecutive_failures >= 0),
  UNIQUE (source_id, resource_url)
);
ALTER TABLE hydro_resources ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON hydro_resources TO service_role;
GRANT SELECT ON hydro_resources TO authenticated;
CREATE POLICY hydro_res_read ON hydro_resources FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));

-- The scheduled refresh runs as the least-privilege ingestion worker (same pattern as the other ingestion tables).
GRANT SELECT, INSERT, UPDATE ON hydro_snapshots, hydro_stations, hydro_station_versions, hydro_station_aliases, hydro_resources TO ingest_worker;
GRANT SELECT, INSERT ON hydro_observations, hydro_rejects TO ingest_worker;
GRANT USAGE ON SEQUENCE hydro_rejects_id_seq, hydro_provisional_seq TO ingest_worker;
CREATE POLICY worker_hydro_snap ON hydro_snapshots FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_hydro_stn ON hydro_stations FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_hydro_ver ON hydro_station_versions FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_hydro_ali ON hydro_station_aliases FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_hydro_res ON hydro_resources FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_hydro_obs ON hydro_observations FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
CREATE POLICY worker_hydro_rej ON hydro_rejects FOR ALL TO ingest_worker USING (true) WITH CHECK (true);
