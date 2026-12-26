-- Facts that fit the kind of resource: how many people a boat carries, how much a pump moves, how long food keeps.
ALTER TABLE resources ADD COLUMN IF NOT EXISTS details jsonb NOT NULL DEFAULT '{}'::jsonb
  CHECK (jsonb_typeof(details) = 'object' AND pg_column_size(details) < 2000);
