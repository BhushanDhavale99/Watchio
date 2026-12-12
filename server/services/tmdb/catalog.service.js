import { TMDB_DEFAULT_LANGUAGE, TMDB_RECENT_WINDOW_DAYS } from '../../config/tmdb.js'
import { badRequest } from '../../utils/httpError.js'
import { contentService } from '../content.service.js'
import { tmdbClient } from './apiClient.js'
import { ANIME_KEYWORD_IDS } from './animeFilter.js'
import { buildTmdbDiscoverQuery, mergeDiscoverPages, toSortKey } from './discoverQuery.js'
import { genreService } from './genreService.js'
import { resolveGenreIds } from './genreUnify.js'
import { normalizePagedListResponse } from './metadataNormalizer.js'
import { createResponseCache } from './responseCache.js'

const DAY_MS = 24 * 60 * 60 * 1000
const EMPTY_PAGE = (page) => ({ data: [], pagination: { page, totalPages: 0, totalResults: 0 } })
const CACHE_TTLS_MS = Object.freeze({
  popular: 60_000, // 60 s for trending & popular lists
  rating: 180_000, // 3 min for highest-rated lists
  recent: 600_000 // 10 min for recently released lists
})

function assertRawCatalogPage(rawPage) {
  if (!rawPage || typeof rawPage !== 'object' || !Array.isArray(rawPage.results)) {
    throw new Error('Malformed catalog payload received from upstream.')
  }
  return rawPage
}

function assertCatalogResult(result) {
  if (!result || !Array.isArray(result.data) || !result.pagination || typeof result.pagination !== 'object') {
    throw new Error('Malformed catalog response received from upstream.')
  }
  return result
}

function getRecentUtcDateRange(nowMs) {
  const end = new Date(nowMs)
  const start = new Date(nowMs - TMDB_RECENT_WINDOW_DAYS * DAY_MS)
  return {
    gte: start.toISOString().slice(0, 10),
    lte: end.toISOString().slice(0, 10)
  }
}

/**
 * TMDB list, trending, search, and discover service.
 * List results are intentionally NOT persisted into `content` so partial payloads
 * never mark incomplete rows fresh; optional existing `content_id` UUIDs are
 * batch-hydrated in one soft-fail query per content type.
 */
