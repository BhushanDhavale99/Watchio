import { apiRequest } from '@/lib/apiClient'

export const recommendationsService = {
  /** Returns { data, meta }. `round` (0-based) selects which trio of the server-cached deck to show. */
  get: async (round = 0, signal) => {
    const payload = await apiRequest(`/recommendations?round=${encodeURIComponent(round)}`, { signal })
    return { data: payload.data, meta: payload.meta || {} }
  }
}
