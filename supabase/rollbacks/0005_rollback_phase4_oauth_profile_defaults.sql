-- Rollback Reference for Phase 4 OAuth/Sanitized Profile Defaults (`202612040008`).
-- Restores the exact `public.handle_new_user()` body from `202612030005_phase2_hardening.sql`.
-- Development reset reference only; kept outside `supabase/migrations/`.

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
