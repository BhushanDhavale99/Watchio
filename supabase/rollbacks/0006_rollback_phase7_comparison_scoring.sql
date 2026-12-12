-- Rollback Reference for Phase 7 comparison scoring (`202612060009`).
-- Development reset reference only; kept outside `supabase/migrations/`.
-- Scored rows are kept; unscored (NULL) scores are set back to 0 so NOT NULL can be restored.

ALTER TABLE public.comparisons
  DROP CONSTRAINT IF EXISTS chk_comparisons_calculated_result,
  DROP CONSTRAINT IF EXISTS chk_comparisons_result_scores,
  DROP CONSTRAINT IF EXISTS chk_comparisons_score_range,
  DROP CONSTRAINT IF EXISTS chk_comparisons_profile_version;

UPDATE public.comparisons SET first_score = 0 WHERE first_score IS NULL;
UPDATE public.comparisons SET second_score = 0 WHERE second_score IS NULL;

ALTER TABLE public.comparisons
  ALTER COLUMN first_score SET DEFAULT 0,
  ALTER COLUMN first_score SET NOT NULL,
  ALTER COLUMN second_score SET DEFAULT 0,
  ALTER COLUMN second_score SET NOT NULL,
  DROP COLUMN IF EXISTS calculated_result,
  DROP COLUMN IF EXISTS scoring_profile_version;

NOTIFY pgrst, 'reload schema';
