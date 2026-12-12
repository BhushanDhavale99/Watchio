import { TMDB_DEFAULT_LANGUAGE } from '../config/tmdb.js'
import { getSupabaseAdminClient } from '../config/supabase.js'
import { HttpError, badRequest, notFoundError } from '../utils/httpError.js'
import { SCORING_PROFILES } from './comparison/profiles.js'
import { scoreComparison } from './comparison/scoring.js'
import { summarizeEpisodes } from './comparison/ratingsSource.js'
import { omdbClient } from './omdb/omdbClient.js'
import { tmdbClient } from './tmdb/apiClient.js'
import { contentCacheService } from './tmdb/contentCache.service.js'

const DUPLICATE_WINDOW_MS = 30 * 1000
const EPISODES_CACHE_TTL_MS = 6 * 60 * 60 * 1000
const MAX_EPISODE_CACHE_ENTRIES = 500
const EMPTY_OMDB = { imdb: null, metascore: null, rtCritics: null, awardsText: null }

const toNum = (v) => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

const yearOf = (dateStr) => {
  const m = /^(\d{4})-/.exec(dateStr || '')
  return m ? Number(m[1]) : null
}

function buildDescriptive(content, season = null, omdb = null) {
  const meta = content?.metadata || {}
  const genresCount = Array.isArray(content?.content_genres) ? content.content_genres.length : null
  if (season) {
    return {
      release_year: yearOf(season.air_date) ?? yearOf(content.release_date),
      episodes_count: toNum(season.episode_count),
      popularity: toNum(content.popularity),
      genres_count: genresCount,
      awards: null
    }
  }
  return {
    release_year: yearOf(content.release_date),
    runtime: toNum(meta.runtime),
    genres_count: genresCount,
    seasons_count: content.content_type === 'tv' ? toNum(meta.number_of_seasons) : null,
    episodes_count: content.content_type === 'tv' ? toNum(meta.number_of_episodes) : null,
    popularity: toNum(content.popularity),
    awards: omdb?.awardsText || null
  }
}

function formatResultItem(content, season = null) {
  if (season) {
    return {
      title: content.title,
      year: yearOf(season.air_date) ?? yearOf(content.release_date),
      contentType: 'TV Series',
      posterPath: season.poster_path || content.poster_path || null,
      tmdbId: content.tmdb_id,
      contentId: content.id,
      seasonNumber: Number(season.season_number),
      seasonName: Number(season.season_number) === 0 ? 'Specials' : season.name || `Season ${season.season_number}`,
      seasonId: season.id,
      parentSeriesTitle: content.title
    }
  }
  return {
    title: content.title,
    year: yearOf(content.release_date),
    contentType: content.content_type === 'tv' ? 'TV Series' : 'Movie',
    posterPath: content.poster_path || null,
    tmdbId: content.tmdb_id,
    contentId: content.id
  }
}

