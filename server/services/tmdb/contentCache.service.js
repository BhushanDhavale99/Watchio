import {
  getTmdbCacheTtlsMs,
  TMDB_CACHE_SCHEMA_VERSION,
  TMDB_DEFAULT_LANGUAGE,
  TMDB_DETAILS_APPEND
} from '../../config/tmdb.js'
import { notFoundError } from '../../utils/httpError.js'
import { validateContentSyncPayload } from '../../validators/content.validator.js'
import { parseMediaType, parseSeasonNumber, parseTmdbId } from '../../validators/tmdb.validator.js'
import { contentService } from '../content.service.js'
import { tmdbClient, TmdbError } from './apiClient.js'
import {
  normalizedToDto,
  normalizeDetailsToSyncPayload,
  rowToDto
} from './metadataNormalizer.js'

const TV_AIRING_STATUSES = new Set(['Returning Series', 'In Production'])

/**
 * Checks whether a cached content row has full metadata for the current schema version
 * and remains within its content-type TTL window.
 */
export function isFresh(row, ttlMs, schemaVersion = TMDB_CACHE_SCHEMA_VERSION, now = Date.now()) {
  const c = row?.metadata?.cache
  if (!c || c.detail_level !== 'full' || c.schema_version !== schemaVersion) return false
  const updated = Date.parse(row.metadata_updated_at)
  return Number.isFinite(updated) && now - updated < ttlMs
}

function getRowTtlMs(row, ttls) {
  if (row?.content_type === 'tv') {
    const inProd = row?.metadata?.in_production === true
    const status = typeof row?.metadata?.status === 'string' ? row.metadata.status : ''
    return inProd || TV_AIRING_STATUSES.has(status) ? ttls.tvAiringMs : ttls.tvEndedMs
  }
  return ttls.movieMs
}

const defaultStore = {
  findByTmdbId: (type, id) => contentService.findByTmdbId(type, id),
  sync: (payload) => contentService.syncSharedContentMetadata(payload)
}

/**
 * Cache-first details service backed by Supabase `content` and TMDB API.
 * Uses dependency injection (`tmdb`, `store`, `now`) for deterministic testing.
 */
export function createContentCache(options = {}) {
  const {
    tmdb = tmdbClient,
    store = defaultStore,
    now = () => Date.now(),
    ttls = getTmdbCacheTtlsMs(),
    schemaVersion = TMDB_CACHE_SCHEMA_VERSION
  } = options

  const inflight = new Map()

  async function fetchAndSyncDetails(contentType, tmdbId) {
    let cachedRow = null
    try {
      cachedRow = await store.findByTmdbId(contentType, tmdbId)
    } catch (err) {
      console.warn('[Watchio Cache] Failed reading cached content:', err?.message || 'unknown error')
      cachedRow = null
    }

    if (cachedRow && isFresh(cachedRow, getRowTtlMs(cachedRow, ttls), schemaVersion, now())) {
      return {
        data: rowToDto(cachedRow),
        meta: {
          source: 'cache',
          cached: true,
          stale: false
        }
      }
    }

    let raw
    try {
      const endpoint = contentType === 'tv' ? `/tv/${tmdbId}` : `/movie/${tmdbId}`
      raw = await tmdb.get(endpoint, {
        language: TMDB_DEFAULT_LANGUAGE,
        append_to_response: TMDB_DETAILS_APPEND
      })
    } catch (err) {
      if (cachedRow && err?.statusCode !== 404) {
        return {
          data: rowToDto(cachedRow),
          meta: {
            source: 'stale-cache',
            cached: true,
            stale: true
          }
        }
      }
      if (err instanceof TmdbError) throw err
      throw new TmdbError(502, 'The metadata provider could not be reached.', 'TmdbUnavailable')
    }

    const normalized = normalizeDetailsToSyncPayload(raw, contentType, {
      fetchedAt: new Date(now())
    })
    const validated = validateContentSyncPayload(normalized)

    try {
      const syncedRow = await store.sync(validated)
      return {
        data: rowToDto(syncedRow),
        meta: {
          source: 'tmdb',
          cached: false,
          stale: false
        }
      }
    } catch (err) {
      console.warn('[Watchio Cache] Failed syncing content row:', err?.message || 'unknown error')
      return {
        data: normalizedToDto(validated),
        meta: {
          source: 'tmdb',
          cached: false,
          stale: false
        }
      }
    }
  }

  async function getDetails(type, rawTmdbId) {
    const contentType = parseMediaType(type, 'content_type')
    const tmdbId = parseTmdbId(rawTmdbId, 'tmdbId')
    const key = `${contentType}:${tmdbId}`

    if (inflight.has(key)) {
      return inflight.get(key)
    }

    const pending = fetchAndSyncDetails(contentType, tmdbId).finally(() => {
      inflight.delete(key)
    })

    inflight.set(key, pending)
    return pending
  }

  async function getSeasonDetails(rawTmdbId, rawSeasonNumber) {
    const tmdbId = parseTmdbId(rawTmdbId, 'tmdbId')
    const seasonNumber = parseSeasonNumber(rawSeasonNumber, 'seasonNumber')

    const seriesResult = await getDetails('tv', tmdbId)
    const season = (seriesResult.data?.seasons || []).find(
      (s) => Number(s.season_number) === seasonNumber
    )

    if (!season) {
      throw notFoundError(`Season ${seasonNumber} was not found for TV series ${tmdbId}.`)
    }

    return {
      data: {
        ...season,
        content_id: seriesResult.data.id,
        tmdb_id: seriesResult.data.tmdb_id,
        series_title: seriesResult.data.title
      },
      meta: seriesResult.meta
    }
  }

  return {
    getDetails,
    getSeasonDetails
  }
}

export const contentCacheService = createContentCache()
