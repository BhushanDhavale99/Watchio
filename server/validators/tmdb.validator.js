import { badRequest } from '../utils/httpError.js'

export const ALLOWED_LIST_TYPES = Object.freeze(['trending', 'popular', 'top_rated', 'recent'])
export const ALLOWED_WINDOWS = Object.freeze(['day', 'week'])
export const ALLOWED_SEARCH_TYPES = Object.freeze(['movie', 'tv', 'all'])
export const ALLOWED_MEDIA_TYPES = Object.freeze(['movie', 'tv'])
export const ALLOWED_FRIENDLY_SORTS = Object.freeze(['popularity', 'rating', 'newest'])
export const ALLOWED_SORT_BY = Object.freeze({
  movie: Object.freeze(['popularity.desc', 'vote_average.desc', 'primary_release_date.desc']),
  tv: Object.freeze(['popularity.desc', 'vote_average.desc', 'first_air_date.desc']),
  all: Object.freeze(['popularity.desc', 'vote_average.desc'])
})

const MAX_INT32 = 2147483647
const ISO_LANG_REGEX = /^[a-z]{2}$/
const GENRE_SLUG_REGEX = /^[a-z0-9-]{2,30}$/

export function parseTmdbId(value, field = 'id') {
  const s = String(value ?? '')
  const n = Number(s)
  if (!/^\d+$/.test(s) || n < 1 || n > MAX_INT32) {
    throw badRequest(`${field} must be a positive integer.`)
  }
  return n
}

export function parsePage(value, fallback = 1) {
  if (value === undefined || value === '') return fallback
  const s = String(value)
  const n = Number(s)
  if (!/^\d+$/.test(s) || n < 1 || n > 500) {
    throw badRequest('page must be an integer between 1 and 500.')
  }
  return n
}

export function parseSearchQuery(value) {
  const q = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
  if (q.length < 1 || q.length > 100) {
    throw badRequest('q must be between 1 and 100 characters.')
  }
  return q
}

export function parseSeasonNumber(value, field = 'seasonNumber') {
  const s = String(value ?? '')
  const n = Number(s)
  if (!/^\d+$/.test(s) || n < 0 || n > 100) {
    throw badRequest(`${field} must be an integer between 0 and 100.`)
  }
  return n
}

export function parseMediaType(value, field = 'type') {
  if (typeof value !== 'string' || !ALLOWED_MEDIA_TYPES.includes(value)) {
    throw badRequest(`${field} must be 'movie' or 'tv'.`)
  }
  return value
}

export function parseDiscoverType(value, field = 'type') {
  if (typeof value !== 'string' || !ALLOWED_SEARCH_TYPES.includes(value)) {
    throw badRequest(`${field} must be 'movie', 'tv', or 'all'.`)
  }
  return value
}

export function parseSearchType(value, fallback = 'all') {
  if (value === undefined || value === '') return fallback
  if (typeof value !== 'string' || !ALLOWED_SEARCH_TYPES.includes(value)) {
    throw badRequest("type must be 'movie', 'tv', or 'all'.")
  }
  return value
}

export function parseTrendingWindow(value, fallback = 'day') {
  if (value === undefined || value === '') return fallback
  if (typeof value !== 'string' || !ALLOWED_WINDOWS.includes(value)) {
    throw badRequest("window must be 'day' or 'week'.")
  }
  return value
}

export function parseListType(value, fallback = 'popular') {
  if (value === undefined || value === '') return fallback
  if (typeof value !== 'string' || !ALLOWED_LIST_TYPES.includes(value)) {
    throw badRequest("list must be 'trending', 'popular', 'top_rated', or 'recent'.")
  }
  return value
}

export function validateCollectionQuery(query = {}) {
  const list = parseListType(query.list, 'popular')
  const page = parsePage(query.page, 1)
  const window = parseTrendingWindow(query.window, 'day')

  return {
    list,
    page,
    ...(list === 'trending' ? { window } : {})
  }
}

export function validateCombinedTrendingQuery(query = {}) {
  return {
    window: parseTrendingWindow(query.window, 'day'),
    page: parsePage(query.page, 1)
  }
}

export function validateSearchParams(query = {}) {
  return {
    q: parseSearchQuery(query.q),
    type: parseSearchType(query.type, 'all'),
    page: parsePage(query.page, 1)
  }
}

