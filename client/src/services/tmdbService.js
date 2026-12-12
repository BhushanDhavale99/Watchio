import { apiRequest } from '@/lib/apiClient'

function qs(params) {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? `?${s}` : ''
}

export const tmdbService = {
  trending: ({ window = 'day', page = 1 } = {}, signal) =>
    apiRequest(`/tmdb/trending${qs({ window, page })}`, { signal }),
  discover: (params, signal) => apiRequest(`/tmdb/discover${qs(params)}`, { signal }),
  search: ({ q, type = 'all', page = 1 }, signal) =>
    apiRequest(`/tmdb/search${qs({ q, type, page })}`, { signal }),
  genres: (signal) => apiRequest('/tmdb/genres?type=all', { signal }),
  movieDetails: (id, signal) => apiRequest(`/tmdb/movies/${encodeURIComponent(id)}`, { signal }),
  tvDetails: (id, signal) => apiRequest(`/tmdb/tv/${encodeURIComponent(id)}`, { signal })
}
