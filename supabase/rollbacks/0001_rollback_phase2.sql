-- =============================================================================
-- Rollback Reference: Watchio Phase 2 Schema
-- Execute ONLY inside a safe development/reset context to reverse Phase 2 migrations.
-- =============================================================================

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;

DROP TABLE IF EXISTS public.user_top_picks CASCADE;
DROP TABLE IF EXISTS public.comparisons CASCADE;
DROP TABLE IF EXISTS public.user_watchlist CASCADE;
DROP TABLE IF EXISTS public.seasons CASCADE;
DROP TABLE IF EXISTS public.content_keywords CASCADE;
DROP TABLE IF EXISTS public.keywords CASCADE;
DROP TABLE IF EXISTS public.content_genres CASCADE;
DROP TABLE IF EXISTS public.genres CASCADE;
DROP TABLE IF EXISTS public.content CASCADE;
DROP TABLE IF EXISTS public.profiles CASCADE;

DROP FUNCTION IF EXISTS public.reorder_top_picks(jsonb, boolean) CASCADE;
DROP FUNCTION IF EXISTS public.reorder_top_picks(jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.sync_content_metadata(jsonb) CASCADE;
DROP FUNCTION IF EXISTS public.enforce_max_three_top_picks() CASCADE;
DROP FUNCTION IF EXISTS public.validate_comparison_references() CASCADE;
DROP FUNCTION IF EXISTS public.prevent_tv_downgrade_with_seasons() CASCADE;
DROP FUNCTION IF EXISTS public.enforce_season_references_tv() CASCADE;
DROP FUNCTION IF EXISTS public.handle_new_user() CASCADE;
DROP FUNCTION IF EXISTS public.update_updated_at_column() CASCADE;
