-- Migration 014: practice tracks ("implement the paper yourself").
--
-- practice_json      one verified track per analysis, shared by every learner
--                    of that paper ({status: generating|ready|failed, ...}).
-- practice_progress  per user, per exercise: attempts, best score, last code.
-- practice_activity  per user, per day: runs and passes (streaks, dashboard).
--
-- Safe to re-run. Tables are server-only (service role), like 013.

ALTER TABLE paper_analyses ADD COLUMN IF NOT EXISTS practice_json JSONB;

CREATE TABLE IF NOT EXISTS practice_progress (
    user_id          UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    analysis_id      UUID        NOT NULL REFERENCES paper_analyses(analysis_id) ON DELETE CASCADE,
    exercise_id      TEXT        NOT NULL CHECK (char_length(exercise_id) <= 20),
    status           TEXT        NOT NULL DEFAULT 'started' CHECK (status IN ('started', 'passed')),
    attempts         INT         NOT NULL DEFAULT 0,
    best_passed      INT         NOT NULL DEFAULT 0,
    total            INT         NOT NULL DEFAULT 0,
    hints_used       INT         NOT NULL DEFAULT 0,
    solution_viewed  BOOLEAN     NOT NULL DEFAULT false,
    code             TEXT        CHECK (char_length(code) <= 60000),
    first_passed_at  TIMESTAMPTZ,
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, analysis_id, exercise_id)
);
CREATE INDEX IF NOT EXISTS practice_progress_user_idx ON practice_progress(user_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS practice_activity (
    user_id  UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day      DATE NOT NULL,
    runs     INT  NOT NULL DEFAULT 0,
    passes   INT  NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, day)
);

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['practice_progress', 'practice_activity']
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon', table_name);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON TABLE public.%I FROM authenticated', table_name);
        END IF;
    END LOOP;
END $$;

-- Claim the right to generate a track. Returns true for exactly one caller
-- while a track is missing, failed, or stuck "generating" past the stale
-- window, so concurrent learners never pay for the same track twice.
CREATE OR REPLACE FUNCTION claim_practice_generation(
    p_analysis_id UUID,
    p_stale_minutes INT DEFAULT 15
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    claimed INT;
BEGIN
    UPDATE paper_analyses
       SET practice_json = jsonb_build_object('status', 'generating', 'started_at', now())
     WHERE analysis_id = p_analysis_id
       AND status = 'complete'
       AND (
            practice_json IS NULL
         OR practice_json->>'status' = 'failed'
         OR (practice_json->>'status' = 'generating'
             AND (practice_json->>'started_at')::timestamptz < now() - make_interval(mins => p_stale_minutes))
       );
    GET DIAGNOSTICS claimed = ROW_COUNT;
    RETURN claimed = 1;
END;
$$;

-- Record one graded run atomically (progress row + daily activity).
CREATE OR REPLACE FUNCTION record_practice_run(
    p_user_id UUID,
    p_analysis_id UUID,
    p_exercise_id TEXT,
    p_passed INT,
    p_total INT,
    p_code TEXT
)
RETURNS TABLE (result_status TEXT, result_attempts INT, result_best INT, result_first_pass BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    all_passed BOOLEAN := p_total > 0 AND p_passed = p_total;
    was_passed BOOLEAN;
BEGIN
    SELECT status = 'passed' INTO was_passed
      FROM practice_progress
     WHERE user_id = p_user_id AND analysis_id = p_analysis_id AND exercise_id = p_exercise_id
       FOR UPDATE;

    INSERT INTO practice_progress AS pp (user_id, analysis_id, exercise_id, status, attempts, best_passed, total, code, first_passed_at, updated_at)
    VALUES (p_user_id, p_analysis_id, p_exercise_id,
            CASE WHEN all_passed THEN 'passed' ELSE 'started' END,
            1, p_passed, p_total, p_code,
            CASE WHEN all_passed THEN now() END, now())
    ON CONFLICT (user_id, analysis_id, exercise_id) DO UPDATE
       SET attempts        = pp.attempts + 1,
           best_passed     = GREATEST(pp.best_passed, EXCLUDED.best_passed),
           total           = EXCLUDED.total,
           code            = EXCLUDED.code,
           status          = CASE WHEN pp.status = 'passed' OR all_passed THEN 'passed' ELSE 'started' END,
           first_passed_at = COALESCE(pp.first_passed_at, EXCLUDED.first_passed_at),
           updated_at      = now();

    INSERT INTO practice_activity AS pa (user_id, day, runs, passes)
    VALUES (p_user_id, (now() AT TIME ZONE 'utc')::date, 1, CASE WHEN all_passed THEN 1 ELSE 0 END)
    ON CONFLICT (user_id, day) DO UPDATE
       SET runs = pa.runs + 1, passes = pa.passes + EXCLUDED.passes;

    RETURN QUERY
    SELECT pp.status, pp.attempts, pp.best_passed, (all_passed AND NOT COALESCE(was_passed, false))
      FROM practice_progress pp
     WHERE pp.user_id = p_user_id AND pp.analysis_id = p_analysis_id AND pp.exercise_id = p_exercise_id;
END;
$$;

REVOKE ALL ON FUNCTION claim_practice_generation(UUID, INT) FROM PUBLIC;
REVOKE ALL ON FUNCTION record_practice_run(UUID, UUID, TEXT, INT, INT, TEXT) FROM PUBLIC;
