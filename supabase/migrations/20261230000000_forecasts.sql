-- The last good answer of the weather sources, so a restart or a refusing source does not leave the pages empty. No personal data: places are rounded to about 5 km.
CREATE TABLE kept_answers (
  key text PRIMARY KEY CHECK (char_length(key) <= 80),
  fetched_at timestamptz NOT NULL,
  body bytea NOT NULL CHECK (octet_length(body) <= 2000000)
);
ALTER TABLE kept_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON kept_answers FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON kept_answers TO service_role;

-- What was forecast, stored before the day came, and what the weather station measured afterwards. The forecast part can never be changed.
CREATE TABLE forecast_records (
  issued_on date NOT NULL,
  station text NOT NULL,
  valid_on date NOT NULL CHECK (valid_on > issued_on AND valid_on <= issued_on + 7),
  issued_at timestamptz NOT NULL DEFAULT now(),
  method text NOT NULL,
  rain_mm real,
  max_c real,
  seen_rain_mm real,
  seen_max_c real,
  seen_at timestamptz,
  PRIMARY KEY (issued_on, station, valid_on)
);
ALTER TABLE forecast_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON forecast_records FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON forecast_records TO service_role;
GRANT UPDATE (seen_rain_mm, seen_max_c, seen_at) ON forecast_records TO service_role;
CREATE INDEX forecast_records_valid_idx ON forecast_records (valid_on);
