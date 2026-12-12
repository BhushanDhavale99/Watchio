import { TMDB_CACHE_SCHEMA_VERSION, TMDB_MAX_PAGE } from '../../config/tmdb.js'
import { extractAnimeSignals, isAnime } from './animeFilter.js'
import { TmdbError } from './apiClient.js'

const MAX_METADATA_BYTES = 32768

export function safeDate(v) {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null
  const d = new Date(`${v}T00:00:00Z`)
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v ? null : v
}

// 0 with no votes means unrated -> null (never invent a 0.0 score)
export function safeRating(voteAverage, voteCount) {
  const n = Number(voteAverage)
  if (!Number.isFinite(n) || !(Number(voteCount) > 0)) return null
  return Math.min(10, Math.max(0, Number(n.toFixed(2))))
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, maxLength) : null
}

function cleanImagePath(value) {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.startsWith('/') ? trimmed.slice(0, 500) : null
}

function cleanPositiveInt(value) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 && n <= 2147483647 ? n : null
}

function cleanNonNegativeNumber(value, decimals = null) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return 0
  return decimals !== null ? Number(n.toFixed(decimals)) : Math.trunc(n)
}

function fitMetadataWithinLimit(metadata) {
  const clone = {
    ...metadata,
    origin_country: [...(metadata.origin_country || [])],
    spoken_languages: [...(metadata.spoken_languages || [])],
    directors: [...(metadata.directors || [])],
    creators: [...(metadata.creators || [])],
    cast: [...(metadata.cast || [])],
    crew: [...(metadata.crew || [])]
  }

  const measure = () => Buffer.byteLength(JSON.stringify(clone), 'utf8')
  if (measure() <= MAX_METADATA_BYTES) return clone

  while (measure() > MAX_METADATA_BYTES && clone.cast.length > 0) {
    clone.cast.pop()
  }
  while (measure() > MAX_METADATA_BYTES && clone.crew.length > 0) {
    clone.crew.pop()
  }
  if (measure() > MAX_METADATA_BYTES && typeof clone.tagline === 'string') {
    clone.tagline = clone.tagline.slice(0, 200)
  }
  while (measure() > MAX_METADATA_BYTES && clone.spoken_languages.length > 0) {
    clone.spoken_languages.pop()
  }
  while (measure() > MAX_METADATA_BYTES && clone.origin_country.length > 0) {
    clone.origin_country.pop()
  }
  if (measure() > MAX_METADATA_BYTES) {
    clone.tagline = null
  }

  console.warn('[Watchio TMDB] Metadata trimmed to fit 32 KB limit.')
  return clone
}

/**
 * Normalizes full TMDB Movie or TV Series details (with credits, keywords, external_ids)
 * into a payload compatible with validateContentSyncPayload and sync_content_metadata.
 *
 * @param {object} raw
 * @param {'movie'|'tv'} contentType
 * @param {object} [options]
 * @param {Date} [options.fetchedAt]
 */
