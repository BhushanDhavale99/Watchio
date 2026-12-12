import { env } from './env.js'

export const TMDB_CACHE_SCHEMA_VERSION = 2
export const TMDB_DEFAULT_LANGUAGE = 'en-US'
export const TMDB_DETAILS_APPEND = 'credits,keywords,external_ids'
export const TMDB_MAX_PAGE = 500
export const TMDB_GENRE_CACHE_TTL_MS = 24 * 60 * 60 * 1000
export const TMDB_RECENT_WINDOW_DAYS = 90

const HOUR_MS = 60 * 60 * 1000

/**
 * Resolves cache TTL durations in milliseconds from server environment configuration.
 *
 * @param {object} [config]
 */
export function getTmdbCacheTtlsMs(config = env) {
  return {
    movieMs: (config.TMDB_CACHE_TTL_MOVIE_HOURS || 168) * HOUR_MS,
    tvAiringMs: (config.TMDB_CACHE_TTL_TV_AIRING_HOURS || 24) * HOUR_MS,
    tvEndedMs: (config.TMDB_CACHE_TTL_TV_ENDED_HOURS || 336) * HOUR_MS
  }
}
