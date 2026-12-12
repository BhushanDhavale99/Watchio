import { badRequest } from '../utils/httpError.js'
import { assertUuid, isPlainObject } from './common.validator.js'
import { ALLOWED_MEDIA_TYPES, parseMediaType, parseTmdbId } from './tmdb.validator.js'

const TOP_PICK_TARGET_KEYS = new Set(['content_type', 'tmdb_id'])
const TOP_PICK_ORDER_KEYS = new Set(['content_ids'])

export function validateTopPickRank(value, fieldName = 'rank') {
  const rank = Number(value)
  if (!Number.isInteger(rank) || rank < 1 || rank > 3) {
    throw badRequest(`${fieldName} must be an integer between 1 and 3.`)
  }
  return rank
}

/**
 * Validates Top 3 Picks target payloads sent by the client ({ content_type, tmdb_id }).
 */
export function validateTopPickTarget(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  if (Object.keys(body).some((key) => !TOP_PICK_TARGET_KEYS.has(key))) {
    throw badRequest('Only content_type and tmdb_id are permitted.')
  }

  const contentType = parseMediaType(body.content_type, 'content_type')
  if (!ALLOWED_MEDIA_TYPES.includes(contentType)) {
    throw badRequest("content_type must be 'movie' or 'tv'.")
  }

  const tmdbId = parseTmdbId(body.tmdb_id, 'tmdb_id')
  return { content_type: contentType, tmdb_id: tmdbId }
}

/**
 * Validates pure reorder payloads ({ content_ids: [uuid, ...] }) for 2 or 3 picks.
 */
export function validateTopPickOrder(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  if (Object.keys(body).some((key) => !TOP_PICK_ORDER_KEYS.has(key))) {
    throw badRequest('Only content_ids is permitted.')
  }

  if (!Array.isArray(body.content_ids)) {
    throw badRequest('content_ids must be an array of content UUIDs.')
  }

  if (body.content_ids.length < 2 || body.content_ids.length > 3) {
    throw badRequest('content_ids must contain 2 or 3 unique items.')
  }

  const seen = new Set()
  const contentIds = body.content_ids.map((id, idx) => {
    const clean = assertUuid(id, `content_ids[${idx}]`)
    if (seen.has(clean)) {
      throw badRequest(`Duplicate content_id ${clean} is not permitted in content_ids.`)
    }
    seen.add(clean)
    return clean
  })

  return { content_ids: contentIds }
}

/**
 * Validates Top 3 Picks assignment payloads.
 */
export function validateTopPickPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  return {
    content_id: assertUuid(body.content_id, 'content_id'),
    rank: validateTopPickRank(body.rank, 'rank')
  }
}

/**
 * Validates an atomic Top 3 Picks list replacement / rank-swap payload ({ picks: [...] }).
 */
export function validateTopPickReorderPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  if (!Array.isArray(body.picks)) {
    throw badRequest('picks must be an array of Top Pick assignments.')
  }

  if (body.picks.length > 3) {
    throw badRequest('Users cannot assign more than 3 Top Picks.')
  }

  const seenRanks = new Set()
  const seenContentIds = new Set()

  const picks = body.picks.map((item, idx) => {
    if (!isPlainObject(item)) {
      throw badRequest(`picks[${idx}] must be a JSON object.`)
    }

    const contentId = assertUuid(item.content_id, `picks[${idx}].content_id`)
    const rank = validateTopPickRank(item.rank, `picks[${idx}].rank`)

    if (seenRanks.has(rank)) {
      throw badRequest(`Duplicate rank ${rank} is not permitted in picks.`)
    }
    if (seenContentIds.has(contentId)) {
      throw badRequest(`Duplicate content_id ${contentId} is not permitted in picks.`)
    }

    seenRanks.add(rank)
    seenContentIds.add(contentId)

    return { content_id: contentId, rank }
  })

  return { picks }
}

/**
 * Accepts either single-rank assignment ({ content_id, rank })
 * or atomic multi-pick reorder/swap ({ picks: [...] }).
 */
export function validateTopPickPutPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  if (body.picks !== undefined) {
    const { picks } = validateTopPickReorderPayload(body)
    return { mode: 'reorder', picks }
  }

  return { mode: 'single', pick: validateTopPickPayload(body) }
}
