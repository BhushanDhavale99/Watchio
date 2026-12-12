import { apiRequest } from '@/lib/apiClient'

export const watchlistService = {
  statuses: async (items) =>
    (
      await apiRequest('/watchlist/statuses', {
        method: 'POST',
        body: JSON.stringify({
          items: items.map((i) => ({ content_type: i.content_type, tmdb_id: i.tmdb_id }))
        })
      })
    ).data,
  /** Full list of the caller's entries (content metadata + genres). Optional status filter. */
  list: async (status, signal) =>
    (await apiRequest(status ? `/watchlist?status=${status}` : '/watchlist', { signal })).data,
  /** Exact counts from the database: { completed, plan_to_watch, total }. */
  counts: async (signal) => (await apiRequest('/watchlist/counts', { signal })).data,
  upsert: (apiType, tmdbId, status) =>
    apiRequest('/watchlist/by-tmdb', {
      method: 'PUT',
      body: JSON.stringify({ content_type: apiType, tmdb_id: tmdbId, status })
    }),
  remove: (apiType, tmdbId) => apiRequest(`/watchlist/by-tmdb/${apiType}/${tmdbId}`, { method: 'DELETE' })
}
