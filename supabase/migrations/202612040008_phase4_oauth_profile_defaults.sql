-- Phase 4: Google/OAuth-aware, sanitized profile defaults.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_meta jsonb := COALESCE(NEW.raw_user_meta_data, '{}'::jsonb);
  v_id_hex text := pg_catalog.replace(NEW.id::text, '-', '');
  v_candidate text;
  v_clean text;
  v_base text := NULL;
  v_final text;
  v_avatar_url text;
BEGIN
  -- First usable source wins: username -> preferred_username -> full_name -> name -> email local part.
  -- Each candidate is reduced to [A-Za-z0-9_.-] (same charset as the server USERNAME_REGEX).
  FOREACH v_candidate IN ARRAY ARRAY[
    v_meta ->> 'username',
    v_meta ->> 'preferred_username',
    v_meta ->> 'full_name',
    v_meta ->> 'name',
    pg_catalog.split_part(COALESCE(NEW.email, ''), '@', 1)
  ]
  LOOP
    v_clean := pg_catalog.left(
      pg_catalog.regexp_replace(
        pg_catalog.regexp_replace(pg_catalog.btrim(COALESCE(v_candidate, '')), '\s+', '_', 'g'),
        '[^A-Za-z0-9_.-]', '', 'g'),
      32);
    IF pg_catalog.char_length(v_clean) >= 2 THEN
      v_base := v_clean;
      EXIT;
    END IF;
  END LOOP;

  IF v_base IS NULL THEN
    v_base := 'user_' || pg_catalog.substr(v_id_hex, 1, 8);
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.profiles AS p
    WHERE pg_catalog.lower(p.username) = pg_catalog.lower(v_base)
  ) THEN
    v_final := pg_catalog.left(v_base, 25) || '_' || pg_catalog.substr(v_id_hex, 1, 6);
  ELSE
    v_final := v_base;
  END IF;

  -- Avatar: email signups send avatar_url, Google sends avatar_url/picture. https only, max 500 chars.
  v_avatar_url := NULLIF(pg_catalog.btrim(COALESCE(v_meta ->> 'avatar_url', v_meta ->> 'picture', '')), '');
  IF v_avatar_url IS NOT NULL AND (
       v_avatar_url !~* '^https://[^[:space:]]+$' OR pg_catalog.char_length(v_avatar_url) > 500
     ) THEN
    v_avatar_url := NULL;
  END IF;

  INSERT INTO public.profiles (id, username, avatar_url)
  VALUES (NEW.id, v_final, v_avatar_url)
  ON CONFLICT (id) DO NOTHING;

  RETURN NEW;
EXCEPTION
  WHEN unique_violation THEN
    INSERT INTO public.profiles (id, username, avatar_url)
    VALUES (NEW.id, 'user_' || v_id_hex, v_avatar_url)
    ON CONFLICT (id) DO NOTHING;
    RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
