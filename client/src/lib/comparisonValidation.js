export const UI_MODE_TO_API = Object.freeze({
  'movie-vs-movie': 'movie_vs_movie',
  'series-vs-series': 'tv_vs_tv',
  'season-vs-season': 'season_vs_season'
})

function extractTmdbId(item) {
  if (!item) return null
  const raw = item.tmdbId ?? item.id
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : null
}

function extractApiType(item) {
  if (!item) return null
  if (item.apiType === 'movie' || item.apiType === 'tv') return item.apiType
  if (item.contentType === 'Movie') return 'movie'
  if (item.contentType === 'TV Series') return 'tv'
  return null
}

export function validateComparisonPair({ mode, itemA, itemB, series, seasonA, seasonB }) {
  if (mode === 'movie-vs-movie') {
    if (!itemA || !itemB) {
      return { valid: false, error: 'Select exactly two items to compare.' }
    }
    if (extractApiType(itemA) !== 'movie' || extractApiType(itemB) !== 'movie') {
      return { valid: false, error: 'You can only compare Movies with Movies.' }
    }
    const idA = extractTmdbId(itemA)
    const idB = extractTmdbId(itemB)
    if (!idA || !idB) {
      return { valid: false, error: 'Select exactly two items to compare.' }
    }
    if (idA === idB) {
      return { valid: false, error: 'You cannot compare an item with itself.' }
    }
    return { valid: true, error: null }
  }

  if (mode === 'series-vs-series') {
    if (!itemA || !itemB) {
      return { valid: false, error: 'Select exactly two items to compare.' }
    }
    if (extractApiType(itemA) !== 'tv' || extractApiType(itemB) !== 'tv') {
      return { valid: false, error: 'You can only compare TV Series with TV Series.' }
    }
    const idA = extractTmdbId(itemA)
    const idB = extractTmdbId(itemB)
    if (!idA || !idB) {
      return { valid: false, error: 'Select exactly two items to compare.' }
    }
    if (idA === idB) {
      return { valid: false, error: 'You cannot compare an item with itself.' }
    }
    return { valid: true, error: null }
  }

  if (mode === 'season-vs-season') {
    if (!series) {
      return { valid: false, error: 'Select a TV Series first, then pick two seasons.' }
    }
    if (extractApiType(series) !== 'tv') {
      return { valid: false, error: 'Both seasons must belong to the same TV Series.' }
    }
    if (!seasonA || !seasonB) {
      return { valid: false, error: 'Select exactly two items to compare.' }
    }
    const parentId = extractTmdbId(series)
    if (
      (seasonA.parentTmdbId != null && Number(seasonA.parentTmdbId) !== parentId) ||
      (seasonB.parentTmdbId != null && Number(seasonB.parentTmdbId) !== parentId)
    ) {
      return { valid: false, error: 'Both seasons must belong to the same TV Series.' }
    }
    if (Number(seasonA.seasonNumber) === Number(seasonB.seasonNumber)) {
      return { valid: false, error: 'You cannot compare an item with itself.' }
    }
    return { valid: true, error: null }
  }

  return { valid: false, error: 'Unsupported comparison mode.' }
}

export function buildComparisonRunPayload({ mode, itemA, itemB, series, seasonA, seasonB }) {
  const apiType = UI_MODE_TO_API[mode]
  if (!apiType) return null

  if (mode === 'season-vs-season') {
    const seriesId = extractTmdbId(series)
    return {
      comparison_type: apiType,
      first: { content_type: 'tv', tmdb_id: seriesId },
      second: { content_type: 'tv', tmdb_id: seriesId },
      first_season_number: Number(seasonA.seasonNumber),
      second_season_number: Number(seasonB.seasonNumber)
    }
  }

  const contentType = mode === 'series-vs-series' ? 'tv' : 'movie'
  return {
    comparison_type: apiType,
    first: { content_type: contentType, tmdb_id: extractTmdbId(itemA) },
    second: { content_type: contentType, tmdb_id: extractTmdbId(itemB) }
  }
}
