-- Finds the nearest town without reading every shop and hospital on the way.
CREATE INDEX osm_places_locality_idx ON osm_places USING gist (location) WHERE kind = 'locality';
