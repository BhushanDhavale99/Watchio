-- =============================================================================
-- DEV RESET ONLY — DO NOT RUN IN PRODUCTION OR SHARED STAGING DATABASES
-- Rollback Reference: 202612030005_phase2_hardening.sql
--
-- What this script REVERTS (back to migrations 0001-0004 state):
--   - Drops public.reorder_top_picks(jsonb)
--   - Restores pre-0005 table/column privileges for authenticated on
--     comparisons and private/shared tables (without granting shared-table
--     privileges back to anon)
--   - Drops the 3 added comparisons FK indexes and restores prior indexes
--     (idx_content_type, idx_content_tmdb_id, idx_user_watchlist_user_id,
--     idx_seasons_content_id, idx_user_top_picks_user_rank, idx_profiles_username_lower)
--   - Restores uq_seasons_id_content and non-deferrable uq_user_top_picks_user_rank
--   - Restores case-sensitive uq_profiles_username and removes uq_profiles_username_lower
--   - Restores pre-0005 function bodies for public.handle_new_user() (from 0002)
--     and public.sync_content_metadata(jsonb) (from 0004), plus search_path = public
--     and EXECUTE grant on handle_new_user()
--
-- What this script DOES NOT revert:
--   - Existing duplicate case-insensitive usernames renamed during migration 0005
--     are NOT automatically un-renamed (no pre-migration username audit copy exists)
--   - Existing rows inserted or updated after migration 0005 remain intact
--   - Changes from migration 202612030006 must be rolled back first using
--     0003_rollback_phase2_followups.sql
-- =============================================================================

-- 1. Drop hardening RPC function
DROP FUNCTION IF EXISTS public.reorder_top_picks(jsonb);

-- 2. Restore prior privileges for authenticated only (never re-grant shared
--    tables to anon; dev resets only)
GRANT INSERT, UPDATE ON public.comparisons TO authenticated;
GRANT TRUNCATE, REFERENCES, TRIGGER ON public.profiles, public.user_watchlist,
  public.comparisons, public.user_top_picks TO authenticated;

-- Restore pre-0005 shared-table defaults only for authenticated (0003 left
-- TRUNCATE/REFERENCES/TRIGGER unrevoked on authenticated after REVOKE INSERT, UPDATE, DELETE)
GRANT SELECT, TRUNCATE, REFERENCES, TRIGGER ON public.content, public.genres,
  public.content_genres, public.keywords, public.content_keywords,
  public.seasons TO authenticated;

-- 3. Drop added comparisons FK indexes & restore pre-0005 constraints/indexes (0001 state)
DROP INDEX IF EXISTS public.idx_comparisons_second_content_id;
DROP INDEX IF EXISTS public.idx_comparisons_first_season_id;
DROP INDEX IF EXISTS public.idx_comparisons_second_season_id;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_seasons_id_content'
      AND conrelid = 'public.seasons'::regclass
  ) THEN
    ALTER TABLE public.seasons
      ADD CONSTRAINT uq_seasons_id_content UNIQUE (id, content_id);
  END IF;
END;
$$;

CREATE INDEX IF NOT EXISTS idx_content_type ON public.content (content_type);
CREATE INDEX IF NOT EXISTS idx_content_tmdb_id ON public.content (tmdb_id);
CREATE INDEX IF NOT EXISTS idx_user_watchlist_user_id ON public.user_watchlist (user_id);
CREATE INDEX IF NOT EXISTS idx_seasons_content_id ON public.seasons (content_id, season_number);

-- Restore non-deferrable Top Picks rank constraint and pre-0005 index
ALTER TABLE public.user_top_picks
  DROP CONSTRAINT IF EXISTS uq_user_top_picks_user_rank;
ALTER TABLE public.user_top_picks
  ADD CONSTRAINT uq_user_top_picks_user_rank UNIQUE (user_id, rank);
CREATE INDEX IF NOT EXISTS idx_user_top_picks_user_rank
  ON public.user_top_picks (user_id, rank);