export function createComparisonService(serviceDefaults = {}) {
  // Per-process single-instance in-flight guard keyed by userId.
  const inFlightUsers = new Set()
  const episodeCache = new Map()
  const episodeInflight = new Map()

  async function withUserLock(userId, fn) {
    if (inFlightUsers.has(userId)) {
      throw new HttpError(409, 'A comparison is already in progress.', 'ComparisonInProgress')
    }
    inFlightUsers.add(userId)
    try {
      return await fn()
    } finally {
      inFlightUsers.delete(userId)
    }
  }

  async function getSeasonEpisodesSummary(tmdbId, seasonNumber, deps = {}) {
    const key = `${tmdbId}:${seasonNumber}`
    const clock = deps.now || serviceDefaults.now || (() => Date.now())
    const cached = episodeCache.get(key)
    if (cached && clock() - cached.at < EPISODES_CACHE_TTL_MS) {
      episodeCache.delete(key)
      episodeCache.set(key, cached)
      return cached.summary
    }
    if (episodeInflight.has(key)) {
      return episodeInflight.get(key)
    }

    const client = deps.tmdb || serviceDefaults.tmdb || tmdbClient
    const pending = Promise.resolve()
      .then(() =>
        client.get(`/tv/${tmdbId}/season/${seasonNumber}`, {
          language: TMDB_DEFAULT_LANGUAGE
        })
      )
      .then((raw) => {
        const summary = summarizeEpisodes(raw?.episodes)
        episodeCache.delete(key)
        if (episodeCache.size >= MAX_EPISODE_CACHE_ENTRIES) {
          const oldestKey = episodeCache.keys().next().value
          if (oldestKey !== undefined) episodeCache.delete(oldestKey)
        }
        episodeCache.set(key, { summary, at: clock() })
        return summary
      })
      .catch(() => null)
      .finally(() => {
        episodeInflight.delete(key)
      })

    episodeInflight.set(key, pending)
    return pending
  }

  async function findRecentDuplicate(supabase, userId, payload, profileVersion, nowMs) {
    try {
      const cutoffIso = new Date(nowMs - DUPLICATE_WINDOW_MS).toISOString()
      let q = supabase
        .from('comparisons')
        .select('*')
        .eq('user_id', userId)
        .eq('comparison_type', payload.comparison_type)
        .eq('first_content_id', payload.first_content_id)
        .eq('second_content_id', payload.second_content_id)
        .eq('scoring_profile_version', profileVersion)
        .is('user_choice', null) // never reuse a row that already holds a personal choice
        .gte('created_at', cutoffIso)

      if (payload.comparison_type === 'season_vs_season') {
        q = q
          .eq('first_season_id', payload.first_season_id)
          .eq('second_season_id', payload.second_season_id)
      } else {
        q = q.is('first_season_id', null).is('second_season_id', null)
      }

      if (typeof q.order !== 'function') return null
      const { data, error } = await q.order('created_at', { ascending: false }).limit(1).maybeSingle()
      if (error || !data) return null
      return data
    } catch {
      return null
    }
  }

  async function executeCore(supabase, userId, payload, deps = {}) {
    const clock = deps.now || serviceDefaults.now || (() => Date.now())
    const normalizedDeps = typeof deps?.from === 'function' ? { adminClient: deps } : deps
    const omdb = normalizedDeps.omdb || serviceDefaults.omdb || omdbClient

    const contentIds = Array.from(new Set([payload.first_content_id, payload.second_content_id]))
    const { data: contentRows, error: contentErr } = await supabase
      .from('content')
      .select(
        'id, content_type, tmdb_id, title, release_date, poster_path, tmdb_rating, vote_count, popularity, metadata, content_genres ( genre_id )'
      )
      .in('id', contentIds)

    if (contentErr) throw contentErr

    const byId = new Map((contentRows || []).map((row) => [row.id, row]))
    const firstContent = byId.get(payload.first_content_id)
    const secondContent = byId.get(payload.second_content_id)

    if (!firstContent || !secondContent) {
      throw notFoundError('One or both compared content items do not exist.')
    }

    if (firstContent.content_type !== secondContent.content_type) {
      throw badRequest('Movie vs TV Series comparison is forbidden.')
    }

    if (firstContent.content_type !== payload.content_type) {
      throw badRequest(
        `Comparison content_type '${payload.content_type}' does not match referenced records.`
      )
    }

    let seasonA = null
    let seasonB = null
    if (payload.comparison_type === 'season_vs_season') {
      const { data: seasonRows, error: seasonErr } = await supabase
        .from('seasons')
        .select('id, content_id, season_number, name, poster_path, air_date, episode_count, tmdb_rating')
        .in('id', [payload.first_season_id, payload.second_season_id])

      if (seasonErr) throw seasonErr

      const seasonMap = new Map((seasonRows || []).map((s) => [s.id, s]))
      seasonA = seasonMap.get(payload.first_season_id)
      seasonB = seasonMap.get(payload.second_season_id)

      if (!seasonA || !seasonB) {
        throw notFoundError('One or both compared seasons do not exist.')
      }

      if (
        seasonA.content_id !== payload.first_content_id ||
        seasonB.content_id !== payload.second_content_id
      ) {
        throw badRequest('Seasons from different TV series cannot be compared.')
      }

      if (seasonA.id === seasonB.id) {
        throw badRequest('Cannot compare a season against itself.')
      }
    }

    const profile = SCORING_PROFILES[payload.comparison_type]
    if (!profile) {
      throw badRequest('Unsupported comparison_type.')
    }

    const duplicate = await findRecentDuplicate(supabase, userId, payload, profile.version, clock())
    if (duplicate) {
      return {
        comparison: duplicate,
        items: [
          formatResultItem(firstContent, seasonA),
          formatResultItem(secondContent, seasonB)
        ],
        deduplicated: true
      }
    }

    let sourceA
    let sourceB
    let omdbA = EMPTY_OMDB
    let omdbB = EMPTY_OMDB
    const attribution = ['Ratings data: TMDB.']

    if (payload.comparison_type === 'season_vs_season') {
      const getEpisodes = normalizedDeps.getSeasonEpisodes || ((id, num) => getSeasonEpisodesSummary(id, num, normalizedDeps))
      const [epA, epB] = await Promise.all([
        firstContent.tmdb_id ? getEpisodes(firstContent.tmdb_id, seasonA.season_number) : null,
        secondContent.tmdb_id ? getEpisodes(secondContent.tmdb_id, seasonB.season_number) : null
      ])
      sourceA = { season: { rating: toNum(seasonA.tmdb_rating) }, episodes: epA }
      sourceB = { season: { rating: toNum(seasonB.tmdb_rating) }, episodes: epB }
    } else {
      const imdbA = firstContent.metadata?.imdb_id || null
      const imdbB = secondContent.metadata?.imdb_id || null
      ;[omdbA, omdbB] = await Promise.all([
        imdbA ? omdb.getByImdbId(imdbA).catch(() => EMPTY_OMDB) : Promise.resolve(EMPTY_OMDB),
        imdbB ? omdb.getByImdbId(imdbB).catch(() => EMPTY_OMDB) : Promise.resolve(EMPTY_OMDB)
      ])
      sourceA = {
        tmdb: { rating: toNum(firstContent.tmdb_rating), votes: toNum(firstContent.vote_count) },
        imdb: omdbA.imdb,
        metascore: omdbA.metascore,
        rtCritics: omdbA.rtCritics
      }
      sourceB = {
        tmdb: { rating: toNum(secondContent.tmdb_rating), votes: toNum(secondContent.vote_count) },
        imdb: omdbB.imdb,
        metascore: omdbB.metascore,
        rtCritics: omdbB.rtCritics
      }
      const usedOmdb = [omdbA, omdbB].some(
        (o) => o && (o.imdb !== null || o.metascore !== null || o.rtCritics !== null || o.awardsText !== null)
      )
      if (usedOmdb) {
        attribution.push('IMDb, Metacritic and Rotten Tomatoes ratings via OMDb.')
      }
    }

    const result = scoreComparison(profile, sourceA, sourceB)
    const scoringWeights = {
      profile_version: result.profile_version,
      weights: Object.fromEntries(profile.factors.filter((f) => f.weight > 0).map((f) => [f.id, f.weight]))
    }

    const trustedWriter = normalizedDeps.adminClient || serviceDefaults.adminClient || getSupabaseAdminClient()
    const { data, error } = await trustedWriter
      .from('comparisons')
      .insert({
        user_id: userId,
        comparison_type: payload.comparison_type,
        content_type: payload.content_type,
        first_content_id: payload.first_content_id,
        second_content_id: payload.second_content_id,
        first_season_id: payload.first_season_id ?? null,
        second_season_id: payload.second_season_id ?? null,
        first_score: result.score_a,
        second_score: result.score_b,
        calculated_result: result.result,
        scoring_profile_version: result.profile_version,
        factor_breakdown: {
          factors: result.factors,
          coverage: result.coverage,
          thresholds: result.thresholds,
          reason: result.reason,
          descriptive: {
            a: buildDescriptive(firstContent, seasonA, omdbA),
            b: buildDescriptive(secondContent, seasonB, omdbB)
          },
          attribution
        },
        scoring_weights: scoringWeights,
        user_choice: null
      })
      .select('*')
      .single()

    if (error) throw error

    return {
      comparison: data,
      items: [
        formatResultItem(firstContent, seasonA),
        formatResultItem(secondContent, seasonB)
      ],
      deduplicated: false
    }
  }

  return {
    createComparison(supabase, userId, payload, deps = {}) {
      return withUserLock(userId, () => executeCore(supabase, userId, payload, deps))
    },

    runByTmdb(supabase, userId, payload, deps = {}) {
      return withUserLock(userId, async () => {
        const cache = deps.cache || serviceDefaults.cache || contentCacheService

        if (payload.comparison_type === 'season_vs_season') {
          const seriesRes = await cache.getDetails('tv', payload.first.tmdb_id)
          const series = seriesRes?.data
          if (!series?.id) {
            throw new HttpError(503, 'Series metadata could not be saved right now.', 'ContentNotPersisted')
          }
          const seasons = Array.isArray(series.seasons) ? series.seasons : []
          const sA = seasons.find((s) => Number(s.season_number) === payload.first_season_number)
          const sB = seasons.find((s) => Number(s.season_number) === payload.second_season_number)
          if (!sA || !sB) {
            throw notFoundError('One or both selected seasons were not found for this TV series.')
          }
          if (!sA.id || !sB.id) {
            throw new HttpError(503, 'Season metadata could not be saved right now.', 'ContentNotPersisted')
          }
          return executeCore(
            supabase,
            userId,
            {
              comparison_type: 'season_vs_season',
              content_type: 'tv',
              first_content_id: series.id,
              second_content_id: series.id,
              first_season_id: sA.id,
              second_season_id: sB.id
            },
            deps
          )
        }

        const [firstRes, secondRes] = await Promise.all([
          cache.getDetails(payload.first.content_type, payload.first.tmdb_id),
          cache.getDetails(payload.second.content_type, payload.second.tmdb_id)
        ])
        const firstDto = firstRes?.data
        const secondDto = secondRes?.data
        if (!firstDto?.id || !secondDto?.id) {
          throw new HttpError(503, 'Content metadata could not be saved right now.', 'ContentNotPersisted')
        }

        return executeCore(
          supabase,
          userId,
          {
            comparison_type: payload.comparison_type,
            content_type: payload.first.content_type,
            first_content_id: firstDto.id,
            second_content_id: secondDto.id,
            first_season_id: null,
            second_season_id: null
          },
          deps
        )
      })
    },

    async updatePersonalChoice(supabase, userId, comparisonId, choice) {
      const { data, error } = await supabase
        .from('comparisons')
        .update({ user_choice: choice })
        .eq('id', comparisonId)
        .eq('user_id', userId)
        .select('*')
        .maybeSingle()

      if (error) throw error
      if (!data) throw notFoundError('Comparison not found.')
      return data
    },

    clearCaches() {
      episodeCache.clear()
      episodeInflight.clear()
      inFlightUsers.clear()
    }
  }
}

export const comparisonService = createComparisonService()
