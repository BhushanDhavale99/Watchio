import { badRequest } from '../utils/httpError.js'
import {
  assertContentType,
  assertNonNegativeInt,
  assertPositiveInt,
  isPlainObject,
  sanitizeOptionalString
} from './common.validator.js'

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/
const MAX_GENRES = 20
const MAX_KEYWORDS = 50
const MAX_SEASONS = 100
const MAX_METADATA_BYTES = 32768

function parseOptionalDate(value, fieldName) {
  if (value === undefined || value === null || value === '') return null
  const str = String(value).trim()
  if (!ISO_DATE_REGEX.test(str)) {
    throw badRequest(`${fieldName} must use YYYY-MM-DD format.`)
  }
  return str
}

function parseOptionalRating(value, fieldName) {
  if (value === undefined || value === null || value === '') return null
  const num = Number(value)
  if (!Number.isFinite(num) || num < 0 || num > 10) {
    throw badRequest(`${fieldName} must be between 0 and 10.`)
  }
  return Number(num.toFixed(2))
}

/**
 * Validates and normalizes trusted TMDB shared metadata synchronization payload.
 *
 * Partial-sync semantics (backed by migrations 202612030006 & 202612030007 sync_content_metadata):
 * - Optional scalar fields (overview, release_date, poster_path, backdrop_path,
 *   original_language, tmdb_rating, vote_count, popularity), optional season fields
 *   (name, overview, poster_path, air_date, episode_count, tmdb_rating), AND optional
 *   collections/objects (metadata, genres, keywords, seasons) are OMITTED from the
 *   normalized payload when undefined in the request body, preserving existing DB values
 *   on conflict while applying schema defaults on new inserts.
 * - Blank/null season names (undefined, null, '', or whitespace-only) and null/empty
 *   season episode_count (undefined, null, or '') are also treated as omitted so partial
 *   season updates never overwrite existing stored titles or episode counts.
 * - Explicitly supplied non-empty keys (including episode_count = 0 or nullable fields set
 *   to null) are validated and updated, while object metadata merges via
 *   `content.metadata || EXCLUDED.metadata`.
 */
