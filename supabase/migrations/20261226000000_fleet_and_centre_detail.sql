-- Detail that staff enter about units and centres: fuel or supply level, crew, equipment, contact; food, water, medicine, power and intensive-care beds.
-- Every figure is what a person last typed in, with the time. Nothing is measured or estimated by ResQNet. None of it is in the public view.
ALTER TABLE resources
  ADD COLUMN supply_pct smallint CHECK (supply_pct BETWEEN 0 AND 100),
  ADD COLUMN supply_as_of timestamptz,
  ADD COLUMN crew integer CHECK (crew BETWEEN 0 AND 10000),
  ADD COLUMN equipment text CHECK (length(equipment) <= 500),
  ADD COLUMN contact_phone text,
  ADD CONSTRAINT resources_supply_time CHECK (supply_pct IS NULL OR supply_as_of IS NOT NULL);
ALTER TABLE facilities
  ADD COLUMN services jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(services) = 'object'),
  ADD COLUMN services_as_of timestamptz,
  ADD CONSTRAINT facilities_services_time CHECK (services = '{}'::jsonb OR services_as_of IS NOT NULL);
