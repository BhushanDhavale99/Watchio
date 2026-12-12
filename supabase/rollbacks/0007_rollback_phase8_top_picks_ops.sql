-- Phase 8 rollback: drop Top 3 Picks race-free helper functions (functions only; no table/policy/grant changes)

DROP FUNCTION IF EXISTS public.add_top_pick(uuid);
DROP FUNCTION IF EXISTS public.replace_top_pick(integer, uuid);
DROP FUNCTION IF EXISTS public.remove_top_pick(integer);
DROP FUNCTION IF EXISTS public.set_top_picks_order(uuid[]);

NOTIFY pgrst, 'reload schema';
