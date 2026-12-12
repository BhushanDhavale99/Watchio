-- =============================================================================
-- Migration: 202612030003_row_level_security.sql
-- Phase 2: Strict Row Level Security (RLS) across all Watchio tables.
-- Private tables: owner-scoped via auth.uid().
-- Shared TMDB cache tables: readable by authenticated users, writable ONLY
-- via trusted backend service_role.
-- =============================================================================

-- Enable RLS on every application table
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.genres ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_genres ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.keywords ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.content_keywords ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_watchlist ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.comparisons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_top_picks ENABLE ROW LEVEL SECURITY;

-- -----------------------------------------------------------------------------
-- 1. Shared Content Metadata Policies (Read-only for authenticated, never writable by clients)
-- -----------------------------------------------------------------------------
REVOKE INSERT, UPDATE, DELETE ON public.content, public.genres, public.content_genres,
  public.keywords, public.content_keywords, public.seasons FROM anon, authenticated;

DROP POLICY IF EXISTS "Authenticated users can read content" ON public.content;
CREATE POLICY "Authenticated users can read content"
  ON public.content FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can read genres" ON public.genres;
CREATE POLICY "Authenticated users can read genres"
  ON public.genres FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can read content_genres" ON public.content_genres;
CREATE POLICY "Authenticated users can read content_genres"
  ON public.content_genres FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can read keywords" ON public.keywords;
CREATE POLICY "Authenticated users can read keywords"
  ON public.keywords FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can read content_keywords" ON public.content_keywords;
CREATE POLICY "Authenticated users can read content_keywords"
  ON public.content_keywords FOR SELECT
  TO authenticated
  USING (true);

DROP POLICY IF EXISTS "Authenticated users can read seasons" ON public.seasons;
CREATE POLICY "Authenticated users can read seasons"
  ON public.seasons FOR SELECT
  TO authenticated
  USING (true);

-- -----------------------------------------------------------------------------
-- 2. Private Table Policies: profiles
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can select own profile" ON public.profiles;
CREATE POLICY "Users can select own profile"
  ON public.profiles FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can insert own profile" ON public.profiles;
CREATE POLICY "Users can insert own profile"
  ON public.profiles FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can update own profile" ON public.profiles;
CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = id)
  WITH CHECK ((SELECT auth.uid()) = id);

DROP POLICY IF EXISTS "Users can delete own profile" ON public.profiles;
CREATE POLICY "Users can delete own profile"
  ON public.profiles FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = id);

-- -----------------------------------------------------------------------------
-- 3. Private Table Policies: user_watchlist
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can select own watchlist" ON public.user_watchlist;
CREATE POLICY "Users can select own watchlist"
  ON public.user_watchlist FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert own watchlist" ON public.user_watchlist;
CREATE POLICY "Users can insert own watchlist"
  ON public.user_watchlist FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update own watchlist" ON public.user_watchlist;
CREATE POLICY "Users can update own watchlist"
  ON public.user_watchlist FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete own watchlist" ON public.user_watchlist;
CREATE POLICY "Users can delete own watchlist"
  ON public.user_watchlist FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 4. Private Table Policies: comparisons
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can select own comparisons" ON public.comparisons;
CREATE POLICY "Users can select own comparisons"
  ON public.comparisons FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert own comparisons" ON public.comparisons;
CREATE POLICY "Users can insert own comparisons"
  ON public.comparisons FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update own comparisons" ON public.comparisons;
CREATE POLICY "Users can update own comparisons"
  ON public.comparisons FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete own comparisons" ON public.comparisons;
CREATE POLICY "Users can delete own comparisons"
  ON public.comparisons FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

-- -----------------------------------------------------------------------------
-- 5. Private Table Policies: user_top_picks
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Users can select own top picks" ON public.user_top_picks;
CREATE POLICY "Users can select own top picks"
  ON public.user_top_picks FOR SELECT
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can insert own top picks" ON public.user_top_picks;
CREATE POLICY "Users can insert own top picks"
  ON public.user_top_picks FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can update own top picks" ON public.user_top_picks;
CREATE POLICY "Users can update own top picks"
  ON public.user_top_picks FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "Users can delete own top picks" ON public.user_top_picks;
CREATE POLICY "Users can delete own top picks"
  ON public.user_top_picks FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);


-- 6. Explicit table privileges for private tables
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.user_watchlist,
  public.comparisons, public.user_top_picks TO authenticated;
GRANT ALL ON public.profiles, public.user_watchlist, public.comparisons,
  public.user_top_picks TO service_role;
