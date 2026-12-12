export const API_STATUS_TO_UI = { completed: 'Completed', plan_to_watch: 'Plan to Watch' }
export const UI_STATUS_TO_API = { Completed: 'completed', 'Plan to Watch': 'plan_to_watch' }

export const makeUid = (apiType, tmdbId) => `${apiType}:${tmdbId}`

let languageDisplayNames = null
function formatLanguageName(code) {
  if (!code || typeof code !== 'string') return null
  const clean = code.trim().toLowerCase()
  if (!clean) return null
  try {
    if (!languageDisplayNames && typeof Intl?.DisplayNames === 'function') {
      languageDisplayNames = new Intl.DisplayNames(['en'], { type: 'language' })
    }
    return languageDisplayNames?.of(clean) || clean.toUpperCase()
  } catch {
    return clean.toUpperCase()
  }
}

export function formatRuntime(minutes) {
  const n = Number(minutes)
  if (!Number.isFinite(n) || n <= 0) return ''
  const hours = Math.floor(n / 60)
  const mins = Math.trunc(n % 60)
  if (hours === 0) return `${mins}m`
  if (mins === 0) return `${hours}h`
  return `${hours}h ${mins}m`
}

function yearOf(dateStr) {
  const m = /^(\d{4})-/.exec(dateStr || '')
  return m ? Number(m[1]) : null
}

/** Maps an Express list/search/discover/details item into the shape ContentCard & friends expect. */
export function mapApiItemToMedia(item, apiStatus = null) {
  const apiType = item.content_type === 'tv' ? 'tv' : 'movie'
  return {
    uid: makeUid(apiType, item.tmdb_id),
    id: String(item.tmdb_id),
    tmdbId: Number(item.tmdb_id),
    apiType,
    contentId: item.content_id ?? item.id ?? null,
    title: item.title,
    year: yearOf(item.release_date),
    releaseDate: item.release_date ?? null,
    contentType: apiType === 'tv' ? 'TV Series' : 'Movie',
    genres: (item.genres || []).map((g) => g?.name).filter(Boolean),
    rating: typeof item.tmdb_rating === 'number' ? item.tmdb_rating : null,
    popularity: typeof item.popularity === 'number' ? Math.round(item.popularity) : undefined,
    overview: item.overview || '',
    posterUrl: item.poster_path || null,
    backdropUrl: item.backdrop_path || null,
    originalLanguage: item.original_language || null,
    watchlistStatus: API_STATUS_TO_UI[apiStatus] || null
  }
}

export function mapDetailsToMedia(dto, apiStatus = null) {
  const base = mapApiItemToMedia(dto, apiStatus)
  const meta = dto.metadata || {}
  const runtimeMinutes = Number.isInteger(meta.runtime) && meta.runtime > 0 ? meta.runtime : null
  const directors = Array.isArray(meta.directors) ? meta.directors.filter((d) => d?.name) : []
  const creators = Array.isArray(meta.creators) ? meta.creators.filter((c) => c?.name) : []
  const cast = (Array.isArray(meta.cast) ? meta.cast : []).slice(0, 15)
  const crew = (Array.isArray(meta.crew) ? meta.crew : []).slice(0, 12)
  const keywords = (Array.isArray(dto.keywords) ? dto.keywords : [])
    .map((k) => (typeof k === 'string' ? k : k?.name))
    .filter(Boolean)

  const seasons =
    base.apiType === 'tv' && Array.isArray(dto.seasons)
      ? dto.seasons.map((s) => {
          const seasonNumber = Number(s.season_number)
          return {
            id: s.id ?? makeUid('tv', `${dto.tmdb_id}:s${seasonNumber}`),
            seasonNumber,
            title: seasonNumber === 0 ? 'Specials' : s.name || `Season ${seasonNumber}`,
            year: yearOf(s.air_date),
            episodeCount: Number(s.episode_count ?? 0),
            rating: typeof s.tmdb_rating === 'number' ? s.tmdb_rating : null,
            overview: s.overview || '',
            posterUrl: s.poster_path ?? null,
            airDate: s.air_date ?? null
          }
        })
      : []

  const numberOfSeasons =
    typeof meta.number_of_seasons === 'number'
      ? meta.number_of_seasons
      : base.apiType === 'tv'
        ? seasons.length || null
        : null
  const numberOfEpisodes = typeof meta.number_of_episodes === 'number' ? meta.number_of_episodes : null

  const durationOrSeasons =
    base.apiType === 'tv'
      ? numberOfSeasons != null
        ? `${numberOfSeasons} ${numberOfSeasons === 1 ? 'Season' : 'Seasons'}`
        : ''
      : formatRuntime(runtimeMinutes)

  return {
    ...base,
    tagline: meta.tagline || '',
    runtimeMinutes,
    durationOrSeasons,
    voteCount: typeof dto.vote_count === 'number' ? dto.vote_count : 0,
    languageName: formatLanguageName(dto.original_language),
    status: meta.status || null,
    directors,
    creators,
    director: directors.map((d) => d.name).join(', ') || null,
    creator: creators.map((c) => c.name).join(', ') || null,
    cast,
    crew,
    keywords,
    numberOfSeasons,
    numberOfEpisodes,
    firstAirDate: base.apiType === 'tv' ? dto.release_date ?? null : null,
    lastAirDate: meta.last_air_date ?? null,
    seasons
  }
}