-- Restore case-sensitive username constraint + non-unique lower index
DROP INDEX IF EXISTS public.uq_profiles_username_lower;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'uq_profiles_username'
      AND conrelid = 'public.profiles'::regclass
  ) THEN
    ALTER TABLE public.profiles
      ADD CONSTRAINT uq_profiles_username UNIQUE (username);
  END IF;
END;
$$;
CREATE INDEX IF NOT EXISTS idx_profiles_username_lower
  ON public.profiles (lower(username));

-- 4. Restore pre-0005 function bodies (handle_new_user from 0002, sync_content_metadata from 0004)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_raw_username text;
  v_base_username text;
  v_final_username text;
  v_avatar_url text;
BEGIN
  v_raw_username := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'username', '')), '');
  IF v_raw_username IS NULL THEN
    v_base_username := 'user_' || substr(replace(NEW.id::text, '-', ''), 1, 8);
  ELSE
    v_base_username := left(regexp_replace(v_raw_username, '\s+', '_', 'g'), 32);
    IF char_length(v_base_username) < 2 THEN
      v_base_username := 'user_' || substr(replace(NEW.id::text, '-', ''), 1, 8);
    END IF;
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE username = v_base_username) THEN
    v_final_username := left(v_base_username, 25) || '_' || substr(replace(NEW.id::text, '-', ''), 1, 6);
  ELSE
    v_final_username := v_base_username;
  END IF;

  v_avatar_url := NULLIF(trim(COALESCE(NEW.raw_user_meta_data ->> 'avatar_url', '')), '');

  INSERT INTO public.profiles (id, username, avatar_url)
  VALUES (NEW.id, v_final_username, v_avatar_url)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
EXCEPTION
  WHEN unique_violation THEN
    INSERT INTO public.profiles (id, username, avatar_url)
    VALUES (NEW.id, 'user_' || replace(NEW.id::text, '-', ''), v_avatar_url)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated;

