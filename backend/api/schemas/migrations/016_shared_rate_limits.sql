-- 016_shared_rate_limits.sql
--
-- Rate limits that hold across all backend instances.
--
-- The in-memory limiter in api/rate_limiter.py counts per Cloud Run instance
-- and forgets everything on a cold start, so with several instances the real
-- limit is a multiple of the configured one. For the expensive routes (paper
-- analysis, practice builds and runs, chat/hint/explain, feedback) the backend
-- also records each request here and asks this function whether the request
-- is within the limit.

CREATE TABLE IF NOT EXISTS rate_limit_hits (
    id        BIGSERIAL   PRIMARY KEY,
    identity  TEXT        NOT NULL,   -- "user:<uuid>" or "ip:<address>"
    bucket    TEXT        NOT NULL,   -- route group, e.g. "analysis"
    hit_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS rate_limit_hits_key_idx
    ON rate_limit_hits(identity, bucket, hit_at);
CREATE INDEX IF NOT EXISTS rate_limit_hits_hit_at_idx
    ON rate_limit_hits(hit_at);

ALTER TABLE public.rate_limit_hits ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON TABLE public.rate_limit_hits FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON TABLE public.rate_limit_hits FROM authenticated;
    END IF;
END $$;

-- Record one request if it is within the limit.
-- Returns 0 when the request is allowed (and recorded), otherwise the number
-- of seconds until the oldest request in the window expires (Retry-After).
-- A transaction-level advisory lock per (identity, bucket) makes concurrent
-- requests from the same user count correctly.
CREATE OR REPLACE FUNCTION rate_limit_hit(
    p_identity TEXT,
    p_bucket TEXT,
    p_max INT,
    p_window_seconds INT
)
RETURNS INT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    window_start TIMESTAMPTZ := now() - make_interval(secs => p_window_seconds);
    hits INT;
    oldest TIMESTAMPTZ;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext(p_identity || '|' || p_bucket));

    SELECT count(*), min(hit_at) INTO hits, oldest
      FROM rate_limit_hits
     WHERE identity = p_identity AND bucket = p_bucket AND hit_at > window_start;

    IF hits >= p_max THEN
        RETURN GREATEST(1, ceil(extract(epoch FROM (oldest + make_interval(secs => p_window_seconds) - now())))::INT);
    END IF;

    INSERT INTO rate_limit_hits (identity, bucket) VALUES (p_identity, p_bucket);

    -- Keep the table small: about 1 call in 100 removes rows older than a day
    -- (the longest window is one hour).
    IF random() < 0.01 THEN
        DELETE FROM rate_limit_hits WHERE hit_at < now() - interval '1 day';
    END IF;

    RETURN 0;
END;
$$;

-- Only the backend (service role) may call it. Supabase's default privileges
-- grant EXECUTE to anon and authenticated explicitly, so revoking from PUBLIC
-- alone is not enough.
REVOKE ALL ON FUNCTION rate_limit_hit(TEXT, TEXT, INT, INT) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION rate_limit_hit(TEXT, TEXT, INT, INT) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION rate_limit_hit(TEXT, TEXT, INT, INT) FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION rate_limit_hit(TEXT, TEXT, INT, INT) TO service_role;
    END IF;
END $$;
