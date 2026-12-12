import { isTmdbConfigured } from '../config/env.js'
import { createTmdbClient } from '../services/tmdb/apiClient.js'

async function main() {
  if (!isTmdbConfigured()) {
    console.log('[tmdb-smoke] SKIPPED: TMDB_API_READ_ACCESS_TOKEN is not configured in .env')
    return
  }

  const client = createTmdbClient({
    timeoutMs: 5000,
    maxRetries: 0
  })

  try {
    const [movie, tv, search] = await Promise.all([
      client.get('/movie/603', { language: 'en-US' }),
      client.get('/tv/1399', { language: 'en-US' }),
      client.get('/search/multi', { query: 'matrix', page: 1, include_adult: false })
    ])

    console.log('[tmdb-smoke] PASS:', {
      movieTitle: movie?.title,
      tvName: tv?.name,
      searchResults: Array.isArray(search?.results) ? search.results.length : 0
    })
  } catch (err) {
    console.warn(
      `[tmdb-smoke] NOT REACHABLE / FAILED (${err?.code || err?.name || 'Error'}): ${err?.message}`
    )
  }
}

main()
