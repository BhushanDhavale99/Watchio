-- =============================================================================
-- Migration: 202612030005_phase2_hardening.sql
-- Phase 2 Hardening: Metadata merge/preservation, case-insensitive usernames,
-- atomic Top Picks rank swaps, shared-table TRUNCATE lockdown, FK/redundant
-- index cleanup, SET search_path = '' across functions, and comparisons column
-- write restrictions.
-- Safe to re-run (idempotent). Does NOT modify migrations 0001-0004.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. §2.2 Normalize & Deduplicate Existing Case-Insensitive Usernames Safely
--    Renames only later conflicting rows without deleting user records, then
--    enforces case-insensitive uniqueness via uq_profiles_username_lower.
-- -----------------------------------------------------------------------------
DO $$
DECLARE
  v_dup record;
  v_candidate text;
  v_suffix text;
BEGIN
  FOR v_dup IN
    WITH ranked AS (
      SELECT
        id,
        username,
        row_number() OVER (
          PARTITION BY lower(username)
          ORDER BY created_at ASC, id ASC
        ) AS rn
      FROM public.profiles
    )
    SELECT id, username
    FROM ranked
    WHERE rn > 1
    ORDER BY id ASC
  LOOP
    v_suffix := '_' || substr(replace(v_dup.id::text, '-', ''), 1, 6);
    v_candidate := left(trim(v_dup.username), 25) || v_suffix;

    IF char_length(trim(v_candidate)) < 2
       OR EXISTS (
         SELECT 1
         FROM public.profiles AS p
         WHERE p.id <> v_dup.id
           AND lower(p.username) = lower(v_candidate)
       ) THEN
      v_candidate := 'user_' || replace(v_dup.id::text, '-', '');
    END IF;

    UPDATE public.profiles
    SET username = v_candidate
    WHERE id = v_dup.id;

    RAISE NOTICE 'Renamed duplicate case-insensitive profile % from "%" to "%".',
      v_dup.id, v_dup.username, v_candidate;
  END LOOP;
END;
$$;

ALTER TABLE public.profiles DROP CONSTRAINT IF EXISTS uq_profiles_username;
DROP INDEX IF EXISTS public.idx_profiles_username_lower;

CREATE UNIQUE INDEX IF NOT EXISTS uq_profiles_username_lower
  ON public.profiles (lower(username));

-- -----------------------------------------------------------------------------
-- 2. §2.3 & §3 Top Picks Deferrable Rank Constraint + Index & Constraint Cleanup
-- -----------------------------------------------------------------------------
ALTER TABLE public.user_top_picks
  DROP CONSTRAINT IF EXISTS uq_user_top_picks_user_rank;
DROP INDEX IF EXISTS public.idx_user_top_picks_user_rank;

ALTER TABLE public.user_top_picks
  ADD CONSTRAINT uq_user_top_picks_user_rank
  UNIQUE (user_id, rank) DEFERRABLE INITIALLY DEFERRED;

-- Add missing FK indexes on public.comparisons
CREATE INDEX IF NOT EXISTS idx_comparisons_second_content_id
  ON public.comparisons (second_content_id);

CREATE INDEX IF NOT EXISTS idx_comparisons_first_season_id
  ON public.comparisons (first_season_id);

CREATE INDEX IF NOT EXISTS idx_comparisons_second_season_id
  ON public.comparisons (second_season_id);

-- Drop redundant indexes (no queries filter content by tmdb_id alone;
-- composite/unique indexes cover content_type, user_id, and (content_id, season_number))
DROP INDEX IF EXISTS public.idx_content_type;
DROP INDEX IF EXISTS public.idx_content_tmdb_id;
DROP INDEX IF EXISTS public.idx_user_watchlist_user_id;
DROP INDEX IF EXISTS public.idx_seasons_content_id;

-- Drop unused uq_seasons_id_content (same-series integrity is enforced by trg_comparisons_validate_refs)
ALTER TABLE public.seasons DROP CONSTRAINT IF EXISTS uq_seasons_id_content;

-- -----------------------------------------------------------------------------
-- 3. §3 & §2.1 & §2.2 & §2.3 Harden Functions with SET search_path = ''
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at = pg_catalog.now();
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw_username text;
  v_base_username text;
  v_final_username text;
  v_avatar_url text;
BEGIN
  v_raw_username := NULLIF(pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data ->> 'username', '')), '');
  IF v_raw_username IS NULL THEN
    v_base_username := 'user_' || pg_catalog.substr(pg_catalog.replace(NEW.id::text, '-', ''), 1, 8);
  ELSE
    v_base_username := pg_catalog.left(pg_catalog.regexp_replace(v_raw_username, '\s+', '_', 'g'), 32);
    IF pg_catalog.char_length(v_base_username) < 2 THEN
      v_base_username := 'user_' || pg_catalog.substr(pg_catalog.replace(NEW.id::text, '-', ''), 1, 8);
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles AS p
    WHERE pg_catalog.lower(p.username) = pg_catalog.lower(v_base_username)
  ) THEN
    v_final_username := pg_catalog.left(v_base_username, 25) || '_' || pg_catalog.substr(pg_catalog.replace(NEW.id::text, '-', ''), 1, 6);
  ELSE
    v_final_username := v_base_username;
  END IF;

  v_avatar_url := NULLIF(pg_catalog.btrim(COALESCE(NEW.raw_user_meta_data ->> 'avatar_url', '')), '');

  INSERT INTO public.profiles (id, username, avatar_url)
  VALUES (NEW.id, v_final_username, v_avatar_url)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
