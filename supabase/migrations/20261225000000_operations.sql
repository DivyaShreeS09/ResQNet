-- Emergency operations: incidents opened by staff, assignment, history, and allocation of ResQNet's own inventory records.
-- Nothing here contacts an emergency service. An allocation is a planning record, not a dispatch.

INSERT INTO permissions (key, description) VALUES
  ('incidents.read', 'Read incidents within jurisdiction'),
  ('incidents.manage', 'Open, assign, update and close incidents within jurisdiction');
INSERT INTO role_permissions (role_key, permission_key)
  SELECT r, p FROM unnest(ARRAY['emergency_responder', 'local_authority', 'district_authority', 'state_authority']) r, unnest(ARRAY['incidents.read', 'incidents.manage']) p
  UNION ALL SELECT r, 'incidents.read' FROM unnest(ARRAY['medical_personnel', 'ngo_coordinator']) r;

CREATE TABLE incidents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number bigserial UNIQUE,                                          -- short number people can say aloud
  area_id uuid NOT NULL REFERENCES admin_areas(id),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  hazard_type text NOT NULL CHECK (hazard_type IN ('waterlogging','flood','road_blocked','trapped_persons','medical_emergency','fire','building_collapse','power_outage','gas_leak','landslide','storm_damage','other')),
  priority text NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'critical')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'on_hold', 'closed')),
  location geometry(Point, 4326) CHECK (location IS NULL OR (ST_X(location) BETWEEN 60 AND 100 AND ST_Y(location) BETWEEN 0 AND 40)),
  location_text text CHECK (char_length(location_text) <= 300),
  assigned_to uuid REFERENCES profiles(id),
  created_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz, closure_note text CHECK (char_length(closure_note) BETWEEN 1 AND 1000),
  version integer NOT NULL DEFAULT 1,                               -- two people editing at once: the second is told, not silently overwritten
  CHECK ((status = 'closed') = (closed_at IS NOT NULL AND closure_note IS NOT NULL))
);
CREATE INDEX incidents_area_idx ON incidents (area_id, status, created_at DESC);
CREATE TRIGGER incidents_touch BEFORE UPDATE ON incidents FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();

CREATE TABLE incident_updates (
  id bigserial PRIMARY KEY,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES profiles(id),
  change jsonb NOT NULL DEFAULT '{}',
  note text CHECK (char_length(note) BETWEEN 1 AND 1000),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX incident_updates_idx ON incident_updates (incident_id, at);
CREATE TRIGGER incident_updates_no_update BEFORE UPDATE OR DELETE ON incident_updates FOR EACH ROW EXECUTE FUNCTION app.audit_immutable();

ALTER TABLE reports ADD COLUMN incident_id uuid REFERENCES incidents(id);
CREATE INDEX reports_incident_idx ON reports (incident_id) WHERE incident_id IS NOT NULL;
GRANT UPDATE (incident_id) ON reports TO authenticated;

-- Inventory ------------------------------------------------------------------------------------------------------------------
ALTER TABLE resources
  ADD COLUMN quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  ADD COLUMN unit text NOT NULL DEFAULT 'item' CHECK (char_length(unit) BETWEEN 1 AND 30);

CREATE TABLE resource_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  resource_id uuid NOT NULL REFERENCES resources(id) ON DELETE RESTRICT,
  incident_id uuid NOT NULL REFERENCES incidents(id) ON DELETE RESTRICT,
  quantity integer NOT NULL CHECK (quantity > 0),
  allocated_by uuid NOT NULL REFERENCES profiles(id),
  allocated_at timestamptz NOT NULL DEFAULT now(),
  released_by uuid REFERENCES profiles(id), released_at timestamptz,
  consumed integer CHECK (consumed BETWEEN 0 AND quantity),         -- used up (food, water); recorded when the allocation ends
  CHECK ((released_at IS NULL) = (released_by IS NULL) AND (released_at IS NULL) = (consumed IS NULL))
);
CREATE INDEX resource_allocations_res_idx ON resource_allocations (resource_id) WHERE released_at IS NULL;
CREATE INDEX resource_allocations_inc_idx ON resource_allocations (incident_id);

CREATE FUNCTION app.allocated(res uuid) RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(sum(quantity), 0)::int FROM resource_allocations WHERE resource_id = res AND released_at IS NULL $$;

