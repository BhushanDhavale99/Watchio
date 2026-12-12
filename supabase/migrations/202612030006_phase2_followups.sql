-- =============================================================================
-- Migration: 202612030006_phase2_followups.sql
-- Phase 2 Review Follow-Ups:
--   - Revoke redundant direct client INSERT on public.comparisons
--   - Add missing FK index idx_user_top_picks_content_id
--   - Preserve omitted scalar fields on sync_content_metadata conflict
--   - Order genres, keywords, and seasons deterministically to avoid deadlocks
--   - Revoke all table privileges from anon on private user tables
-- Safe to re-run (idempotent). Does NOT modify migrations 0001-0005.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. §3 Comparisons: remove redundant direct client INSERT privilege
--    All authenticated comparison writes now flow through the Express service
--    using service_role; clients retain UPDATE (user_choice) under owner RLS.
-- -----------------------------------------------------------------------------
REVOKE INSERT ON public.comparisons FROM PUBLIC, anon, authenticated;

GRANT UPDATE (user_choice) ON public.comparisons TO authenticated;
GRANT ALL ON public.comparisons TO service_role;

-- -----------------------------------------------------------------------------
-- 2. §4 Missing FK index on user_top_picks(content_id)
-- -----------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_user_top_picks_content_id
  ON public.user_top_picks (content_id);

-- -----------------------------------------------------------------------------
-- 3. §8 Defense in depth: remove all table privileges for anon on private tables
--    (Row Level Security already denies anon; revoking grants adds defense in depth.)
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.profiles, public.user_watchlist, public.comparisons,
  public.user_top_picks FROM anon;

-- -----------------------------------------------------------------------------
-- 4. §6 & §7 sync_content_metadata: partial-sync scalar preservation + deadlock-free
--    deterministic sorting for genres, keywords, and seasons.
-- -----------------------------------------------------------------------------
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
    title = CASE
      WHEN (p_payload ? 'title') THEN EXCLUDED.title
      ELSE public.content.title
    END,
    overview = CASE
      WHEN (p_payload ? 'overview') THEN EXCLUDED.overview
      ELSE public.content.overview
    END,
    release_date = CASE
      WHEN (p_payload ? 'release_date') THEN EXCLUDED.release_date
      ELSE public.content.release_date
    END,
    poster_path = CASE
      WHEN (p_payload ? 'poster_path') THEN EXCLUDED.poster_path
      ELSE public.content.poster_path
    END,
    backdrop_path = CASE
      WHEN (p_payload ? 'backdrop_path') THEN EXCLUDED.backdrop_path
      ELSE public.content.backdrop_path
    END,
    original_language = CASE
      WHEN (p_payload ? 'original_language') THEN EXCLUDED.original_language
      ELSE public.content.original_language
    END,
    tmdb_rating = CASE
      WHEN (p_payload ? 'tmdb_rating') THEN EXCLUDED.tmdb_rating
      ELSE public.content.tmdb_rating
    END,
    vote_count = CASE
      WHEN (p_payload ? 'vote_count') AND (p_payload -> 'vote_count') <> 'null'::jsonb
        THEN EXCLUDED.vote_count
      ELSE public.content.vote_count
    END,
    popularity = CASE
      WHEN (p_payload ? 'popularity') AND (p_payload -> 'popularity') <> 'null'::jsonb
        THEN EXCLUDED.popularity
      ELSE public.content.popularity
    END,
    metadata = CASE
      WHEN v_has_metadata THEN public.content.metadata || EXCLUDED.metadata
      ELSE public.content.metadata
    END,
    metadata_updated_at = pg_catalog.now()
  RETURNING id INTO v_content_id;

  -- Upsert genres in deterministic tmdb_genre_id order to prevent lock-order deadlocks
  IF pg_catalog.jsonb_typeof(p_payload -> 'genres') = 'array' THEN
    FOR v_genre IN
      SELECT ordered_genres.value
      FROM (
        SELECT DISTINCT ON ((elem ->> 'tmdb_genre_id')::integer)
          elem AS value,
          (elem ->> 'tmdb_genre_id')::integer AS sort_genre_id
        FROM pg_catalog.jsonb_array_elements(p_payload -> 'genres') AS elem
        ORDER BY (elem ->> 'tmdb_genre_id')::integer ASC
      ) AS ordered_genres
      ORDER BY ordered_genres.sort_genre_id ASC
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

  -- Upsert keywords in deterministic (source, tmdb_keyword_id) order to prevent deadlocks
  IF pg_catalog.jsonb_typeof(p_payload -> 'keywords') = 'array' THEN
    FOR v_keyword IN
      SELECT ordered_keywords.value
      FROM (
        SELECT DISTINCT ON (
          COALESCE(NULLIF(elem ->> 'source', ''), 'tmdb'),
          (elem ->> 'tmdb_keyword_id')::integer
        )
          elem AS value,
          COALESCE(NULLIF(elem ->> 'source', ''), 'tmdb') AS sort_source,
          (elem ->> 'tmdb_keyword_id')::integer AS sort_keyword_id
        FROM pg_catalog.jsonb_array_elements(p_payload -> 'keywords') AS elem
        ORDER BY
          COALESCE(NULLIF(elem ->> 'source', ''), 'tmdb') ASC,
          (elem ->> 'tmdb_keyword_id')::integer ASC
      ) AS ordered_keywords
      ORDER BY ordered_keywords.sort_source ASC, ordered_keywords.sort_keyword_id ASC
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

  -- Upsert seasons only when content_type = 'tv', sorted by season_number
  IF pg_catalog.jsonb_typeof(p_payload -> 'seasons') = 'array'
     AND pg_catalog.jsonb_array_length(p_payload -> 'seasons') > 0 THEN
    IF v_content_type <> 'tv' THEN
      RAISE EXCEPTION 'Seasons payload is only valid for tv content.'
        USING ERRCODE = 'check_violation';
    END IF;

    FOR v_season IN
      SELECT ordered_seasons.value
      FROM (
        SELECT DISTINCT ON ((elem ->> 'season_number')::integer)
          elem AS value,
          (elem ->> 'season_number')::integer AS sort_season_number
        FROM pg_catalog.jsonb_array_elements(p_payload -> 'seasons') AS elem
        ORDER BY (elem ->> 'season_number')::integer ASC
      ) AS ordered_seasons
      ORDER BY ordered_seasons.sort_season_number ASC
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