CREATE OR REPLACE FUNCTION public.sync_content_metadata(p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_content_id uuid;
  v_tmdb_id integer;
  v_content_type text;
  v_genre jsonb;
  v_genre_id uuid;
  v_keyword jsonb;
  v_keyword_id uuid;
  v_season jsonb;
  v_keep_genre_ids uuid[] := ARRAY[]::uuid[];
  v_keep_keyword_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  v_tmdb_id := (p_payload ->> 'tmdb_id')::integer;
  v_content_type := p_payload ->> 'content_type';

  IF v_content_type NOT IN ('movie', 'tv') THEN
    RAISE EXCEPTION 'Unsupported content_type %. Expected movie or tv.', v_content_type
      USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.content (
    tmdb_id,
    content_type,
    title,
    overview,
    release_date,
    poster_path,
    backdrop_path,
    original_language,
    tmdb_rating,
    vote_count,
    popularity,
    metadata,
    metadata_updated_at
  )
  VALUES (
    v_tmdb_id,
    v_content_type,
    p_payload ->> 'title',
    COALESCE(p_payload ->> 'overview', ''),
    NULLIF(p_payload ->> 'release_date', '')::date,
    NULLIF(p_payload ->> 'poster_path', ''),
    NULLIF(p_payload ->> 'backdrop_path', ''),
    NULLIF(p_payload ->> 'original_language', ''),
    NULLIF(p_payload ->> 'tmdb_rating', '')::numeric,
    COALESCE((p_payload ->> 'vote_count')::integer, 0),
    COALESCE((p_payload ->> 'popularity')::numeric, 0),
    COALESCE(p_payload -> 'metadata', '{}'::jsonb),
    now()
  )
  ON CONFLICT (content_type, tmdb_id) DO UPDATE SET
    title = EXCLUDED.title,
    overview = EXCLUDED.overview,
    release_date = EXCLUDED.release_date,
    poster_path = EXCLUDED.poster_path,
    backdrop_path = EXCLUDED.backdrop_path,
    original_language = EXCLUDED.original_language,
    tmdb_rating = EXCLUDED.tmdb_rating,
    vote_count = EXCLUDED.vote_count,
    popularity = EXCLUDED.popularity,
    metadata = EXCLUDED.metadata,
    metadata_updated_at = now()
  RETURNING id INTO v_content_id;

  IF jsonb_typeof(p_payload -> 'genres') = 'array' THEN
    FOR v_genre IN SELECT * FROM jsonb_array_elements(p_payload -> 'genres')
    LOOP
      INSERT INTO public.genres (tmdb_genre_id, content_type, name)
      VALUES (
        (v_genre ->> 'tmdb_genre_id')::integer,
        v_content_type,
        v_genre ->> 'name'
      )
      ON CONFLICT (content_type, tmdb_genre_id) DO UPDATE SET
        name = EXCLUDED.name
      RETURNING id INTO v_genre_id;

      v_keep_genre_ids := array_append(v_keep_genre_ids, v_genre_id);

      INSERT INTO public.content_genres (content_id, genre_id)
      VALUES (v_content_id, v_genre_id)
      ON CONFLICT (content_id, genre_id) DO NOTHING;
    END LOOP;

    DELETE FROM public.content_genres
    WHERE content_id = v_content_id
      AND NOT (genre_id = ANY (v_keep_genre_ids));
  END IF;

  IF jsonb_typeof(p_payload -> 'keywords') = 'array' THEN
    FOR v_keyword IN SELECT * FROM jsonb_array_elements(p_payload -> 'keywords')
    LOOP
      INSERT INTO public.keywords (tmdb_keyword_id, name, source)
      VALUES (
        (v_keyword ->> 'tmdb_keyword_id')::integer,
        v_keyword ->> 'name',
        COALESCE(NULLIF(v_keyword ->> 'source', ''), 'tmdb')
      )
      ON CONFLICT (source, tmdb_keyword_id) DO UPDATE SET
        name = EXCLUDED.name
      RETURNING id INTO v_keyword_id;

      v_keep_keyword_ids := array_append(v_keep_keyword_ids, v_keyword_id);

      INSERT INTO public.content_keywords (content_id, keyword_id)
      VALUES (v_content_id, v_keyword_id)
      ON CONFLICT (content_id, keyword_id) DO NOTHING;
    END LOOP;

    DELETE FROM public.content_keywords
    WHERE content_id = v_content_id
      AND NOT (keyword_id = ANY (v_keep_keyword_ids));
  END IF;

  IF jsonb_typeof(p_payload -> 'seasons') = 'array' AND jsonb_array_length(p_payload -> 'seasons') > 0 THEN
    IF v_content_type <> 'tv' THEN
      RAISE EXCEPTION 'Seasons payload is only valid for tv content.'
        USING ERRCODE = 'check_violation';
    END IF;

    FOR v_season IN SELECT * FROM jsonb_array_elements(p_payload -> 'seasons')
    LOOP
      INSERT INTO public.seasons (
        content_id,
        season_number,
        name,
        overview,
        poster_path,
        air_date,
        episode_count,
        tmdb_rating,
        metadata_updated_at
      )
      VALUES (
        v_content_id,
        (v_season ->> 'season_number')::integer,
        v_season ->> 'name',
        COALESCE(v_season ->> 'overview', ''),
        NULLIF(v_season ->> 'poster_path', ''),
        NULLIF(v_season ->> 'air_date', '')::date,
        COALESCE((v_season ->> 'episode_count')::integer, 0),
        NULLIF(v_season ->> 'tmdb_rating', '')::numeric,
        now()
      )
      ON CONFLICT (content_id, season_number) DO UPDATE SET
        name = EXCLUDED.name,
        overview = EXCLUDED.overview,
        poster_path = EXCLUDED.poster_path,
        air_date = EXCLUDED.air_date,
        episode_count = EXCLUDED.episode_count,
        tmdb_rating = EXCLUDED.tmdb_rating,
        metadata_updated_at = now();
    END LOOP;
  END IF;

  RETURN v_content_id;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_content_metadata(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_content_metadata(jsonb) TO service_role;

ALTER FUNCTION public.update_updated_at_column() SET search_path = public;
ALTER FUNCTION public.enforce_season_references_tv() SET search_path = public;
ALTER FUNCTION public.prevent_tv_downgrade_with_seasons() SET search_path = public;
ALTER FUNCTION public.validate_comparison_references() SET search_path = public;
ALTER FUNCTION public.enforce_max_three_top_picks() SET search_path = public;