EXCEPTION
  WHEN unique_violation THEN
    INSERT INTO public.profiles (id, username, avatar_url)
    VALUES (NEW.id, 'user_' || pg_catalog.replace(NEW.id::text, '-', ''), v_avatar_url)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.enforce_season_references_tv()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_content_type text;
BEGIN
  SELECT c.content_type
  INTO v_content_type
  FROM public.content AS c
  WHERE c.id = NEW.content_id;

  IF v_content_type IS NULL THEN
    RAISE EXCEPTION 'Parent content % does not exist.', NEW.content_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_content_type <> 'tv' THEN
    RAISE EXCEPTION 'Seasons can only reference content with content_type = ''tv'' (got ''%'').', v_content_type
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_tv_downgrade_with_seasons()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.content_type = 'tv' AND NEW.content_type <> 'tv' THEN
    IF EXISTS (SELECT 1 FROM public.seasons AS s WHERE s.content_id = NEW.id) THEN
      RAISE EXCEPTION 'Cannot change content_type to ''%'' while seasons exist for content %.', NEW.content_type, NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.validate_comparison_references()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_first_type text;
  v_second_type text;
  v_season_a_parent uuid;
  v_season_b_parent uuid;
BEGIN
  SELECT c.content_type INTO v_first_type FROM public.content AS c WHERE c.id = NEW.first_content_id;
  SELECT c.content_type INTO v_second_type FROM public.content AS c WHERE c.id = NEW.second_content_id;

  IF v_first_type IS NULL OR v_second_type IS NULL THEN
    RAISE EXCEPTION 'Both comparison content items must exist.'
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF v_first_type <> v_second_type THEN
    RAISE EXCEPTION 'Movie vs TV Series comparisons are not permitted (% vs %).', v_first_type, v_second_type
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_first_type <> NEW.content_type THEN
    RAISE EXCEPTION 'Comparison content_type (%) does not match referenced content records (%).', NEW.content_type, v_first_type
      USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.comparison_type = 'season_vs_season' THEN
    SELECT s.content_id INTO v_season_a_parent FROM public.seasons AS s WHERE s.id = NEW.first_season_id;
    SELECT s.content_id INTO v_season_b_parent FROM public.seasons AS s WHERE s.id = NEW.second_season_id;

    IF v_season_a_parent IS NULL OR v_season_b_parent IS NULL THEN
      RAISE EXCEPTION 'Both referenced seasons must exist for season_vs_season comparisons.'
        USING ERRCODE = 'foreign_key_violation';
    END IF;

    IF v_season_a_parent <> NEW.first_content_id OR v_season_b_parent <> NEW.second_content_id THEN
      RAISE EXCEPTION 'Both seasons must belong to the same parent TV series (%).', NEW.first_content_id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_max_three_top_picks()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_active_count integer;
BEGIN
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('watchio_top_picks:' || NEW.user_id::text));

  SELECT pg_catalog.count(*)
  INTO v_active_count
  FROM public.user_top_picks AS utp
  WHERE utp.user_id = NEW.user_id
    AND utp.id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

  IF v_active_count >= 3 THEN
    RAISE EXCEPTION 'Users cannot have more than 3 active Top Picks.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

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

  -- Upsert genres and sync content_genres atomically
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

  -- Upsert keywords and sync content_keywords atomically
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

  -- Upsert seasons only when content_type = 'tv'; default empty/missing season name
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

-- Atomic transactional reorder/swap helper for authenticated users' Top 3 Picks
CREATE OR REPLACE FUNCTION public.reorder_top_picks(p_picks jsonb)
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

  SET CONSTRAINTS public.uq_user_top_picks_user_rank IMMEDIATE;

  RETURN QUERY
  SELECT *
  FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id
  ORDER BY utp.rank ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.reorder_top_picks(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.reorder_top_picks(jsonb) TO authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 4. §2.4 & §4 Lock Down Shared Table Privileges & Comparisons Write Columns
-- -----------------------------------------------------------------------------
REVOKE ALL ON public.content, public.genres, public.content_genres,
  public.keywords, public.content_keywords, public.seasons
  FROM PUBLIC, anon, authenticated;

GRANT SELECT ON public.content, public.genres, public.content_genres,
  public.keywords, public.content_keywords, public.seasons
  TO authenticated;

GRANT ALL ON public.content, public.genres, public.content_genres,
  public.keywords, public.content_keywords, public.seasons
  TO service_role;

-- Prevent TRUNCATE/REFERENCES/TRIGGER abuse by client roles on user-owned tables
REVOKE TRUNCATE, REFERENCES, TRIGGER ON public.profiles, public.user_watchlist,
  public.comparisons, public.user_top_picks FROM PUBLIC, anon, authenticated;

-- Restrict client-side comparisons updates strictly to user_choice,
-- and disallow direct client-side score/weight writes on INSERT.
REVOKE UPDATE ON public.comparisons FROM PUBLIC, anon, authenticated;
GRANT UPDATE (user_choice) ON public.comparisons TO authenticated;

REVOKE INSERT ON public.comparisons FROM PUBLIC, anon, authenticated;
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

GRANT ALL ON public.comparisons TO service_role;
