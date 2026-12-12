import { apiRequest } from '@/lib/apiClient'

export const topPicksService = {
  list: async (signal) => (await apiRequest('/top-picks', { signal })).data,

  add: async ({ apiType, tmdbId }) =>
    (
      await apiRequest('/top-picks', {
        method: 'POST',
        body: JSON.stringify({ content_type: apiType, tmdb_id: Number(tmdbId) })
      })
    ).data,

  replace: async (rank, { apiType, tmdbId }) =>
    (
      await apiRequest(`/top-picks/${encodeURIComponent(rank)}`, {
        method: 'PATCH',
        body: JSON.stringify({ content_type: apiType, tmdb_id: Number(tmdbId) })
      })
    ).data,

  remove: async (rank) =>
    (
      await apiRequest(`/top-picks/${encodeURIComponent(rank)}`, {
        method: 'DELETE'
      })
    ).data,

  reorder: async (contentIds) =>
    (
      await apiRequest('/top-picks/reorder', {
        method: 'PUT',
        body: JSON.stringify({ content_ids: contentIds })
      })
    ).data
}
