-- What the volunteer map says about a hospital: 'emergency' (tagged as taking emergencies), 'public' (government general hospital), 'basic' (health centre or nursing home),
-- 'special' (one kind of patient, or tagged as not taking emergencies). NULL: the map does not say. Never a statement by the hospital or by an authority.
ALTER TABLE osm_places ADD COLUMN care text CHECK (care IN ('emergency', 'public', 'basic', 'special'));
