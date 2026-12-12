import { badRequest } from '../utils/httpError.js'
import {
  ALLOWED_WATCHLIST_STATUSES,
  assertUuid,
  isPlainObject
} from './common.validator.js'
import { parseMediaType, parseTmdbId } from './tmdb.validator.js'

const DISALLOWED_WATCHLIST_FIELDS = [
  'personal_rating',
  'rating',
  'notes',
  'episode_progress',
  'episodes_watched',
  'current_episode'
]

/**
 * Validates Watchlist upsert payloads enforcing only `completed` and `plan_to_watch`
 * and rejecting episode tracking, personal ratings, or notes.
 */
export function validateWatchlistPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  for (const field of DISALLOWED_WATCHLIST_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined) {
      throw badRequest(`Field '${field}' is not permitted in Watchio watchlists.`)
    }
  }

  const contentId = assertUuid(body.content_id, 'content_id')

  if (typeof body.status !== 'string' || !ALLOWED_WATCHLIST_STATUSES.includes(body.status)) {
    throw badRequest("status must be strictly 'completed' or 'plan_to_watch'.")
  }

  return {
    content_id: contentId,
    status: body.status
  }
}

export function validateTmdbWatchlistPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }
  for (const field of DISALLOWED_WATCHLIST_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined) {
      throw badRequest(`Field '${field}' is not permitted in Watchio watchlists.`)
    }
  }
  if (typeof body.status !== 'string' || !ALLOWED_WATCHLIST_STATUSES.includes(body.status)) {
    throw badRequest("status must be strictly 'completed' or 'plan_to_watch'.")
  }
  return {
    content_type: parseMediaType(body.content_type, 'content_type'),
    tmdb_id: parseTmdbId(body.tmdb_id, 'tmdb_id'),
    status: body.status
  }
}

export function validateStatusLookupPayload(body) {
  if (!isPlainObject(body) || !Array.isArray(body.items)) {
    throw badRequest('items must be an array.')
  }
  if (body.items.length < 1 || body.items.length > 100) {
    throw badRequest('items must contain 1 to 100 entries.')
  }
  const seen = new Set()
  const items = []
  for (const raw of body.items) {
    if (!isPlainObject(raw)) {
      throw badRequest('Each item must be an object.')
    }
    const content_type = parseMediaType(raw.content_type, 'content_type')
    const tmdb_id = parseTmdbId(raw.tmdb_id, 'tmdb_id')
    const uid = `${content_type}:${tmdb_id}`
    if (!seen.has(uid)) {
      seen.add(uid)
      items.push({ content_type, tmdb_id })
    }
  }
  return items
}
