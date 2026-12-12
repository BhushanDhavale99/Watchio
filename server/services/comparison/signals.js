/**
 * Recommendation-engine compatibility for comparisons (Phase 8 consumes this; not wired in Phase 7).
 *  - interest:   every title that appeared in ANY comparison (both sides), de-duplicated
 *  - preference: only the title the user EXPLICITLY chose (user_choice a|b); tie / null = none
 * The calculated Watchio winner is intentionally ignored.
 */
export function buildComparisonSignals(rows) {
  const interest = new Set()
  const preferred = new Set()
  for (const row of rows || []) {
    if (!row) continue
    if (row.first_content_id) interest.add(row.first_content_id)
    if (row.second_content_id) interest.add(row.second_content_id)
    if (row.user_choice === 'a' && row.first_content_id) preferred.add(row.first_content_id)
    if (row.user_choice === 'b' && row.second_content_id) preferred.add(row.second_content_id)
  }
  return { interestContentIds: [...interest], preferredContentIds: [...preferred] }
}