export function normalizeDetailsToSyncPayload(raw, contentType, options = {}) {
  if (!raw || typeof raw !== 'object') {
    throw new TmdbError(502, 'The metadata provider returned an unreadable response.', 'TmdbMalformedResponse')
  }

  const tmdbId = cleanPositiveInt(raw.id)
  const title = cleanText(contentType === 'tv' ? raw.name : raw.title, 300)
  if (!tmdbId || !title) {
    throw new TmdbError(502, 'The metadata provider returned incomplete content metadata.', 'TmdbMalformedResponse')
  }

  if (isAnime(extractAnimeSignals(raw, contentType))) {
    throw new TmdbError(404, 'The requested content was not found.', 'ContentNotFound')
  }

  const fetchedAt = (options.fetchedAt || new Date()).toISOString()

  const rawGenres = Array.isArray(raw.genres) ? raw.genres : []
  const genres = []
  const seenGenres = new Set()
  for (const g of rawGenres) {
    const id = cleanPositiveInt(g?.id)
    const name = cleanText(g?.name, 100)
    if (id && name && !seenGenres.has(id)) {
      seenGenres.add(id)
      genres.push({ tmdb_genre_id: id, name })
      if (genres.length >= 20) break
    }
  }

  const rawKeywordList =
    contentType === 'tv' ? raw.keywords?.results : raw.keywords?.keywords
  const keywords = []
  const seenKeywords = new Set()
  if (Array.isArray(rawKeywordList)) {
    for (const kw of rawKeywordList) {
      const id = cleanPositiveInt(kw?.id)
      const name = cleanText(kw?.name, 120)
      if (id && name && !seenKeywords.has(id)) {
        seenKeywords.add(id)
        keywords.push({ tmdb_keyword_id: id, name, source: 'tmdb' })
        if (keywords.length >= 50) break
      }
    }
  }

  const directors =
    contentType === 'movie' && Array.isArray(raw.credits?.crew)
      ? raw.credits.crew
          .filter((member) => member?.job === 'Director' && cleanPositiveInt(member?.id) && cleanText(member?.name, 150))
          .slice(0, 5)
          .map((member) => ({
            id: cleanPositiveInt(member.id),
            name: cleanText(member.name, 150)
          }))
      : []

  const creators =
    contentType === 'tv' && Array.isArray(raw.created_by)
      ? raw.created_by
          .filter((creator) => cleanPositiveInt(creator?.id) && cleanText(creator?.name, 150))
          .slice(0, 5)
          .map((creator) => ({
            id: cleanPositiveInt(creator.id),
            name: cleanText(creator.name, 150)
          }))
      : []

  const cast = Array.isArray(raw.credits?.cast)
    ? raw.credits.cast
        .filter((person) => cleanPositiveInt(person?.id) && cleanText(person?.name, 150))
        .slice(0, 15)
        .map((person) => ({
          id: cleanPositiveInt(person.id),
          name: cleanText(person.name, 150),
          character: cleanText(person.character, 150),
          profile_path: cleanImagePath(person.profile_path)
        }))
    : []

  const CREW_JOBS = new Set([
    'Director',
    'Writer',
    'Screenplay',
    'Story',
    'Producer',
    'Executive Producer',
    'Original Music Composer',
    'Composer',
    'Director of Photography',
    'Editor'
  ])
  const crew = []
  const seenCrew = new Set()
  for (const member of Array.isArray(raw.credits?.crew) ? raw.credits.crew : []) {
    const id = cleanPositiveInt(member?.id)
    const name = cleanText(member?.name, 150)
    const job = cleanText(member?.job, 80)
    if (!id || !name || !job || !CREW_JOBS.has(job)) continue
    const k = `${id}:${job}`
    if (seenCrew.has(k)) continue
    seenCrew.add(k)
    crew.push({ id, name, job, profile_path: cleanImagePath(member.profile_path) })
    if (crew.length >= 12) break
  }

  const originCountry = extractAnimeSignals(raw, contentType).originCountry || []
  const spokenLanguages = Array.isArray(raw.spoken_languages)
    ? raw.spoken_languages
        .map((lang) => (typeof lang?.iso_639_1 === 'string' ? lang.iso_639_1.trim().toLowerCase() : ''))
        .filter(Boolean)
        .slice(0, 20)
    : []

  const movieRuntime =
    Number.isInteger(Number(raw.runtime)) && Number(raw.runtime) > 0 ? Number(raw.runtime) : null
  const tvEpisodeRuntime =
    Array.isArray(raw.episode_run_time) && Number(raw.episode_run_time[0]) > 0
      ? Number(raw.episode_run_time[0])
      : null

  const baseMetadata = {
    original_title: cleanText(
      contentType === 'tv' ? raw.original_name : raw.original_title,
      300
    ),
    tagline: cleanText(raw.tagline, 500),
    runtime: contentType === 'movie' ? movieRuntime : tvEpisodeRuntime,
    status: cleanText(raw.status, 80),
    imdb_id:
      cleanText(contentType === 'tv' ? raw.external_ids?.imdb_id : raw.imdb_id, 40) || null,
    origin_country: originCountry,
    spoken_languages: spokenLanguages,
    directors,
    creators,
    cast,
    crew,
    ...(contentType === 'tv'
      ? {
          number_of_seasons: Number.isInteger(Number(raw.number_of_seasons))
            ? Number(raw.number_of_seasons)
            : null,
          number_of_episodes: Number.isInteger(Number(raw.number_of_episodes))
            ? Number(raw.number_of_episodes)
            : null,
          episode_runtime: tvEpisodeRuntime,
          last_air_date: safeDate(raw.last_air_date),
          in_production: typeof raw.in_production === 'boolean' ? raw.in_production : null
        }
      : {}),
    cache: {
      schema_version: TMDB_CACHE_SCHEMA_VERSION,
      detail_level: 'full',
      fetched_at: fetchedAt
    }
  }

  const metadata = fitMetadataWithinLimit(baseMetadata)

  let seasons
  if (contentType === 'tv') {
    const rawSeasons = Array.isArray(raw.seasons) ? raw.seasons : []
    seasons = []
    const seenSeasons = new Set()
    for (const s of rawSeasons) {
      const seasonNumber = Number(s?.season_number)
      if (!Number.isInteger(seasonNumber) || seasonNumber < 0 || seenSeasons.has(seasonNumber)) {
        continue
      }
      seenSeasons.add(seasonNumber)
      const sName = cleanText(s.name, 200)
      const sVoteAvg = Number(s.vote_average)
      seasons.push({
        season_number: seasonNumber,
        ...(sName ? { name: sName } : {}),
        overview: cleanText(s.overview, 3000) || '',
        poster_path: cleanImagePath(s.poster_path),
        air_date: safeDate(s.air_date),
        episode_count: cleanNonNegativeNumber(s.episode_count),
        tmdb_rating: safeRating(sVoteAvg, sVoteAvg > 0 ? 1 : 0)
      })
      if (seasons.length >= 100) break
    }
  }

  return {
    tmdb_id: tmdbId,
    content_type: contentType,
    title,
    overview: cleanText(raw.overview, 5000) || '',
    release_date: safeDate(contentType === 'tv' ? raw.first_air_date : raw.release_date),
    poster_path: cleanImagePath(raw.poster_path),
    backdrop_path: cleanImagePath(raw.backdrop_path),
    original_language: cleanText(raw.original_language, 16)?.toLowerCase() ?? null,
    tmdb_rating: safeRating(raw.vote_average, raw.vote_count),
    vote_count: cleanNonNegativeNumber(raw.vote_count),
    popularity: cleanNonNegativeNumber(raw.popularity, 3),
    metadata,
    genres,
    keywords,
    ...(contentType === 'tv' ? { seasons } : {})
  }
}

