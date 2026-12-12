import { badRequest } from '../utils/httpError.js'
import {
  ALLOWED_COMPARISON_TYPES,
  ALLOWED_USER_CHOICES,
  assertContentType,
  assertUuid,
  isPlainObject
} from './common.validator.js'
import { parseMediaType, parseSeasonNumber, parseTmdbId } from './tmdb.validator.js'

const RUN_ALLOWED_KEYS = new Set([
  'comparison_type',
  'first',
  'second',
  'first_season_number',
  'second_season_number'
])

/**
 * Validates UUID-based Comparison payloads.
 * Client-supplied score/winner/user_id fields are dropped and computed on the server.
 */
export function validateComparisonPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  const comparisonType = body.comparison_type
  if (
    typeof comparisonType !== 'string' ||
    !ALLOWED_COMPARISON_TYPES.includes(comparisonType)
  ) {
    throw badRequest(
      "comparison_type must be 'movie_vs_movie', 'tv_vs_tv', or 'season_vs_season'."
    )
  }

  const contentType = assertContentType(body.content_type)
  const firstContentId = assertUuid(body.first_content_id, 'first_content_id')
  const secondContentId = assertUuid(body.second_content_id, 'second_content_id')

  const firstSeasonId =
    body.first_season_id === undefined || body.first_season_id === null
      ? null
      : assertUuid(body.first_season_id, 'first_season_id')
  const secondSeasonId =
    body.second_season_id === undefined || body.second_season_id === null
      ? null
      : assertUuid(body.second_season_id, 'second_season_id')

  if (comparisonType === 'movie_vs_movie') {
    if (contentType !== 'movie') {
      throw badRequest("movie_vs_movie requires content_type = 'movie'.")
    }
    if (firstContentId === secondContentId) {
      throw badRequest('A movie cannot be compared against itself.')
    }
    if (firstSeasonId !== null || secondSeasonId !== null) {
      throw badRequest('Season IDs must be null for movie_vs_movie comparisons.')
    }
  } else if (comparisonType === 'tv_vs_tv') {
    if (contentType !== 'tv') {
      throw badRequest("tv_vs_tv requires content_type = 'tv'.")
    }
    if (firstContentId === secondContentId) {
      throw badRequest('A TV series cannot be compared against itself.')
    }
    if (firstSeasonId !== null || secondSeasonId !== null) {
      throw badRequest('Season IDs must be null for tv_vs_tv comparisons.')
    }
  } else if (comparisonType === 'season_vs_season') {
    if (contentType !== 'tv') {
      throw badRequest("season_vs_season requires content_type = 'tv'.")
    }
    if (firstContentId !== secondContentId) {
      throw badRequest('season_vs_season requires seasons from the exact same TV series.')
    }
    if (!firstSeasonId || !secondSeasonId) {
      throw badRequest('Both first_season_id and second_season_id are required for season comparisons.')
    }
    if (firstSeasonId === secondSeasonId) {
      throw badRequest('Cannot compare a season against itself.')
    }
  }

  return {
    comparison_type: comparisonType,
    content_type: contentType,
    first_content_id: firstContentId,
    second_content_id: secondContentId,
    first_season_id: firstSeasonId,
    second_season_id: secondSeasonId,
    user_choice: null
  }
}

export function validateRunComparisonPayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  if (Object.keys(body).some((key) => !RUN_ALLOWED_KEYS.has(key))) {
    throw badRequest('Select exactly two items to compare.')
  }

  const comparisonType = body.comparison_type
  if (
    typeof comparisonType !== 'string' ||
    !ALLOWED_COMPARISON_TYPES.includes(comparisonType)
  ) {
    throw badRequest(
      "comparison_type must be 'movie_vs_movie', 'tv_vs_tv', or 'season_vs_season'."
    )
  }

  if (!isPlainObject(body.first) || !isPlainObject(body.second)) {
    throw badRequest('Select exactly two items to compare.')
  }

  const hasFirstSeason = body.first_season_number !== undefined && body.first_season_number !== null && body.first_season_number !== ''
  const hasSecondSeason = body.second_season_number !== undefined && body.second_season_number !== null && body.second_season_number !== ''

  const firstType = parseMediaType(body.first.content_type, 'first.content_type')
  const secondType = parseMediaType(body.second.content_type, 'second.content_type')
  const firstTmdbId = parseTmdbId(body.first.tmdb_id, 'first.tmdb_id')
  const secondTmdbId = parseTmdbId(body.second.tmdb_id, 'second.tmdb_id')

  if (comparisonType === 'movie_vs_movie') {
    if (firstType !== 'movie' || secondType !== 'movie' || hasFirstSeason || hasSecondSeason) {
      throw badRequest('You can only compare Movies with Movies.')
    }
    if (firstTmdbId === secondTmdbId) {
      throw badRequest('You cannot compare an item with itself.')
    }
    return {
      comparison_type: comparisonType,
      first: { content_type: 'movie', tmdb_id: firstTmdbId },
      second: { content_type: 'movie', tmdb_id: secondTmdbId }
    }
  }

  if (comparisonType === 'tv_vs_tv') {
    if (firstType !== 'tv' || secondType !== 'tv' || hasFirstSeason || hasSecondSeason) {
      throw badRequest('You can only compare TV Series with TV Series.')
    }
    if (firstTmdbId === secondTmdbId) {
      throw badRequest('You cannot compare an item with itself.')
    }
    return {
      comparison_type: comparisonType,
      first: { content_type: 'tv', tmdb_id: firstTmdbId },
      second: { content_type: 'tv', tmdb_id: secondTmdbId }
    }
  }

  // season_vs_season
  if (firstType !== 'tv' || secondType !== 'tv' || firstTmdbId !== secondTmdbId) {
    throw badRequest('Both seasons must belong to the same TV Series.')
  }
  if (!hasFirstSeason || !hasSecondSeason) {
    throw badRequest('Select two distinct seasons to compare.')
  }
  const firstSeasonNumber = parseSeasonNumber(body.first_season_number, 'first_season_number')
  const secondSeasonNumber = parseSeasonNumber(body.second_season_number, 'second_season_number')
  if (firstSeasonNumber === secondSeasonNumber) {
    throw badRequest('You cannot compare an item with itself.')
  }

  return {
    comparison_type: comparisonType,
    first: { content_type: 'tv', tmdb_id: firstTmdbId },
    second: { content_type: 'tv', tmdb_id: secondTmdbId },
    first_season_number: firstSeasonNumber,
    second_season_number: secondSeasonNumber
  }
}

export function validatePersonalChoicePayload(body) {
  if (!isPlainObject(body) || !Object.prototype.hasOwnProperty.call(body, 'choice')) {
    throw badRequest("choice must be 'a', 'b', 'tie', or null.")
  }
  const choice = body.choice
  if (choice !== null && (typeof choice !== 'string' || !ALLOWED_USER_CHOICES.includes(choice))) {
    throw badRequest("choice must be 'a', 'b', 'tie', or null.")
  }
  return choice
}
