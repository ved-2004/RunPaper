-- 018_unlimited_credits.sql
--
-- Accounts with unlimited_credits = TRUE (the owner, testers) can add papers
-- without a credit balance. Their links are created with credit_consumed =
-- FALSE, so failed-paper refunds never add credits to them, and their balance
-- is left unchanged. Set the flag by hand in SQL; there is no API for it.

ALTER TABLE users ADD COLUMN IF NOT EXISTS unlimited_credits BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION link_paper_and_consume_credit(
    p_proposed_paper_id TEXT,
    p_analysis_id UUID,
    p_user_id UUID
)
RETURNS TABLE (
    result_paper_id TEXT,
    result_link_created BOOLEAN,
    result_insufficient_credits BOOLEAN
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    existing_paper_id TEXT;
    current_credits INT;
    is_unlimited BOOLEAN;
BEGIN
    SELECT up.paper_id INTO existing_paper_id
    FROM user_papers up
    WHERE up.user_id = p_user_id
      AND up.analysis_id = p_analysis_id
      AND up.deleted_at IS NULL
    ORDER BY up.added_at DESC
    LIMIT 1
    FOR UPDATE;

    IF FOUND THEN
        RETURN QUERY SELECT existing_paper_id, FALSE, FALSE;
        RETURN;
    END IF;

    SELECT u.credits, u.unlimited_credits INTO current_credits, is_unlimited
    FROM users u
    WHERE u.id = p_user_id
    FOR UPDATE;

    IF NOT FOUND OR (NOT COALESCE(is_unlimited, FALSE) AND COALESCE(current_credits, 0) < 1) THEN
        RETURN QUERY SELECT NULL::TEXT, FALSE, TRUE;
        RETURN;
    END IF;

    BEGIN
        INSERT INTO user_papers (
            paper_id, user_id, analysis_id, added_at, credit_consumed
        ) VALUES (
            p_proposed_paper_id, p_user_id, p_analysis_id, now(), NOT COALESCE(is_unlimited, FALSE)
        );
    EXCEPTION WHEN unique_violation THEN
        -- A concurrent request may have created the same active user link.
        SELECT up.paper_id INTO existing_paper_id
        FROM user_papers up
        WHERE up.user_id = p_user_id
          AND up.analysis_id = p_analysis_id
          AND up.deleted_at IS NULL
        ORDER BY up.added_at DESC
        LIMIT 1;

        IF FOUND THEN
            RETURN QUERY SELECT existing_paper_id, FALSE, FALSE;
            RETURN;
        END IF;
        RAISE;
    END;

    IF NOT COALESCE(is_unlimited, FALSE) THEN
        UPDATE users u
        SET credits = current_credits - 1
        WHERE u.id = p_user_id;
    END IF;

    RETURN QUERY SELECT p_proposed_paper_id, TRUE, FALSE;
END;
$$;

-- Same access rules as migration 017: only the backend's service role.
REVOKE ALL ON FUNCTION link_paper_and_consume_credit(TEXT, UUID, UUID) FROM PUBLIC;
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON FUNCTION link_paper_and_consume_credit(TEXT, UUID, UUID) FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON FUNCTION link_paper_and_consume_credit(TEXT, UUID, UUID) FROM authenticated;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
        GRANT EXECUTE ON FUNCTION link_paper_and_consume_credit(TEXT, UUID, UUID) TO service_role;
    END IF;
END $$;
