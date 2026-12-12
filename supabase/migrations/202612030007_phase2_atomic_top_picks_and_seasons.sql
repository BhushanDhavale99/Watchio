-- =============================================================================
-- Migration: 202612030007_phase2_atomic_top_picks_and_seasons.sql
-- Phase 2 Fixes:
--   1. Preserve omitted season fields (name, overview, poster_path, air_date,
--      episode_count, tmdb_rating) on partial season conflict updates inside
--      public.sync_content_metadata(jsonb), while still applying defaults on INSERT.
--   2. Add p_replace_all (default true) mode to public.reorder_top_picks so
--      single-slot assignments (PUT /api/v1/top-picks { content_id, rank })
--      also execute atomically inside a single advisory-locked transaction.
-- Safe to re-run (idempotent). Does NOT modify migrations 0001-0006.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. sync_content_metadata: preserve omitted season fields on conflict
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
      WHEN (p_payload ? 'title') AND NULLIF(pg_catalog.btrim(COALESCE(p_payload ->> 'title', '')), '') IS NOT NULL
        THEN EXCLUDED.title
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

  -- Upsert seasons only when content_type = 'tv', sorted by season_number,
  -- preserving omitted season fields on conflict while defaulting new inserts.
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
        name = CASE
          WHEN (v_season ? 'name')
               AND NULLIF(pg_catalog.btrim(COALESCE(v_season ->> 'name', '')), '') IS NOT NULL
            THEN EXCLUDED.name
          ELSE public.seasons.name
        END,
        overview = CASE
          WHEN (v_season ? 'overview') THEN EXCLUDED.overview
          ELSE public.seasons.overview
        END,
        poster_path = CASE
          WHEN (v_season ? 'poster_path') THEN EXCLUDED.poster_path
          ELSE public.seasons.poster_path
        END,
        air_date = CASE
          WHEN (v_season ? 'air_date') THEN EXCLUDED.air_date
          ELSE public.seasons.air_date
        END,
        episode_count = CASE
          WHEN (v_season ? 'episode_count') AND (v_season -> 'episode_count') <> 'null'::jsonb
            THEN EXCLUDED.episode_count
          ELSE public.seasons.episode_count
        END,
        tmdb_rating = CASE
          WHEN (v_season ? 'tmdb_rating') THEN EXCLUDED.tmdb_rating
          ELSE public.seasons.tmdb_rating
        END,
        metadata_updated_at = pg_catalog.now();
    END LOOP;
  END IF;

  RETURN v_content_id;
END;
$$;

