import { badRequest } from '../utils/httpError.js'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export const ALLOWED_CONTENT_TYPES = Object.freeze(['movie', 'tv'])
export const ALLOWED_WATCHLIST_STATUSES = Object.freeze(['completed', 'plan_to_watch'])
export const ALLOWED_COMPARISON_TYPES = Object.freeze([
  'movie_vs_movie',
  'tv_vs_tv',
  'season_vs_season'
])
export const ALLOWED_USER_CHOICES = Object.freeze(['a', 'b', 'tie'])

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_REGEX.test(value.trim())
}

export function assertUuid(value, fieldName) {
  if (!isValidUuid(value)) {
    throw badRequest(`${fieldName} must be a valid UUID.`)
  }
  return value.trim()
}

export function assertPositiveInt(value, fieldName) {
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw badRequest(`${fieldName} must be a positive integer.`)
  }
  return parsed
}

export function assertNonNegativeInt(value, fieldName, fallback = 0) {
  if (value === undefined || value === null || value === '') return fallback
  const parsed = Number(value)
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw badRequest(`${fieldName} must be a non-negative integer.`)
  }
  return parsed
}

export function assertContentType(value, fieldName = 'content_type') {
  if (typeof value !== 'string' || !ALLOWED_CONTENT_TYPES.includes(value)) {
    throw badRequest(`${fieldName} must be either 'movie' or 'tv'.`)
  }
  return value
}

export function sanitizeOptionalString(value, maxLength = 2000) {
  if (value === undefined || value === null) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  return trimmed.slice(0, maxLength)
}

export function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}
