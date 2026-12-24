-- Phase 2B: attribute a point observation to the administrative area that verifiably contains it.
-- Rules: only VERIFIED, current (valid_to IS NULL) areas with geometry take part; the deepest level that contains the point
-- wins; if two areas at that level both contain it (overlap, or a point exactly on a shared border) the point is NOT forced into
-- either - area_id is NULL and matches > 1. No containing verified area => NULL / 0 (unknown, never "outside risk").
CREATE FUNCTION app.attribute_point(p geometry) RETURNS TABLE (area_id uuid, matches integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH hit AS (
    SELECT id, level FROM admin_areas
    WHERE geom IS NOT NULL AND verification = 'verified' AND valid_to IS NULL AND ST_Covers(geom, p)
  ), deepest AS (SELECT max(level) AS lvl FROM hit),
  pick AS (SELECT h.id FROM hit h, deepest d WHERE h.level = d.lvl)
  SELECT CASE WHEN (SELECT count(*) FROM pick) = 1 THEN (SELECT id FROM pick) END, (SELECT count(*)::int FROM pick)
$$;
REVOKE ALL ON FUNCTION app.attribute_point(geometry) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.attribute_point(geometry) TO service_role, ingest_worker;
