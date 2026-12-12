import { apiRequest } from '@/lib/apiClient'

export const comparisonService = {
  /**
   * Executes a server-side comparison run by TMDB IDs (and season numbers for season mode).
   * Never sends client-computed scores or winners.
   */
  run: async (payload) =>
    (
      await apiRequest('/comparisons/run', {
        method: 'POST',
        body: JSON.stringify(payload)
      })
    ).data,

  /** Explicitly saves or clears the caller's personal preference ('a' | 'b' | 'tie' | null). */
  setPersonalChoice: async (id, choice) =>
    (
      await apiRequest(`/comparisons/${encodeURIComponent(id)}/personal-choice`, {
        method: 'PATCH',
        body: JSON.stringify({ choice })
      })
    ).data
}
