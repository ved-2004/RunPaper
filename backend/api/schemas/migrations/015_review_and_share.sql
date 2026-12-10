-- Migration 015: daily review (spaced repetition) and shareable progress.
--
-- practice_review   one row per (user, quiz question). Leitner boxes 0..5;
--                   a question is due again after 1, 2, 4, 7, 15, 30 days.
--                   Seeded when a learner submits a paper's quiz.
-- practice_activity gains a reviews counter, so reviewing keeps a streak.
-- practice_shares   opt-in public progress links, one per (user, paper).
--                   The learner picks the display name; no email or code is
--                   ever shown. Revoking sets revoked_at.
--
-- Requires 014. Safe to re-run. Tables are server-only (service role).

ALTER TABLE practice_activity ADD COLUMN IF NOT EXISTS reviews INT NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS practice_review (
    user_id           UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    analysis_id       UUID NOT NULL REFERENCES paper_analyses(analysis_id) ON DELETE CASCADE,
    question_id       TEXT NOT NULL CHECK (char_length(question_id) <= 20),
    box               INT  NOT NULL DEFAULT 0 CHECK (box BETWEEN 0 AND 5),
    due_on            DATE NOT NULL,
    last_reviewed_on  DATE,
    reviews           INT  NOT NULL DEFAULT 0,
    lapses            INT  NOT NULL DEFAULT 0,
    PRIMARY KEY (user_id, analysis_id, question_id)
);
CREATE INDEX IF NOT EXISTS practice_review_due_idx ON practice_review(user_id, due_on);

CREATE TABLE IF NOT EXISTS practice_shares (
    token         TEXT        PRIMARY KEY CHECK (char_length(token) BETWEEN 12 AND 40),
    user_id       UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    analysis_id   UUID        NOT NULL REFERENCES paper_analyses(analysis_id) ON DELETE CASCADE,
    display_name  TEXT        NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 60),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    revoked_at    TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS practice_shares_active_idx
    ON practice_shares(user_id, analysis_id) WHERE revoked_at IS NULL;

DO $$
DECLARE
    table_name TEXT;
BEGIN
    FOREACH table_name IN ARRAY ARRAY['practice_review', 'practice_shares']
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

-- Record one review answer atomically: move the question between boxes and
-- count the review in today's activity. Only a question that is due moves;
-- answering again the same day is graded but changes nothing, so the
-- schedule cannot be gamed by repeating an easy card.
CREATE OR REPLACE FUNCTION record_practice_review(
    p_user_id UUID,
    p_analysis_id UUID,
    p_question_id TEXT,
    p_correct BOOLEAN
)
RETURNS TABLE (result_box INT, result_due_on DATE, result_counted BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    intervals INT[] := ARRAY[1, 2, 4, 7, 15, 30];   -- days, indexed by box + 1
    today DATE := (now() AT TIME ZONE 'utc')::date;
    current_box INT;
    current_due DATE;
    new_box INT;
BEGIN
    SELECT box, due_on INTO current_box, current_due
      FROM practice_review
     WHERE user_id = p_user_id AND analysis_id = p_analysis_id AND question_id = p_question_id
       FOR UPDATE;

    IF NOT FOUND OR current_due > today THEN
        RETURN QUERY SELECT current_box, current_due, false;
        RETURN;
    END IF;

    new_box := CASE WHEN p_correct THEN LEAST(current_box + 1, 5) ELSE 0 END;
    UPDATE practice_review
       SET box = new_box,
           due_on = today + intervals[new_box + 1],
           last_reviewed_on = today,
           reviews = reviews + 1,
           lapses = lapses + CASE WHEN p_correct THEN 0 ELSE 1 END
     WHERE user_id = p_user_id AND analysis_id = p_analysis_id AND question_id = p_question_id;

    INSERT INTO practice_activity AS pa (user_id, day, runs, passes, reviews)
    VALUES (p_user_id, today, 0, 0, 1)
    ON CONFLICT (user_id, day) DO UPDATE SET reviews = pa.reviews + 1;

    RETURN QUERY SELECT new_box, today + intervals[new_box + 1], true;
END;
$$;

REVOKE ALL ON FUNCTION record_practice_review(UUID, UUID, TEXT, BOOLEAN) FROM PUBLIC;
