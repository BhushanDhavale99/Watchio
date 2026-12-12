-- Phase 7: server-side comparison scoring results.
-- * Scores become nullable ("insufficient_data" has NO score; storing 0 would be a lie).
-- * calculated_result + scoring_profile_version record how the row was scored.
-- * The existing user_choice column stays the user's explicit personal choice (a | b | tie | NULL).
-- Existing rows (placeholder 0 scores from earlier phases) keep calculated_result = NULL and remain valid.
-- No grant changes are needed: authenticated keeps table-level SELECT/DELETE and UPDATE(user_choice) only;
-- service_role keeps ALL (table-level grants cover new columns).

ALTER TABLE public.comparisons
  ALTER COLUMN first_score DROP NOT NULL,
  ALTER COLUMN first_score DROP DEFAULT,
  ALTER COLUMN second_score DROP NOT NULL,
  ALTER COLUMN second_score DROP DEFAULT,
  ADD COLUMN IF NOT EXISTS calculated_result text,
  ADD COLUMN IF NOT EXISTS scoring_profile_version text;

ALTER TABLE public.comparisons
  DROP CONSTRAINT IF EXISTS chk_comparisons_calculated_result,
  DROP CONSTRAINT IF EXISTS chk_comparisons_result_scores,
  DROP CONSTRAINT IF EXISTS chk_comparisons_score_range,
  DROP CONSTRAINT IF EXISTS chk_comparisons_profile_version;

ALTER TABLE public.comparisons
  ADD CONSTRAINT chk_comparisons_calculated_result CHECK (
    calculated_result IS NULL
    OR calculated_result IN ('a_wins', 'b_wins', 'tie', 'insufficient_data')
  ),
  ADD CONSTRAINT chk_comparisons_result_scores CHECK (
    calculated_result IS NULL
    OR (calculated_result = 'insufficient_data' AND first_score IS NULL AND second_score IS NULL)
    OR (calculated_result IN ('a_wins', 'b_wins', 'tie') AND first_score IS NOT NULL AND second_score IS NOT NULL)
  ),
  ADD CONSTRAINT chk_comparisons_score_range CHECK (
    (first_score IS NULL OR (first_score >= 0 AND first_score <= 100))
    AND (second_score IS NULL OR (second_score >= 0 AND second_score <= 100))
  ),
  ADD CONSTRAINT chk_comparisons_profile_version CHECK (
    (calculated_result IS NULL AND scoring_profile_version IS NULL)
    OR (calculated_result IS NOT NULL AND scoring_profile_version IS NOT NULL
        AND char_length(scoring_profile_version) BETWEEN 1 AND 40)
  );

NOTIFY pgrst, 'reload schema';