function buildContentDetailsDto(source) {
  const contentType = source.content_type
  const genres = Array.isArray(source.genres)
    ? source.genres.map((g) => ({
        tmdb_genre_id: Number(g.tmdb_genre_id),
        name: g.name
      }))
    : []

  const keywords = Array.isArray(source.keywords)
    ? source.keywords.map((k) => ({
        tmdb_keyword_id: Number(k.tmdb_keyword_id),
        name: k.name,
        source: k.source || 'tmdb'
      }))
    : []

  const seasons =
    contentType === 'tv' && Array.isArray(source.seasons)
      ? source.seasons.map((s) => ({
          id: s.id ?? null,
          season_number: Number(s.season_number),
          name: s.name || `Season ${s.season_number}`,
          overview: s.overview || '',
          poster_path: s.poster_path ?? null,
          air_date: s.air_date ?? null,
          episode_count: Number(s.episode_count ?? 0),
          tmdb_rating: s.tmdb_rating !== null && s.tmdb_rating !== undefined ? Number(s.tmdb_rating) : null
        }))
      : []

  return {
    id: source.id ?? null,
    tmdb_id: Number(source.tmdb_id),
    content_type: contentType,
    title: source.title,
    overview: source.overview || '',
    release_date: source.release_date ?? null,
    poster_path: source.poster_path ?? null,
    backdrop_path: source.backdrop_path ?? null,
    original_language: source.original_language ?? null,
    tmdb_rating:
      source.tmdb_rating !== null && source.tmdb_rating !== undefined
        ? Number(source.tmdb_rating)
        : null,
    vote_count: Number(source.vote_count ?? 0),
    popularity: Number(source.popularity ?? 0),
    metadata: source.metadata || {},
    metadata_updated_at:
      source.metadata_updated_at || source.metadata?.cache?.fetched_at || null,
    genres,
    keywords,
    seasons
  }
}

export function rowToDto(row) {
  return buildContentDetailsDto(row)
}

export function normalizedToDto(syncPayload) {
  return buildContentDetailsDto(syncPayload)
}

/**
 * Normalizes a list or search TMDB page result, skipping persons, invalid records,
 * and anime titles while resolving known genre IDs.
 *
 * @param {object} rawPage
 * @param {'movie'|'tv'|'multi'} mode
 * @param {{ movie?: Map<number, string>, tv?: Map<number, string> }} [genreMaps]
 */
export function normalizePagedListResponse(rawPage, mode, genreMaps = {}) {
  const rawResults = Array.isArray(rawPage?.results) ? rawPage.results : []
  const items = []

  for (const item of rawResults) {
    if (!item || typeof item !== 'object') continue

    let contentType = mode
    if (mode === 'multi') {
      if (item.media_type !== 'movie' && item.media_type !== 'tv') continue
      contentType = item.media_type
    }

    const tmdbId = cleanPositiveInt(item.id)
    const title = cleanText(contentType === 'tv' ? item.name : item.title, 300)
    if (!tmdbId || !title) continue

    if (isAnime(extractAnimeSignals(item, contentType))) {
      continue
    }

    const genreMap = genreMaps[contentType]
    const rawGenreIds = Array.isArray(item.genre_ids) ? item.genre_ids : []
    const genres = []
    for (const gid of rawGenreIds) {
      const id = cleanPositiveInt(gid)
      if (id) {
        genres.push({
          tmdb_genre_id: id,
          name: genreMap?.get(id) ?? null
        })
      }
    }

    items.push({
      content_id: null,
      tmdb_id: tmdbId,
      content_type: contentType,
      title,
      overview: cleanText(item.overview, 5000) || '',
      release_date: safeDate(contentType === 'tv' ? item.first_air_date : item.release_date),
      poster_path: cleanImagePath(item.poster_path),
      backdrop_path: cleanImagePath(item.backdrop_path),
      original_language: cleanText(item.original_language, 16)?.toLowerCase() ?? null,
      tmdb_rating: safeRating(item.vote_average, item.vote_count),
      vote_count: cleanNonNegativeNumber(item.vote_count),
      popularity: cleanNonNegativeNumber(item.popularity, 3),
      genres
    })
  }

  return {
    items,
    pagination: {
      page: cleanPositiveInt(rawPage?.page) || 1,
      totalPages: Math.min(cleanNonNegativeNumber(rawPage?.total_pages), TMDB_MAX_PAGE),
      totalResults: cleanNonNegativeNumber(rawPage?.total_results)
    }
  }
}
