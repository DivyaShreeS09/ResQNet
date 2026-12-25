-- Street, shop and service search over OpenStreetMap, and a role for people who study the unreviewed records.
-- Volunteer data under the ODbL. It is never mixed with facilities, which hold only records a person has verified.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE osm_places (
  id text PRIMARY KEY,                       -- node/1, way/2, relation/3; streets joined from several ways use street/<hash>
  kind text NOT NULL,                        -- group used for filters: hospital, pharmacy, street, locality, shop ...
  detail text,                               -- the OpenStreetMap value, such as supermarket
  name text NOT NULL,
  name_ta text, name_en text,
  search text NOT NULL,                      -- all names in lower case
  address text, phone text, hours text,
  weight smallint NOT NULL DEFAULT 0,        -- larger places first when names are equally close
  location geometry(Point, 4326) NOT NULL,
  line geometry(MultiLineString, 4326)
);
CREATE INDEX osm_places_search_idx ON osm_places USING gin (search gin_trgm_ops);
CREATE INDEX osm_places_kind_idx ON osm_places USING gist (location) WHERE kind <> 'street';
CREATE INDEX osm_places_street_idx ON osm_places USING gist (line) WHERE kind = 'street';
ALTER TABLE osm_places ENABLE ROW LEVEL SECURITY;
CREATE POLICY osm_places_public_read ON osm_places FOR SELECT TO anon, authenticated USING (true);
GRANT SELECT ON osm_places TO anon, authenticated, service_role;

INSERT INTO roles (key, description, technical) VALUES ('research_analyst', 'Studies unreviewed and past records. Sees no reports, incidents or personal details.', false);
INSERT INTO role_permissions (role_key, permission_key) SELECT 'research_analyst', p FROM unnest(ARRAY['intel.read', 'hydrology.validation.read', 'simulation.access', 'ai.use']) p;
