export const NEWEST_MIN_VOTES = 5 // tuned via tmdb-discover-check.js
export const RATING_SORT_MIN_VOTES = 200
export const MIN_RATING_FILTER_VOTES = 50

const SORT_MAP = {
  popularity: { movie: 'popularity.desc', tv: 'popularity.desc' },
  rating: { movie: 'vote_average.desc', tv: 'vote_average.desc' },
  newest: { movie: 'primary_release_date.desc', tv: 'first_air_date.desc' }
}

/** Accepts the friendly `sort` key or a legacy TMDB `sort_by` value and returns the friendly key. */
export function toSortKey(sort, sortBy, type) {
  if (sort) return sort
  if (!sortBy) return 'popularity'
  for (const [key, map] of Object.entries(SORT_MAP)) {
    if (map[type] === sortBy) return key
  }
  return 'popularity'
}

export function buildTmdbDiscoverQuery({
  type,
  page,
  sortKey,
  year,
  voteAverageGte,
  voteCountGte,
  language,
  genreIds,
  today,
  base
}) {
  const q = { ...base, page, sort_by: SORT_MAP[sortKey][type] }
  let minVotes = voteCountGte ?? 0
  if (sortKey === 'rating') minVotes = Math.max(minVotes, RATING_SORT_MIN_VOTES)
  if (voteAverageGte !== undefined) minVotes = Math.max(minVotes, MIN_RATING_FILTER_VOTES)
  if (sortKey === 'newest') {
    minVotes = Math.max(minVotes, NEWEST_MIN_VOTES)
    q[type === 'movie' ? 'primary_release_date.lte' : 'first_air_date.lte'] = today
  }
  if (minVotes > 0) q['vote_count.gte'] = minVotes
  if (voteAverageGte !== undefined) q['vote_average.gte'] = voteAverageGte
  if (language) q.with_original_language = language
  if (year) q[type === 'movie' ? 'primary_release_year' : 'first_air_date_year'] = year
  if (genreIds && genreIds.length > 0) q.with_genres = genreIds.join('|') // '|' = OR, ',' = AND in TMDB
  return q
}

const byPopularity = (a, b) => (b.popularity ?? 0) - (a.popularity ?? 0)
const COMPARATORS = {
  popularity: byPopularity,
  rating: (a, b) => (b.tmdb_rating ?? -1) - (a.tmdb_rating ?? -1) || byPopularity(a, b),
  newest: (a, b) => {
    const da = a.release_date || ''
    const db = b.release_date || ''
    if (da !== db) return da < db ? 1 : -1
    return byPopularity(a, b)
  }
}

const EMPTY = { data: [], pagination: { page: 1, totalPages: 0, totalResults: 0 } }

/** Merges one movie page and one TV page into a single de-duplicated, sorted page. */
export function mergeDiscoverPages(movieResult = EMPTY, tvResult = EMPTY, sortKey = 'popularity') {
  const seen = new Set()
  const items = []
  for (const item of [...movieResult.data, ...tvResult.data]) {
    const k = `${item.content_type}:${item.tmdb_id}`
    if (seen.has(k)) continue
    seen.add(k)
    items.push(item)
  }
  items.sort(COMPARATORS[sortKey] || byPopularity)
  return {
    data: items,
    pagination: {
      page: Math.max(movieResult.pagination.page, tvResult.pagination.page),
      totalPages: Math.max(movieResult.pagination.totalPages, tvResult.pagination.totalPages),
      totalResults: movieResult.pagination.totalResults + tvResult.pagination.totalResults
    }
  }
}
