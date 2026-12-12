-- =============================================================================
-- Migration: 202612030002_integrity_triggers_and_functions.sql
-- Phase 2: Updated-at triggers, Auth profile auto-creation, Season-to-TV checks,
--          Comparison cross-table validation, and Concurrency-safe Top 3 Picks.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Automatic updated_at timestamp maintenance
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_updated_at_column()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_content_updated_at ON public.content;
CREATE TRIGGER trg_content_updated_at
  BEFORE UPDATE ON public.content
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_genres_updated_at ON public.genres;
CREATE TRIGGER trg_genres_updated_at
  BEFORE UPDATE ON public.genres
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_keywords_updated_at ON public.keywords;
CREATE TRIGGER trg_keywords_updated_at
  BEFORE UPDATE ON public.keywords
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_seasons_updated_at ON public.seasons;
CREATE TRIGGER trg_seasons_updated_at
  BEFORE UPDATE ON public.seasons
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_user_watchlist_updated_at ON public.user_watchlist;
CREATE TRIGGER trg_user_watchlist_updated_at
  BEFORE UPDATE ON public.user_watchlist
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

DROP TRIGGER IF EXISTS trg_user_top_picks_updated_at ON public.user_top_picks;
CREATE TRIGGER trg_user_top_picks_updated_at
  BEFORE UPDATE ON public.user_top_picks
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- -----------------------------------------------------------------------------
-- 2. Auto-create Profile on Supabase Auth Registration (non-blocking & conflict-safe)
-- -----------------------------------------------------------------------------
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

  -- Serialize candidate check only against duplicate username collision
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
    -- Guarantee Auth registration never fails if simultaneous username collision occurs
    INSERT INTO public.profiles (id, username, avatar_url)
    VALUES (NEW.id, 'user_' || replace(NEW.id::text, '-', ''), v_avatar_url)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 3. Enforce that seasons may only belong to TV Series content
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_season_references_tv()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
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

DROP TRIGGER IF EXISTS trg_seasons_require_tv ON public.seasons;
CREATE TRIGGER trg_seasons_require_tv
  BEFORE INSERT OR UPDATE OF content_id ON public.seasons
  FOR EACH ROW EXECUTE FUNCTION public.enforce_season_references_tv();

CREATE OR REPLACE FUNCTION public.prevent_tv_downgrade_with_seasons()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF OLD.content_type = 'tv' AND NEW.content_type <> 'tv' THEN
    IF EXISTS (SELECT 1 FROM public.seasons WHERE content_id = NEW.id) THEN
      RAISE EXCEPTION 'Cannot change content_type to ''%'' while seasons exist for content %.', NEW.content_type, NEW.id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_content_prevent_tv_downgrade ON public.content;
CREATE TRIGGER trg_content_prevent_tv_downgrade
  BEFORE UPDATE OF content_type ON public.content
  FOR EACH ROW EXECUTE FUNCTION public.prevent_tv_downgrade_with_seasons();

-- -----------------------------------------------------------------------------
-- 4. Cross-table Comparison Rules Validation Trigger
--    Enforces: Movie-vs-Movie, TV-vs-TV, and same-series Season-vs-Season.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_comparison_references()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_first_type text;
  v_second_type text;
  v_season_a_parent uuid;
  v_season_b_parent uuid;
BEGIN
  SELECT content_type INTO v_first_type FROM public.content WHERE id = NEW.first_content_id;
  SELECT content_type INTO v_second_type FROM public.content WHERE id = NEW.second_content_id;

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
    SELECT content_id INTO v_season_a_parent FROM public.seasons WHERE id = NEW.first_season_id;
    SELECT content_id INTO v_season_b_parent FROM public.seasons WHERE id = NEW.second_season_id;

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

DROP TRIGGER IF EXISTS trg_comparisons_validate_refs ON public.comparisons;
CREATE TRIGGER trg_comparisons_validate_refs
  BEFORE INSERT OR UPDATE ON public.comparisons
  FOR EACH ROW EXECUTE FUNCTION public.validate_comparison_references();

-- -----------------------------------------------------------------------------
-- 5. Concurrency-Safe Maximum 3 Top Picks Trigger
--    Uses transaction-scoped per-user advisory locking so parallel requests
--    cannot race past the 3-pick limit.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_max_three_top_picks()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_active_count integer;
BEGIN
  -- Serialize concurrent inserts/updates per user inside the active transaction
  PERFORM pg_advisory_xact_lock(hashtext('watchio_top_picks:' || NEW.user_id::text));

  SELECT count(*)
  INTO v_active_count
  FROM public.user_top_picks
  WHERE user_id = NEW.user_id
    AND id <> COALESCE(NEW.id, '00000000-0000-0000-0000-000000000000'::uuid);

  IF v_active_count >= 3 THEN
    RAISE EXCEPTION 'Users cannot have more than 3 active Top Picks.'
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_user_top_picks_max_three ON public.user_top_picks;
CREATE TRIGGER trg_user_top_picks_max_three
  BEFORE INSERT OR UPDATE OF user_id ON public.user_top_picks
  FOR EACH ROW EXECUTE FUNCTION public.enforce_max_three_top_picks();
