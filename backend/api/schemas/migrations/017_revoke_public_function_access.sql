-- 017_revoke_public_function_access.sql
--
-- The SECURITY DEFINER functions below run with the owner's rights and are
-- meant to be called only by the backend (service role). Earlier migrations
-- revoked EXECUTE from PUBLIC, but Supabase's default privileges also grant
-- EXECUTE to anon and authenticated explicitly, so anyone holding the
-- project's anon key could call them through the REST API (for example to
-- link a paper to any user and change credits). Revoke those grants and grant
-- the service role explicitly.

DO $$
DECLARE
    fn RECORD;
BEGIN
    FOR fn IN
        SELECT p.oid::regprocedure AS sig
          FROM pg_proc p
          JOIN pg_namespace n ON n.oid = p.pronamespace
         WHERE n.nspname = 'public'
           AND p.prosecdef
           AND p.proname IN (
               'claim_analysis_rerun', 'claim_practice_generation',
               'cleanup_failed_paper_entries', 'get_or_create_paper_analysis',
               'link_paper_and_consume_credit', 'record_practice_review',
               'record_practice_run', 'rate_limit_hit'
           )
    LOOP
        EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn.sig);
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', fn.sig);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
            EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', fn.sig);
        END IF;
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
            EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', fn.sig);
        END IF;
    END LOOP;
END $$;

-- Functions created from now on are not callable by anon/authenticated
-- unless a migration grants it.
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM authenticated;
    END IF;
END $$;
