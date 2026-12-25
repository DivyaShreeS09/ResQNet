-- Public demonstration only (applied by scripts/demo/setup.ts, never by the migrations).
-- Keeps a copy of the made-up records and puts them back, so nothing a visitor writes stays.
CREATE SCHEMA demo_seed;
REVOKE ALL ON SCHEMA demo_seed FROM PUBLIC;
CREATE TABLE demo_seed.incidents AS TABLE public.incidents;
CREATE TABLE demo_seed.incident_updates AS TABLE public.incident_updates;
CREATE TABLE demo_seed.reports AS TABLE public.reports;
CREATE TABLE demo_seed.resources AS TABLE public.resources;
CREATE TABLE demo_seed.facilities AS TABLE public.facilities;

CREATE FUNCTION app.demo_reset(even_if_busy boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, app, pg_temp AS $$
DECLARE t text; cols text;
BEGIN
  IF NOT even_if_busy AND EXISTS (SELECT 1 FROM audit_log WHERE at > now() - interval '30 minutes') THEN
    RETURN false;
  END IF;
  ALTER TABLE incident_updates DISABLE TRIGGER USER;
  ALTER TABLE notification_events DISABLE TRIGGER USER;
  TRUNCATE incidents, incident_updates, reports, resources, facilities, resource_allocations,
           notifications, notification_events, simulation.runs CASCADE;
  FOREACH t IN ARRAY ARRAY['facilities', 'resources', 'incidents', 'incident_updates', 'reports'] LOOP
    SELECT string_agg(quote_ident(column_name), ', ') INTO cols FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = t AND is_generated = 'NEVER';
    EXECUTE format('INSERT INTO public.%I (%s) SELECT %s FROM demo_seed.%I', t, cols, cols, t);
  END LOOP;
  ALTER TABLE incident_updates ENABLE TRIGGER USER;
  ALTER TABLE notification_events ENABLE TRIGGER USER;
  UPDATE user_role_assignments SET status = 'revoked', revoked_at = now()
    WHERE status = 'active' AND valid_until < now();
  -- Times on the made-up stock and beds would otherwise look old after a day.
  UPDATE facilities SET capacity_as_of = now(), services_as_of = CASE WHEN services_as_of IS NULL THEN NULL ELSE now() END;
  UPDATE resources SET supply_as_of = CASE WHEN supply_as_of IS NULL THEN NULL ELSE now() END,
                       status_as_of = CASE WHEN status_as_of IS NULL THEN NULL ELSE now() END;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION app.demo_reset(boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.demo_reset(boolean) TO service_role;