export function validateGenresQuery(query = {}) {
  return {
    type: parseDiscoverType(query.type, 'type')
  }
}

function parseGenreFilter(value) {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string') {
    throw badRequest('with_genres must be a comma-separated list of genre IDs.')
  }
  const parts = value.split(',').map((p) => p.trim())
  if (parts.length === 0 || parts.length > 5 || parts.some((p) => p === '')) {
    throw badRequest('with_genres may contain 1 to 5 positive genre IDs.')
  }
  const ids = parts.map((p) => parseTmdbId(p, 'with_genres'))
  return Array.from(new Set(ids)).join(',')
}

function parseUnifiedGenreSlugs(value) {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string') {
    throw badRequest('genres must be a comma-separated list of genre keys.')
  }
  const parts = value.split(',').map((p) => p.trim().toLowerCase())
  if (parts.length === 0 || parts.length > 8 || parts.some((p) => !GENRE_SLUG_REGEX.test(p))) {
    throw badRequest('genres may contain 1 to 8 valid genre keys.')
  }
  return Array.from(new Set(parts))
}

function parseYearFilter(value) {
  if (value === undefined || value === '') return undefined
  const s = String(value)
  const n = Number(s)
  const maxYear = new Date().getUTCFullYear() + 2
  if (!/^\d{4}$/.test(s) || n < 1874 || n > maxYear) {
    throw badRequest(`year must be an integer between 1874 and ${maxYear}.`)
  }
  return n
}

function parseVoteAverageGte(value) {
  if (value === undefined || value === '') return undefined
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || n > 10) {
    throw badRequest('vote_average_gte must be between 0 and 10.')
  }
  return Number(n.toFixed(2))
}

function parseVoteCountGte(value) {
  if (value === undefined || value === '') return undefined
  const s = String(value)
  const n = Number(s)
  if (!/^\d+$/.test(s) || n < 0 || n > 100000) {
    throw badRequest('vote_count_gte must be an integer between 0 and 100000.')
  }
  return n
}

function parseLanguageFilter(value) {
  if (value === undefined || value === '') return undefined
  if (typeof value !== 'string' || !ISO_LANG_REGEX.test(value)) {
    throw badRequest('with_original_language must be a 2-letter lowercase ISO-639-1 code.')
  }
  return value
}

export function validateDiscoverQuery(query = {}) {
  const type = parseDiscoverType(query.type, 'type')
  const page = parsePage(query.page, 1)

  let sort
  if (query.sort !== undefined && query.sort !== '') {
    if (typeof query.sort !== 'string' || !ALLOWED_FRIENDLY_SORTS.includes(query.sort)) {
      throw badRequest("sort must be 'popularity', 'rating', or 'newest'.")
    }
    sort = query.sort
  }

  let sortBy
  if (!sort) {
    sortBy = query.sort_by === undefined || query.sort_by === '' ? 'popularity.desc' : query.sort_by
    if (typeof sortBy !== 'string' || !ALLOWED_SORT_BY[type].includes(sortBy)) {
      throw badRequest(`Invalid sort_by for ${type}.`)
    }
  }

  const withGenres = parseGenreFilter(query.with_genres)
  const genres = parseUnifiedGenreSlugs(query.genres)
  if (genres && withGenres) {
    throw badRequest('Use either genres or with_genres, not both.')
  }
  if (type === 'all' && withGenres) {
    throw badRequest('with_genres is not supported with type=all; use genres instead.')
  }

  const year = parseYearFilter(query.year)
  const voteAverageGte = parseVoteAverageGte(query.vote_average_gte)
  let voteCountGte = parseVoteCountGte(query.vote_count_gte)
  const withOriginalLanguage = parseLanguageFilter(query.with_original_language)

  if (sort === 'rating' || (!sort && sortBy === 'vote_average.desc')) {
    voteCountGte = Math.max(voteCountGte ?? 0, 200)
  }

  return {
    type,
    page,
    ...(sort ? { sort } : {}),
    ...(sortBy ? { sort_by: sortBy } : {}),
    with_genres: withGenres,
    ...(genres ? { genres } : {}),
    year,
    vote_average_gte: voteAverageGte,
    vote_count_gte: voteCountGte,
    with_original_language: withOriginalLanguage
  }
}