export function createCatalogService(options = {}) {
  const {
    tmdb = tmdbClient,
    genres = genreService,
    hydrateIds = (contentType, ids) => contentService.findIdsByTmdbIds(contentType, ids),
    now = () => Date.now(),
    cacheTtls = CACHE_TTLS_MS,
    maxCacheEntries = 250
  } = options

  const popularCache = createResponseCache({ ttlMs: cacheTtls.popular ?? CACHE_TTLS_MS.popular, maxEntries: maxCacheEntries, now })
  const ratingCache = createResponseCache({ ttlMs: cacheTtls.rating ?? CACHE_TTLS_MS.rating, maxEntries: maxCacheEntries, now })
  const recentCache = createResponseCache({ ttlMs: cacheTtls.recent ?? CACHE_TTLS_MS.recent, maxEntries: maxCacheEntries, now })

  function cacheForCollection(list) {
    if (list === 'top_rated') return ratingCache
    if (list === 'recent') return recentCache
    return popularCache
  }

  function cacheForSortKey(sortKey) {
    if (sortKey === 'rating') return ratingCache
    if (sortKey === 'newest') return recentCache
    return popularCache
  }

  async function hydrateContentIds(items) {
    const movieIds = items.filter((i) => i.content_type === 'movie').map((i) => i.tmdb_id)
    const tvIds = items.filter((i) => i.content_type === 'tv').map((i) => i.tmdb_id)

    const [movieMap, tvMap] = await Promise.all([
      movieIds.length > 0 ? hydrateIds('movie', movieIds).catch(() => new Map()) : Promise.resolve(new Map()),
      tvIds.length > 0 ? hydrateIds('tv', tvIds).catch(() => new Map()) : Promise.resolve(new Map())
    ])

    return items.map((item) => {
      const lookup = item.content_type === 'tv' ? tvMap : movieMap
      return {
        ...item,
        content_id: lookup.get(item.tmdb_id) ?? null
      }
    })
  }

  async function listCollection(contentType, { list, page, window = 'day' }) {
    const cache = cacheForCollection(list)
    const today = list === 'recent' ? new Date(now()).toISOString().slice(0, 10) : undefined
    const key = cache.makeKey('collection', {
      contentType,
      list,
      page,
      window: list === 'trending' ? window : undefined,
      date: today
    })

    return cache.getOrLoad(key, async () => {
      let rawPage

      if (list === 'trending') {
        rawPage = await tmdb.get(`/trending/${contentType}/${window}`, {
          language: TMDB_DEFAULT_LANGUAGE,
          page
        })
      } else if (list === 'popular') {
        rawPage = await tmdb.get(`/${contentType}/popular`, {
          language: TMDB_DEFAULT_LANGUAGE,
          page
        })
      } else if (list === 'top_rated') {
        rawPage = await tmdb.get(`/${contentType}/top_rated`, {
          language: TMDB_DEFAULT_LANGUAGE,
          page
        })
      } else {
        const { gte, lte } = getRecentUtcDateRange(now())
        const commonRecentQuery = {
          sort_by: 'popularity.desc',
          without_keywords: ANIME_KEYWORD_IDS.join(','),
          include_adult: false,
          language: TMDB_DEFAULT_LANGUAGE,
          page
        }

        if (contentType === 'movie') {
          rawPage = await tmdb.get('/discover/movie', {
            ...commonRecentQuery,
            'primary_release_date.gte': gte,
            'primary_release_date.lte': lte,
            with_release_type: '2|3'
          })
        } else {
          rawPage = await tmdb.get('/discover/tv', {
            ...commonRecentQuery,
            'first_air_date.gte': gte,
            'first_air_date.lte': lte
          })
        }
      }

      const genreMap = await genres.getGenreMap(contentType)
      const normalized = normalizePagedListResponse(assertRawCatalogPage(rawPage), contentType, {
        [contentType]: genreMap
      })

      return assertCatalogResult({
        data: await hydrateContentIds(normalized.items),
        pagination: normalized.pagination
      })
    })
  }

  async function listCombinedTrending({ window = 'day', page = 1 }) {
    const key = popularCache.makeKey('trending:all', { window, page })
    return popularCache.getOrLoad(key, async () => {
      const [rawPage, movieGenres, tvGenres] = await Promise.all([
        tmdb.get(`/trending/all/${window}`, {
          language: TMDB_DEFAULT_LANGUAGE,
          page
        }),
        genres.getGenreMap('movie'),
        genres.getGenreMap('tv')
      ])

      const normalized = normalizePagedListResponse(assertRawCatalogPage(rawPage), 'multi', {
        movie: movieGenres,
        tv: tvGenres
      })

      return assertCatalogResult({
        data: await hydrateContentIds(normalized.items),
        pagination: normalized.pagination
      })
    })
  }

  async function searchContent({ q, type = 'all', page = 1 }) {
    const endpoint =
      type === 'movie' ? '/search/movie' : type === 'tv' ? '/search/tv' : '/search/multi'
    const mode = type === 'all' ? 'multi' : type

    const [rawPage, movieGenres, tvGenres] = await Promise.all([
      tmdb.get(endpoint, {
        query: q,
        page,
        include_adult: false,
        language: TMDB_DEFAULT_LANGUAGE
      }),
      type === 'tv' ? Promise.resolve(new Map()) : genres.getGenreMap('movie'),
      type === 'movie' ? Promise.resolve(new Map()) : genres.getGenreMap('tv')
    ])

    const normalized = normalizePagedListResponse(rawPage, mode, {
      movie: movieGenres,
      tv: tvGenres
    })

    return {
      data: await hydrateContentIds(normalized.items),
      pagination: normalized.pagination
    }
  }

  async function discoverSingle(type, params, sortKey, genreIds) {
    const cache = cacheForSortKey(sortKey)
    const today = sortKey === 'newest' ? new Date(now()).toISOString().slice(0, 10) : undefined
    const key = cache.makeKey(`discover:${type}`, {
      page: params.page,
      sortKey,
      year: params.year,
      voteAverageGte: params.vote_average_gte,
      voteCountGte: params.vote_count_gte,
      language: params.with_original_language,
      genreIds: genreIds && genreIds.length > 0 ? genreIds.join('|') : undefined,
      date: today
    })

    return cache.getOrLoad(key, async () => {
      const query = buildTmdbDiscoverQuery({
        type,
        page: params.page,
        sortKey,
        year: params.year,
        voteAverageGte: params.vote_average_gte,
        voteCountGte: params.vote_count_gte,
        language: params.with_original_language,
        genreIds,
        today: today ?? new Date(now()).toISOString().slice(0, 10),
        base: {
          include_adult: false,
          language: TMDB_DEFAULT_LANGUAGE,
          without_keywords: ANIME_KEYWORD_IDS.join(',')
        }
      })
      const [rawPage, genreMap] = await Promise.all([
        tmdb.get(`/discover/${type}`, query),
        genres.getGenreMap(type)
      ])
      const normalized = normalizePagedListResponse(assertRawCatalogPage(rawPage), type, {
        [type]: genreMap
      })
      return assertCatalogResult({
        data: await hydrateContentIds(normalized.items),
        pagination: normalized.pagination
      })
    })
  }

  async function discoverContent(params) {
    const types = params.type === 'all' ? ['movie', 'tv'] : [params.type]
    const sortKey = toSortKey(params.sort, params.sort_by, types[0])

    let index = null
    if (params.genres) {
      index = await genres.getUnifiedIndex()
    }

    const jobs = types.map((type) => {
      let genreIds
      if (params.genres) {
        genreIds = resolveGenreIds(index, params.genres, type)
        if (genreIds === null) {
          throw badRequest('Unknown genre key.')
        }
        if (genreIds.length === 0) {
          return Promise.resolve(EMPTY_PAGE(params.page))
        }
      } else if (params.with_genres) {
        genreIds = params.with_genres.split(',').map(Number)
      }
      return discoverSingle(type, params, sortKey, genreIds)
    })

    if (types.length === 1) return jobs[0]

    const settled = await Promise.allSettled(jobs)
    const failed = settled.find((s) => s.status === 'rejected')
    if (failed && (params.page === 1 || settled.every((s) => s.status === 'rejected'))) {
      throw failed.reason
    }
    const [m, t] = settled.map((s) =>
      s.status === 'fulfilled' ? s.value : EMPTY_PAGE(params.page)
    )
    return mergeDiscoverPages(m, t, sortKey)
  }

  function clearCache() {
    popularCache.clear()
    ratingCache.clear()
    recentCache.clear()
  }

  function getCacheStats() {
    return {
      popular: popularCache.stats(),
      rating: ratingCache.stats(),
      recent: recentCache.stats()
    }
  }

  return {
    listCollection,
    listCombinedTrending,
    searchContent,
    discoverContent,
    clearCache,
    getCacheStats
  }
}

export const catalogService = createCatalogService()
