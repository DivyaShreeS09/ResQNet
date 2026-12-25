-- Several methods can store a forecast for the same day, with the chances that were given and what airports reported.
ALTER TABLE forecast_records
  ADD COLUMN rain_chance real CHECK (rain_chance BETWEEN 0 AND 1),
  ADD COLUMN storm_chance real CHECK (storm_chance BETWEEN 0 AND 1),
  ADD COLUMN seen_area_rain_mm real,                                  -- mean over a 50 km square, from rain gauges (NOAA CPC)
  ADD COLUMN seen_storm boolean,
  DROP CONSTRAINT forecast_records_pkey,
  ADD PRIMARY KEY (issued_on, station, valid_on, method);
GRANT UPDATE (seen_area_rain_mm, seen_storm) ON forecast_records TO service_role;

-- What people still need after a disaster and what has to be put back. Written by staff; nothing here is estimated.
CREATE TABLE recovery_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  area_id uuid NOT NULL REFERENCES admin_areas(id),
  incident_id uuid REFERENCES incidents(id),
  kind text NOT NULL CHECK (kind IN ('need', 'repair')),
  category text NOT NULL CHECK (category IN ('water','food','shelter','medicine','clothing','sanitation','power','water_supply','road','bridge','telecom','school','health_centre','housing','drainage','other')),
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  place text CHECK (char_length(place) <= 300),
  quantity integer CHECK (quantity > 0),
  unit text CHECK (char_length(unit) BETWEEN 1 AND 30),
  delivered integer NOT NULL DEFAULT 0 CHECK (delivered >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'done')),
  created_by uuid NOT NULL REFERENCES profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (kind = 'repair' OR (quantity IS NOT NULL AND unit IS NOT NULL)),
  CHECK (kind = 'need' OR delivered = 0)
);
CREATE INDEX recovery_items_area_idx ON recovery_items (area_id, status, created_at DESC);
CREATE INDEX recovery_items_incident_idx ON recovery_items (incident_id) WHERE incident_id IS NOT NULL;
CREATE TRIGGER recovery_items_touch BEFORE UPDATE ON recovery_items FOR EACH ROW EXECUTE FUNCTION app.touch_updated_at();
CREATE TABLE recovery_updates (
  id bigserial PRIMARY KEY,
  item_id uuid NOT NULL REFERENCES recovery_items(id) ON DELETE RESTRICT,
  actor_id uuid NOT NULL REFERENCES profiles(id),
  status text NOT NULL,
  delivered integer NOT NULL,
  note text CHECK (char_length(note) BETWEEN 1 AND 1000),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recovery_updates_idx ON recovery_updates (item_id, at);
CREATE TRIGGER recovery_updates_no_update BEFORE UPDATE OR DELETE ON recovery_updates FOR EACH ROW EXECUTE FUNCTION app.audit_immutable();

ALTER TABLE recovery_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE recovery_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON recovery_items, recovery_updates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON recovery_items TO service_role;
GRANT SELECT, INSERT ON recovery_updates TO service_role;
GRANT SELECT, INSERT ON recovery_items, recovery_updates TO authenticated;
GRANT UPDATE (delivered, status, version) ON recovery_items TO authenticated;
GRANT USAGE ON SEQUENCE recovery_updates_id_seq TO authenticated, service_role;
CREATE POLICY recovery_read ON recovery_items FOR SELECT TO authenticated USING (app.has_permission('incidents.read', area_id));
CREATE POLICY recovery_add ON recovery_items FOR INSERT TO authenticated WITH CHECK (created_by = auth.uid() AND app.has_permission('incidents.manage', area_id)
  AND (incident_id IS NULL OR EXISTS (SELECT 1 FROM incidents i WHERE i.id = incident_id AND i.area_id = recovery_items.area_id)));
CREATE POLICY recovery_change ON recovery_items FOR UPDATE TO authenticated USING (app.has_permission('incidents.manage', area_id)) WITH CHECK (app.has_permission('incidents.manage', area_id));
CREATE POLICY recovery_upd_read ON recovery_updates FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM recovery_items i WHERE i.id = item_id));
CREATE POLICY recovery_upd_add ON recovery_updates FOR INSERT TO authenticated WITH CHECK (actor_id = auth.uid() AND EXISTS (SELECT 1 FROM recovery_items i WHERE i.id = item_id AND app.has_permission('incidents.manage', i.area_id)));