-- The row lock makes simultaneous requests queue, so stock can never be promised twice.
CREATE FUNCTION app.check_allocation() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE stock integer;
BEGIN
  SELECT quantity INTO stock FROM resources WHERE id = NEW.resource_id FOR UPDATE;
  IF app.allocated(NEW.resource_id) + NEW.quantity > stock THEN RAISE EXCEPTION 'not enough stock' USING ERRCODE = 'RQ001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER resource_allocations_stock BEFORE INSERT ON resource_allocations FOR EACH ROW EXECUTE FUNCTION app.check_allocation();
CREATE FUNCTION app.check_stock() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.quantity < app.allocated(NEW.id) THEN RAISE EXCEPTION 'quantity is below what is allocated' USING ERRCODE = 'RQ001'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER resources_stock BEFORE UPDATE OF quantity ON resources FOR EACH ROW EXECUTE FUNCTION app.check_stock();
REVOKE ALL ON FUNCTION app.allocated(uuid), app.check_allocation(), app.check_stock() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.allocated(uuid) TO authenticated, service_role;

ALTER TABLE incidents ENABLE ROW LEVEL SECURITY;
ALTER TABLE incident_updates ENABLE ROW LEVEL SECURITY;
ALTER TABLE resource_allocations ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE ON incidents, resource_allocations TO service_role;
GRANT SELECT, INSERT ON incident_updates TO service_role;
GRANT SELECT, INSERT ON incidents, incident_updates, resource_allocations TO authenticated;
GRANT UPDATE (title, hazard_type, priority, status, location_text, assigned_to, closed_at, closure_note, version) ON incidents TO authenticated;
GRANT UPDATE (released_by, released_at, consumed) ON resource_allocations TO authenticated;
GRANT USAGE ON SEQUENCE incidents_number_seq, incident_updates_id_seq TO authenticated, service_role;

CREATE POLICY incidents_read ON incidents FOR SELECT TO authenticated USING (app.has_permission('incidents.read', area_id));
CREATE POLICY incidents_add ON incidents FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid() AND app.has_permission('incidents.manage', area_id));
CREATE POLICY incidents_change ON incidents FOR UPDATE TO authenticated USING (app.has_permission('incidents.manage', area_id)) WITH CHECK (app.has_permission('incidents.manage', area_id));
CREATE POLICY incident_upd_read ON incident_updates FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM incidents i WHERE i.id = incident_id));       -- the subquery is itself limited by incidents_read
CREATE POLICY incident_upd_add ON incident_updates FOR INSERT TO authenticated WITH CHECK (actor_id = auth.uid() AND EXISTS (SELECT 1 FROM incidents i WHERE i.id = incident_id AND app.has_permission('incidents.manage', i.area_id)));
CREATE POLICY alloc_read ON resource_allocations FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM incidents i WHERE i.id = incident_id) OR EXISTS (SELECT 1 FROM resources r WHERE r.id = resource_id));
CREATE POLICY alloc_add ON resource_allocations FOR INSERT TO authenticated WITH CHECK (allocated_by = auth.uid()
  AND EXISTS (SELECT 1 FROM resources r WHERE r.id = resource_id AND app.has_permission('resources.write', r.area_id))
  AND EXISTS (SELECT 1 FROM incidents i WHERE i.id = incident_id AND i.status <> 'closed' AND app.has_permission('incidents.manage', i.area_id)));
CREATE POLICY alloc_release ON resource_allocations FOR UPDATE TO authenticated
  USING (released_at IS NULL AND EXISTS (SELECT 1 FROM resources r WHERE r.id = resource_id AND app.has_permission('resources.write', r.area_id)))
  WITH CHECK (released_by = auth.uid());

-- A withdrawn reading that a later file publishes again --------------------------------------------------------------------------
ALTER TABLE hydro_revisions ADD COLUMN reinstated_snapshot_id uuid REFERENCES hydro_snapshots(id) ON DELETE RESTRICT, ADD CHECK (reinstated_snapshot_id IS NULL OR kind = 'withdrawn');
GRANT UPDATE (reinstated_snapshot_id, status) ON hydro_revisions TO ingest_worker;
CREATE POLICY worker_hydro_rev_update ON hydro_revisions FOR UPDATE TO ingest_worker USING (kind = 'withdrawn') WITH CHECK (kind = 'withdrawn');
