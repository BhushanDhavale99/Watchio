-- =============================================================================
-- DEV RESET ONLY — DO NOT RUN IN PRODUCTION OR SHARED STAGING DATABASES
-- Rollback Reference: 202612030006_phase2_followups.sql
--
-- What this script REVERTS (back to migration 202612030005 state):
--   - Drops idx_user_top_picks_content_id
--   - Restores 0005 column-limited authenticated INSERT grant on public.comparisons
--   - Restores anon SELECT, INSERT, UPDATE, DELETE table privileges on private
--     tables (RLS policies continue blocking anon)
--   - Restores the 0005 definition of public.sync_content_metadata(jsonb)
--
-- What this script DOES NOT revert:
--   - Any metadata merged or records inserted during/after migration 0006
-- =============================================================================

-- 1. Drop added Top Picks FK index
DROP INDEX IF EXISTS public.idx_user_top_picks_content_id;

-- 2. Restore 0005 non-score INSERT column privilege for authenticated on comparisons
GRANT INSERT (
  user_id,
  comparison_type,
  content_type,
  first_content_id,
  second_content_id,
  first_season_id,
  second_season_id,
  user_choice
) ON public.comparisons TO authenticated;

-- 3. Restore pre-0006 anon table-level grants on private tables (RLS still denies anon; dev resets only)
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.user_watchlist,
  public.user_top_picks TO anon;
GRANT SELECT, DELETE ON public.comparisons TO anon;

-- 4. Restore 0005 version of sync_content_metadata(jsonb)
CREATE OR REPLACE FUNCTION public.sync_content_metadata(p_payload jsonb)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_content_id uuid;
  v_tmdb_id integer;
  v_content_type text;
  v_has_metadata boolean;
  v_genre jsonb;
  v_genre_id uuid;
  v_keyword jsonb;
  v_keyword_id uuid;
  v_season jsonb;
  v_season_number integer;
  v_season_name text;
  v_keep_genre_ids uuid[] := ARRAY[]::uuid[];
  v_keep_keyword_ids uuid[] := ARRAY[]::uuid[];
BEGIN
  v_tmdb_id := (p_payload ->> 'tmdb_id')::integer;
  v_content_type := p_payload ->> 'content_type';

  IF v_content_type NOT IN ('movie', 'tv') THEN
    RAISE EXCEPTION 'Unsupported content_type %. Expected movie or tv.', v_content_type
      USING ERRCODE = 'check_violation';
  END IF;

  v_has_metadata := (p_payload ? 'metadata') AND pg_catalog.jsonb_typeof(p_payload -> 'metadata') = 'object';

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
    CASE WHEN v_has_metadata THEN p_payload -> 'metadata' ELSE '{}'::jsonb END,
    pg_catalog.now()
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
    metadata = CASE
      WHEN v_has_metadata THEN public.content.metadata || EXCLUDED.metadata
      ELSE public.content.metadata
    END,
    metadata_updated_at = pg_catalog.now()
  RETURNING id INTO v_content_id;

  IF pg_catalog.jsonb_typeof(p_payload -> 'genres') = 'array' THEN
    FOR v_genre IN SELECT * FROM pg_catalog.jsonb_array_elements(p_payload -> 'genres')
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

      v_keep_genre_ids := pg_catalog.array_append(v_keep_genre_ids, v_genre_id);

      INSERT INTO public.content_genres (content_id, genre_id)
      VALUES (v_content_id, v_genre_id)
      ON CONFLICT (content_id, genre_id) DO NOTHING;
    END LOOP;

    DELETE FROM public.content_genres AS cg
    WHERE cg.content_id = v_content_id
      AND NOT (cg.genre_id = ANY (v_keep_genre_ids));
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload -> 'keywords') = 'array' THEN
    FOR v_keyword IN SELECT * FROM pg_catalog.jsonb_array_elements(p_payload -> 'keywords')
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

      v_keep_keyword_ids := pg_catalog.array_append(v_keep_keyword_ids, v_keyword_id);

      INSERT INTO public.content_keywords (content_id, keyword_id)
      VALUES (v_content_id, v_keyword_id)
      ON CONFLICT (content_id, keyword_id) DO NOTHING;
    END LOOP;

    DELETE FROM public.content_keywords AS ck
    WHERE ck.content_id = v_content_id
      AND NOT (ck.keyword_id = ANY (v_keep_keyword_ids));
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload -> 'seasons') = 'array'
     AND pg_catalog.jsonb_array_length(p_payload -> 'seasons') > 0 THEN
    IF v_content_type <> 'tv' THEN
      RAISE EXCEPTION 'Seasons payload is only valid for tv content.'
        USING ERRCODE = 'check_violation';
    END IF;

    FOR v_season IN SELECT * FROM pg_catalog.jsonb_array_elements(p_payload -> 'seasons')
    LOOP
      v_season_number := (v_season ->> 'season_number')::integer;
      v_season_name := COALESCE(
        NULLIF(pg_catalog.btrim(COALESCE(v_season ->> 'name', '')), ''),
        'Season ' || v_season_number::text
      );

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
        v_season_number,
        v_season_name,
        COALESCE(v_season ->> 'overview', ''),
        NULLIF(v_season ->> 'poster_path', ''),
        NULLIF(v_season ->> 'air_date', '')::date,
        COALESCE((v_season ->> 'episode_count')::integer, 0),
        NULLIF(v_season ->> 'tmdb_rating', '')::numeric,
        pg_catalog.now()
      )
      ON CONFLICT (content_id, season_number) DO UPDATE SET
        name = EXCLUDED.name,
        overview = EXCLUDED.overview,
        poster_path = EXCLUDED.poster_path,
        air_date = EXCLUDED.air_date,
        episode_count = EXCLUDED.episode_count,
        tmdb_rating = EXCLUDED.tmdb_rating,
        metadata_updated_at = pg_catalog.now();
    END LOOP;
  END IF;

  RETURN v_content_id;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_content_metadata(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_content_metadata(jsonb) TO service_role;
