-- Phase 8: race-free Top 3 Picks operations (functions only; no table/policy/grant changes)

CREATE OR REPLACE FUNCTION public.add_top_pick(p_content_id uuid)
RETURNS SETOF public.user_top_picks
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_count integer;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_content_id IS NULL THEN
    RAISE EXCEPTION 'content id is required.' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('watchio_top_picks:' || v_user_id::text)
  );

  IF NOT EXISTS (SELECT 1 FROM public.content AS c WHERE c.id = p_content_id) THEN
    RAISE EXCEPTION 'Referenced content % does not exist.', p_content_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.user_top_picks AS utp
    WHERE utp.user_id = v_user_id AND utp.content_id = p_content_id
  ) THEN
    RAISE EXCEPTION 'This title is already in your Top 3.' USING ERRCODE = 'unique_violation';
  END IF;

  -- Heal any legacy rank gaps (unique(user_id, rank) is deferred, so this is safe in-transaction).
  UPDATE public.user_top_picks AS utp
  SET rank = ranked.new_rank::smallint
  FROM (
    SELECT t.id, pg_catalog.row_number() OVER (ORDER BY t.rank ASC, t.created_at ASC) AS new_rank
    FROM public.user_top_picks AS t
    WHERE t.user_id = v_user_id
  ) AS ranked
  WHERE utp.id = ranked.id AND utp.rank <> ranked.new_rank;

  SELECT pg_catalog.count(*) INTO v_count
  FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id;

  IF v_count >= 3 THEN
    RAISE EXCEPTION 'Users cannot have more than 3 active Top Picks.' USING ERRCODE = 'check_violation';
  END IF;

  INSERT INTO public.user_top_picks (user_id, content_id, rank)
  VALUES (v_user_id, p_content_id, (v_count + 1)::smallint);

  SET CONSTRAINTS public.uq_user_top_picks_user_rank IMMEDIATE;

  RETURN QUERY
  SELECT utp.* FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id ORDER BY utp.rank ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.replace_top_pick(p_rank integer, p_content_id uuid)
RETURNS SETOF public.user_top_picks
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_current uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_rank IS NULL OR p_rank < 1 OR p_rank > 3 THEN
    RAISE EXCEPTION 'Top Pick rank must be an integer between 1 and 3.' USING ERRCODE = 'check_violation';
  END IF;
  IF p_content_id IS NULL THEN
    RAISE EXCEPTION 'content id is required.' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('watchio_top_picks:' || v_user_id::text)
  );

  IF NOT EXISTS (SELECT 1 FROM public.content AS c WHERE c.id = p_content_id) THEN
    RAISE EXCEPTION 'Referenced content % does not exist.', p_content_id
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  SELECT utp.content_id INTO v_current
  FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id AND utp.rank = p_rank;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Top Pick exists at rank %.', p_rank USING ERRCODE = 'no_data_found';
  END IF;

  IF v_current IS DISTINCT FROM p_content_id THEN
    IF EXISTS (
      SELECT 1 FROM public.user_top_picks AS utp
      WHERE utp.user_id = v_user_id AND utp.content_id = p_content_id
    ) THEN
      RAISE EXCEPTION 'This title is already in your Top 3.' USING ERRCODE = 'unique_violation';
    END IF;

    UPDATE public.user_top_picks AS utp
    SET content_id = p_content_id
    WHERE utp.user_id = v_user_id AND utp.rank = p_rank;
  END IF;

  RETURN QUERY
  SELECT utp.* FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id ORDER BY utp.rank ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.remove_top_pick(p_rank integer)
RETURNS SETOF public.user_top_picks
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_rank IS NULL OR p_rank < 1 OR p_rank > 3 THEN
    RAISE EXCEPTION 'Top Pick rank must be an integer between 1 and 3.' USING ERRCODE = 'check_violation';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('watchio_top_picks:' || v_user_id::text)
  );

  DELETE FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id AND utp.rank = p_rank;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'No Top Pick exists at rank %.', p_rank USING ERRCODE = 'no_data_found';
  END IF;

  UPDATE public.user_top_picks AS utp
  SET rank = ranked.new_rank::smallint
  FROM (
    SELECT t.id, pg_catalog.row_number() OVER (ORDER BY t.rank ASC, t.created_at ASC) AS new_rank
    FROM public.user_top_picks AS t
    WHERE t.user_id = v_user_id
  ) AS ranked
  WHERE utp.id = ranked.id AND utp.rank <> ranked.new_rank;

  SET CONSTRAINTS public.uq_user_top_picks_user_rank IMMEDIATE;

  RETURN QUERY
  SELECT utp.* FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id ORDER BY utp.rank ASC;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_top_picks_order(p_content_ids uuid[])
RETURNS SETOF public.user_top_picks
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid;
  v_len integer;
  v_current_count integer;
  v_matching integer;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_content_ids IS NULL THEN
    RAISE EXCEPTION 'content ids are required.' USING ERRCODE = 'check_violation';
  END IF;

  v_len := COALESCE(pg_catalog.cardinality(p_content_ids), 0);
  IF v_len > 3 THEN
    RAISE EXCEPTION 'Users cannot have more than 3 active Top Picks.' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_catalog.unnest(p_content_ids) AS x(id) WHERE x.id IS NULL) THEN
    RAISE EXCEPTION 'content ids must not contain null.' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT pg_catalog.count(DISTINCT x.id) FROM pg_catalog.unnest(p_content_ids) AS x(id)) <> v_len THEN
    RAISE EXCEPTION 'Duplicate content ids are not permitted.' USING ERRCODE = 'unique_violation';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('watchio_top_picks:' || v_user_id::text)
  );

  SELECT pg_catalog.count(*) INTO v_current_count
  FROM public.user_top_picks AS utp WHERE utp.user_id = v_user_id;

  SELECT pg_catalog.count(*) INTO v_matching
  FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id AND utp.content_id = ANY (p_content_ids);

  -- The submitted set must equal the user's current set exactly (pure reorder).
  IF v_current_count <> v_len OR v_matching <> v_len THEN
    RAISE EXCEPTION 'Your Top 3 changed. Refresh and try again.' USING ERRCODE = 'serialization_failure';
  END IF;

  IF v_len > 0 THEN
    UPDATE public.user_top_picks AS utp
    SET rank = a.ord::smallint
    FROM pg_catalog.unnest(p_content_ids) WITH ORDINALITY AS a(content_id, ord)
    WHERE utp.user_id = v_user_id AND utp.content_id = a.content_id AND utp.rank <> a.ord;
  END IF;

  SET CONSTRAINTS public.uq_user_top_picks_user_rank IMMEDIATE;

  RETURN QUERY
  SELECT utp.* FROM public.user_top_picks AS utp
  WHERE utp.user_id = v_user_id ORDER BY utp.rank ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.add_top_pick(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.replace_top_pick(integer, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.remove_top_pick(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.set_top_picks_order(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.add_top_pick(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.replace_top_pick(integer, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.remove_top_pick(integer) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.set_top_picks_order(uuid[]) TO authenticated, service_role;

NOTIFY pgrst, 'reload schema';