export function validateContentSyncPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  const contentType = assertContentType(body.content_type)
  const tmdbId = assertPositiveInt(body.tmdb_id, 'tmdb_id')

  const title = sanitizeOptionalString(body.title, 300)
  if (!title) {
    throw badRequest('title is required and cannot be empty.')
  }

  let popularity
  if (body.popularity !== undefined) {
    const numPopularity = body.popularity === null ? 0 : Number(body.popularity)
    if (!Number.isFinite(numPopularity) || numPopularity < 0) {
      throw badRequest('popularity must be a non-negative number.')
    }
    popularity = Number(numPopularity.toFixed(3))
  }

  let hasMetadata = false
  let metadata
  if (body.metadata !== undefined) {
    if (!isPlainObject(body.metadata)) {
      throw badRequest('metadata must be a JSON object.')
    }
    if (Buffer.byteLength(JSON.stringify(body.metadata), 'utf8') > MAX_METADATA_BYTES) {
      throw badRequest(`metadata payload cannot exceed ${MAX_METADATA_BYTES} bytes.`)
    }
    hasMetadata = true
    metadata = body.metadata
  }

  let genres
  if (body.genres !== undefined) {
    if (!Array.isArray(body.genres)) {
      throw badRequest('genres must be an array.')
    }
    if (body.genres.length > MAX_GENRES) {
      throw badRequest(`genres cannot exceed ${MAX_GENRES} items.`)
    }
    genres = body.genres.map((g, idx) => {
      if (!isPlainObject(g)) {
        throw badRequest(`genres[${idx}] must be an object.`)
      }
      const tmdbGenreId = assertPositiveInt(g.tmdb_genre_id, `genres[${idx}].tmdb_genre_id`)
      const name = sanitizeOptionalString(g.name, 100)
      if (!name) {
        throw badRequest(`genres[${idx}].name is required.`)
      }
      return { tmdb_genre_id: tmdbGenreId, name }
    })
  }

  let keywords
  if (body.keywords !== undefined) {
    if (!Array.isArray(body.keywords)) {
      throw badRequest('keywords must be an array.')
    }
    if (body.keywords.length > MAX_KEYWORDS) {
      throw badRequest(`keywords cannot exceed ${MAX_KEYWORDS} items.`)
    }
    keywords = body.keywords.map((kw, idx) => {
      if (!isPlainObject(kw)) {
        throw badRequest(`keywords[${idx}] must be an object.`)
      }
      const tmdbKeywordId = assertPositiveInt(kw.tmdb_keyword_id, `keywords[${idx}].tmdb_keyword_id`)
      const name = sanitizeOptionalString(kw.name, 120)
      if (!name) {
        throw badRequest(`keywords[${idx}].name is required.`)
      }
      const source = sanitizeOptionalString(kw.source, 40) || 'tmdb'
      return { tmdb_keyword_id: tmdbKeywordId, name, source }
    })
  }

  let seasons
  if (body.seasons !== undefined) {
    if (!Array.isArray(body.seasons)) {
      throw badRequest('seasons must be an array.')
    }
    if (body.seasons.length > MAX_SEASONS) {
      throw badRequest(`seasons cannot exceed ${MAX_SEASONS} items.`)
    }
    if (contentType !== 'tv' && body.seasons.length > 0) {
      throw badRequest('Only TV series content may include seasons.')
    }

    seasons = body.seasons.map((season, idx) => {
      if (!isPlainObject(season)) {
        throw badRequest(`seasons[${idx}] must be an object.`)
      }
      const seasonNumber = assertNonNegativeInt(
        season.season_number,
        `seasons[${idx}].season_number`
      )

      const normalizedSeason = {
        season_number: seasonNumber
      }

      const seasonName = sanitizeOptionalString(season.name, 200)
      if (seasonName) {
        normalizedSeason.name = seasonName
      }
      if (season.overview !== undefined) {
        normalizedSeason.overview = sanitizeOptionalString(season.overview, 3000) || ''
      }
      if (season.poster_path !== undefined) {
        normalizedSeason.poster_path = sanitizeOptionalString(season.poster_path, 500)
      }
      if (season.air_date !== undefined) {
        normalizedSeason.air_date = parseOptionalDate(season.air_date, `seasons[${idx}].air_date`)
      }
      if (
        season.episode_count !== undefined &&
        season.episode_count !== null &&
        !(typeof season.episode_count === 'string' && season.episode_count.trim() === '')
      ) {
        normalizedSeason.episode_count = assertNonNegativeInt(
          season.episode_count,
          `seasons[${idx}].episode_count`
        )
      }
      if (season.tmdb_rating !== undefined) {
        normalizedSeason.tmdb_rating = parseOptionalRating(
          season.tmdb_rating,
          `seasons[${idx}].tmdb_rating`
        )
      }

      return normalizedSeason
    })
  }

  return {
    tmdb_id: tmdbId,
    content_type: contentType,
    title,
    ...(body.overview !== undefined
      ? { overview: sanitizeOptionalString(body.overview, 5000) || '' }
      : {}),
    ...(body.release_date !== undefined
      ? { release_date: parseOptionalDate(body.release_date, 'release_date') }
      : {}),
    ...(body.poster_path !== undefined
      ? { poster_path: sanitizeOptionalString(body.poster_path, 500) }
      : {}),
    ...(body.backdrop_path !== undefined
      ? { backdrop_path: sanitizeOptionalString(body.backdrop_path, 500) }
      : {}),
    ...(body.original_language !== undefined
      ? { original_language: sanitizeOptionalString(body.original_language, 16) }
      : {}),
    ...(body.tmdb_rating !== undefined
      ? { tmdb_rating: parseOptionalRating(body.tmdb_rating, 'tmdb_rating') }
      : {}),
    ...(body.vote_count !== undefined
      ? { vote_count: assertNonNegativeInt(body.vote_count, 'vote_count', 0) }
      : {}),
    ...(popularity !== undefined ? { popularity } : {}),
    ...(hasMetadata ? { metadata } : {}),
    ...(genres !== undefined ? { genres } : {}),
    ...(keywords !== undefined ? { keywords } : {}),
    ...(seasons !== undefined ? { seasons } : {})
  }
}