REVOKE ALL ON FUNCTION public.sync_content_metadata(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.sync_content_metadata(jsonb) TO service_role;

-- -----------------------------------------------------------------------------
-- 2. reorder_top_picks: support both full list reorder/swap (p_replace_all = true)
--    and race-free single-slot assignment (p_replace_all = false)
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.reorder_top_picks(jsonb);

CREATE OR REPLACE FUNCTION public.reorder_top_picks(
  p_picks jsonb,
  p_replace_all boolean DEFAULT true
)
RETURNS SETOF public.user_top_picks
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_item jsonb;
  v_content_id uuid;
  v_rank_num numeric;
  v_rank smallint;
  v_content_ids uuid[] := ARRAY[]::uuid[];
  v_ranks smallint[] := ARRAY[]::smallint[];
  v_idx integer;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.'
      USING ERRCODE = 'insufficient_privilege';
  END IF;

  IF p_picks IS NULL OR pg_catalog.jsonb_typeof(p_picks) <> 'array' THEN
    RAISE EXCEPTION 'p_picks must be a JSON array.'
      USING ERRCODE = 'check_violation';
  END IF;

  IF pg_catalog.jsonb_array_length(p_picks) > 3 THEN
    RAISE EXCEPTION 'Users cannot have more than 3 active Top Picks.'
      USING ERRCODE = 'check_violation';
  END IF;

  FOR v_item IN SELECT * FROM pg_catalog.jsonb_array_elements(p_picks)
  LOOP
    IF pg_catalog.jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each Top Pick item must be a JSON object.'
        USING ERRCODE = 'check_violation';
    END IF;

    v_content_id := (v_item ->> 'content_id')::uuid;
    IF v_content_id IS NULL THEN
      RAISE EXCEPTION 'Each Top Pick item requires a non-null content_id.'
        USING ERRCODE = 'check_violation';
    END IF;

    v_rank_num := (v_item ->> 'rank')::numeric;

    IF v_rank_num IS NULL
       OR v_rank_num <> pg_catalog.trunc(v_rank_num)
       OR v_rank_num < 1
       OR v_rank_num > 3 THEN
      RAISE EXCEPTION 'Top Pick rank must be an integer between 1 and 3.'
        USING ERRCODE = 'check_violation';
    END IF;

    v_rank := v_rank_num::smallint;

    IF v_rank = ANY (v_ranks) THEN
      RAISE EXCEPTION 'Duplicate Top Pick rank % is not permitted.', v_rank
        USING ERRCODE = 'unique_violation';
    END IF;

    IF v_content_id = ANY (v_content_ids) THEN
      RAISE EXCEPTION 'Duplicate Top Pick content_id % is not permitted.', v_content_id
        USING ERRCODE = 'unique_violation';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM public.content AS c WHERE c.id = v_content_id) THEN
      RAISE EXCEPTION 'Referenced content % does not exist.', v_content_id
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    v_content_ids := pg_catalog.array_append(v_content_ids, v_content_id);
    v_ranks := pg_catalog.array_append(v_ranks, v_rank);
  END LOOP;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('watchio_top_picks:' || v_user_id::text)
  );

  IF COALESCE(p_replace_all, true) THEN
    IF pg_catalog.cardinality(v_content_ids) = 0 THEN
      DELETE FROM public.user_top_picks AS utp
      WHERE utp.user_id = v_user_id;
    ELSE
      DELETE FROM public.user_top_picks AS utp
      WHERE utp.user_id = v_user_id
        AND NOT (utp.content_id = ANY (v_content_ids));

      FOR v_idx IN 1..pg_catalog.cardinality(v_content_ids)
      LOOP
        UPDATE public.user_top_picks AS utp
        SET rank = v_ranks[v_idx]
        WHERE utp.user_id = v_user_id
          AND utp.content_id = v_content_ids[v_idx];

        IF NOT FOUND THEN
          INSERT INTO public.user_top_picks (user_id, content_id, rank)
          VALUES (v_user_id, v_content_ids[v_idx], v_ranks[v_idx]);
        END IF;
      END LOOP;
    END IF;
  ELSE
    -- Single-slot / partial assignment mode: upsert atomically by (user_id, rank)
    IF pg_catalog.cardinality(v_content_ids) > 0 THEN
      FOR v_idx IN 1..pg_catalog.cardinality(v_content_ids)
      LOOP
        UPDATE public.user_top_picks AS utp
        SET content_id = v_content_ids[v_idx]
        WHERE utp.user_id = v_user_id
          AND utp.rank = v_ranks[v_idx];

        IF NOT FOUND THEN
          INSERT INTO public.user_top_picks (user_id, content_id, rank)
          VALUES (v_user_id, v_content_ids[v_idx], v_ranks[v_idx]);
        END IF;
      END LOOP;
    END IF;
  END IF;

  SET CONSTRAINTS public.uq_user_top_picks_user_rank IMMEDIATE;

  RETURN QUERY
  SELECT *
  FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id
  ORDER BY utp.rank ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_top_picks(jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_top_picks(jsonb, boolean) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 3. Restrict direct EXECUTE on trigger functions (triggers keep firing;
--    handle_new_user was already revoked in 0005)
-- -----------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.update_updated_at_column() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_season_references_tv() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.prevent_tv_downgrade_with_seasons() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.validate_comparison_references() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.enforce_max_three_top_picks() FROM PUBLIC, anon, authenticated;

