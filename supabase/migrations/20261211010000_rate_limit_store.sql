-- Shared rate-limit counters so limits hold across several app instances (optional: RATE_LIMIT_STORE=postgres).
-- Counters hold only an opaque limiter key (e.g. "reports:<hashed client id>") and a count. No personal data.
CREATE UNLOGGED TABLE rate_limit_hits (
  key text PRIMARY KEY CHECK (char_length(key) <= 200),
  hits integer NOT NULL CHECK (hits >= 0),
  reset_at timestamptz NOT NULL
);
ALTER TABLE rate_limit_hits ENABLE ROW LEVEL SECURITY;      -- no policies: only the SECURITY DEFINER function below touches it
REVOKE ALL ON rate_limit_hits FROM PUBLIC, anon, authenticated;

CREATE FUNCTION app.rate_limit_hit(p_key text, p_window_ms integer)
RETURNS TABLE (hits integer, reset_at timestamptz) LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF p_window_ms < 1000 OR p_window_ms > 86400000 THEN RAISE EXCEPTION 'invalid window'; END IF;
  IF random() < 0.01 THEN DELETE FROM public.rate_limit_hits r WHERE r.reset_at < now() - interval '1 minute'; END IF;   -- opportunistic cleanup
  RETURN QUERY
  INSERT INTO public.rate_limit_hits AS r (key, hits, reset_at) VALUES (p_key, 1, now() + (p_window_ms || ' milliseconds')::interval)
  ON CONFLICT (key) DO UPDATE SET hits = CASE WHEN r.reset_at <= now() THEN 1 ELSE r.hits + 1 END,
                                  reset_at = CASE WHEN r.reset_at <= now() THEN now() + (p_window_ms || ' milliseconds')::interval ELSE r.reset_at END
  RETURNING r.hits, r.reset_at;
END $$;
REVOKE ALL ON FUNCTION app.rate_limit_hit(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION app.rate_limit_hit(text, integer) TO anon, authenticated;
