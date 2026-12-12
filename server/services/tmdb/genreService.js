import { TMDB_DEFAULT_LANGUAGE, TMDB_GENRE_CACHE_TTL_MS } from '../../config/tmdb.js'
import { tmdbClient } from './apiClient.js'
import { buildUnifiedGenreIndex, listUnifiedGenres } from './genreUnify.js'

/**
 * Creates a 24h in-memory cached TMDB genre service with in-flight deduplication
 * so repeated list/discovery normalizations never spam /genre/* endpoints.
 */
export function createGenreService(options = {}) {
  const {
    client = tmdbClient,
    now = () => Date.now(),
    ttlMs = TMDB_GENRE_CACHE_TTL_MS
  } = options

  const cache = new Map()
  const inflight = new Map()
  let unified = null

  async function getGenres(contentType) {
    const existing = cache.get(contentType)
    if (existing && now() - existing.fetchedAt < ttlMs) {
      return existing.genres
    }

    if (inflight.has(contentType)) {
      return inflight.get(contentType)
    }

    const endpoint = contentType === 'tv' ? '/genre/tv/list' : '/genre/movie/list'
    const pending = (async () => {
      const data = await client.get(endpoint, { language: TMDB_DEFAULT_LANGUAGE })
      const rawGenres = Array.isArray(data?.genres) ? data.genres : []
      const genres = rawGenres
        .filter((g) => Number.isInteger(Number(g?.id)) && typeof g?.name === 'string' && g.name.trim())
        .map((g) => ({
          tmdb_genre_id: Number(g.id),
          name: g.name.trim()
        }))

      cache.set(contentType, { genres, fetchedAt: now() })
      return genres
    })().finally(() => {
      inflight.delete(contentType)
    })

    inflight.set(contentType, pending)
    return pending
  }

  async function getGenreMap(contentType) {
    try {
      const genres = await getGenres(contentType)
      return new Map(genres.map((g) => [g.tmdb_genre_id, g.name]))
    } catch {
      return new Map()
    }
  }

  async function getUnifiedIndex() {
    const t = now()
    if (unified && t - unified.at < ttlMs) return unified.index
    const [movieGenres, tvGenres] = await Promise.all([getGenres('movie'), getGenres('tv')])
    unified = { index: buildUnifiedGenreIndex(movieGenres, tvGenres), at: t }
    return unified.index
  }

  async function getUnifiedGenres() {
    return listUnifiedGenres(await getUnifiedIndex())
  }

  function clearCache() {
    cache.clear()
    inflight.clear()
    unified = null
  }

  return {
    getGenres,
    getGenreMap,
    getUnifiedIndex,
    getUnifiedGenres,
    clearCache
  }
}

export const genreService = createGenreService()
