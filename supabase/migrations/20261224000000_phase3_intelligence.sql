-- Phase 3: publisher revisions, supplementary hazard records, historical event registry, and citizen report follow-up.

-- 1. Readings the publisher later withdrew or changed ---------------------------------------------------------------------
-- hydro_observations stays immutable: a withdrawn reading is kept and described here, for a person to review.
CREATE TABLE hydro_revisions (
  id bigserial PRIMARY KEY,
  station_id uuid NOT NULL REFERENCES hydro_stations(id) ON DELETE RESTRICT,
  quantity hydro_quantity NOT NULL,
  observed_local timestamp NOT NULL,
  kind text NOT NULL CHECK (kind IN ('withdrawn', 'revised')),
  held_value double precision NOT NULL,
  published_value double precision,                                  -- the publisher's new value; null when withdrawn
  snapshot_id uuid NOT NULL REFERENCES hydro_snapshots(id) ON DELETE RESTRICT,   -- the file in which the change was seen
  detected_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'reviewed')),
  reviewed_by uuid REFERENCES profiles(id), reviewed_at timestamptz, review_note text CHECK (char_length(review_note) <= 500),
  CHECK ((kind = 'withdrawn') = (published_value IS NULL)),
  CHECK (status = 'open' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL AND review_note IS NOT NULL)),
  UNIQUE NULLS NOT DISTINCT (station_id, quantity, observed_local, kind, published_value)
);
CREATE INDEX hydro_observations_time_idx ON hydro_observations (observed_local);   -- date-range lookups across all stations (events, day map)
ALTER TABLE hydro_revisions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON hydro_revisions TO service_role;
GRANT SELECT, INSERT ON hydro_revisions TO ingest_worker;
GRANT USAGE ON SEQUENCE hydro_revisions_id_seq TO service_role, ingest_worker;
GRANT SELECT ON hydro_revisions TO authenticated;
CREATE POLICY hydro_rev_read ON hydro_revisions FOR SELECT TO authenticated USING (app.has_any_permission('hydrology.validation.read'));
CREATE POLICY hydro_rev_worker_read ON hydro_revisions FOR SELECT TO ingest_worker USING (true);
CREATE POLICY hydro_rev_worker_add ON hydro_revisions FOR INSERT TO ingest_worker WITH CHECK (status = 'open');

-- 2. Hazard intelligence (historical and supplementary records) ---------------------------------------------------------------
INSERT INTO permissions (key, description) VALUES ('intel.read', 'Read historical and supplementary hazard intelligence (not operational warnings)') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions (role_key, permission_key) VALUES ('system_admin', 'intel.read'), ('state_authority', 'intel.read'), ('district_authority', 'intel.read') ON CONFLICT DO NOTHING;

CREATE TABLE hazard_records (
  source_id uuid NOT NULL REFERENCES data_sources(id) ON DELETE RESTRICT,
  record_id text NOT NULL,                                           -- the publisher's id, or a stable key built from its fields
  kind text NOT NULL CHECK (kind IN ('earthquake', 'cyclone_position', 'tsunami_observation', 'fire_detection')),
  observed_at timestamptz,                                           -- null when the publisher gives only a date
  observed_on date NOT NULL,
  location geometry(Point, 4326) NOT NULL,
  properties jsonb NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (source_id, record_id)
);
CREATE INDEX hazard_records_kind_idx ON hazard_records (kind, observed_on);
CREATE INDEX hazard_records_geom_idx ON hazard_records USING gist (location);

CREATE TABLE hazard_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  hazards text[] NOT NULL CHECK (cardinality(hazards) > 0),
  starts_on date NOT NULL, ends_on date NOT NULL, dates_basis text NOT NULL,
  areas text[] NOT NULL CHECK (cardinality(areas) > 0),
  facts jsonb NOT NULL,                                              -- [{statement, ref}] : every statement names its reference
  uncertainty text NOT NULL,
  cyclone_sid text,                                                  -- link to IBTrACS positions
  evidence jsonb NOT NULL DEFAULT '{}',
  CHECK (ends_on >= starts_on)
);
CREATE TABLE hazard_event_references (
  event_id uuid NOT NULL REFERENCES hazard_events(id) ON DELETE CASCADE,
  ref text NOT NULL, organisation text NOT NULL, title text NOT NULL, url text NOT NULL,
  authority text NOT NULL CHECK (authority IN ('government_of_india', 'intergovernmental', 'supplementary_scientific')),
  excerpt text NOT NULL, accessed_on date NOT NULL,
  PRIMARY KEY (event_id, ref)
);
ALTER TABLE hazard_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE hazard_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE hazard_event_references ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON hazard_records, hazard_events, hazard_event_references TO service_role;
GRANT SELECT ON hazard_records, hazard_events, hazard_event_references TO authenticated;
CREATE POLICY hazard_rec_read ON hazard_records FOR SELECT TO authenticated USING (app.has_any_permission('intel.read'));
CREATE POLICY hazard_evt_read ON hazard_events FOR SELECT TO authenticated USING (app.has_any_permission('intel.read'));
CREATE POLICY hazard_ref_read ON hazard_event_references FOR SELECT TO authenticated USING (app.has_any_permission('intel.read'));

-- 3. Citizen reports: follow-up without an account, human duplicate links, case history, photos -----------------------------------
ALTER TABLE reports
  ADD COLUMN tracking_hash text UNIQUE CHECK (tracking_hash ~ '^[0-9a-f]{64}$'),   -- sha256 of a secret only the sender's device holds
  ADD COLUMN duplicate_of uuid REFERENCES reports(id),
  ADD CONSTRAINT reports_not_own_duplicate CHECK (duplicate_of <> id);
GRANT UPDATE (duplicate_of) ON reports TO authenticated;
GRANT SELECT ON spatial_ref_sys TO authenticated;                       -- PostGIS reference table (public constants); needed to measure metres between reports

CREATE TABLE report_updates (
  id bigserial PRIMARY KEY,
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES profiles(id),
  status report_status, note text CHECK (char_length(note) BETWEEN 1 AND 1000),
  at timestamptz NOT NULL DEFAULT now(),
  CHECK (status IS NOT NULL OR note IS NOT NULL)
);
CREATE INDEX report_updates_idx ON report_updates (report_id, at);
CREATE TABLE report_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id uuid NOT NULL REFERENCES reports(id) ON DELETE RESTRICT,
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png')),
  sha256 text NOT NULL, bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 3000000),
  data bytea NOT NULL,                                               -- location and camera metadata already removed
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (report_id, sha256)
);
ALTER TABLE report_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE report_attachments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON report_updates, report_attachments TO service_role;
GRANT SELECT, INSERT ON report_updates TO authenticated;
GRANT SELECT ON report_attachments TO authenticated;
GRANT USAGE ON SEQUENCE report_updates_id_seq TO service_role, authenticated;
-- Notes and photos follow the jurisdiction of the report. The sender sees status through the API, not internal notes.
CREATE POLICY report_upd_read ON report_updates FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM reports r WHERE r.id = report_id AND app.has_permission('reports.read', r.area_id)));
CREATE POLICY report_upd_add ON report_updates FOR INSERT TO authenticated WITH CHECK (actor_id = auth.uid() AND EXISTS (SELECT 1 FROM reports r WHERE r.id = report_id AND app.has_permission('reports.triage', r.area_id)));
CREATE POLICY report_att_read ON report_attachments FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM reports r WHERE r.id = report_id AND app.has_permission('reports.read', r.area_id)));
