/**
 * Centralized scoring configuration (the ONLY place weights and thresholds live).
 * Profiles are versioned; a stored comparison keeps the version it was scored with.
 *
 * Scored factors (weight > 0) only exist where a real, structured data source exists.
 * Craft categories with no public structured source are listed with weight 0 and are
 * always reported as "not_scorable" (never scored, never faked).
 */
export const SCORING_THRESHOLDS = Object.freeze({
  MIN_COVERAGE_PERCENT: 40, // scored weight that must be available for BOTH items
  TIE_POINTS: 1.0 // |scoreA - scoreB| <= 1.0 (out of 100) is a tie
})

/** Confidence-adjusted rating: (v*R + m*C) / (v + m). Documented in PROJECT_PROGRESS.md. */
export const RATING_PRIOR = Object.freeze({ mean: 6.5 })

const NOT_SCORABLE_REASON = 'No reliable structured public data source is available for this category.'

const craft = (id, name) => ({ id, name, weight: 0, kind: 'not_scorable', reason: NOT_SCORABLE_REASON })

const MOVIE_FACTORS = [
  { id: 'audience_tmdb', name: 'Audience rating (TMDB)', weight: 40, kind: 'tmdb_rating', minVotes: 10, priorWeight: 500, source: 'TMDB' },
  { id: 'audience_imdb', name: 'Audience rating (IMDb)', weight: 20, kind: 'imdb_rating', minVotes: 100, priorWeight: 1000, source: 'IMDb via OMDb' },
  { id: 'critics_metascore', name: 'Critical reception (Metacritic)', weight: 20, kind: 'metascore', source: 'Metacritic via OMDb' },
  { id: 'critics_rotten_tomatoes', name: 'Critical reception (Rotten Tomatoes)', weight: 20, kind: 'rt_critics', source: 'Rotten Tomatoes via OMDb' },
  craft('story_screenplay', 'Story / screenplay'),
  craft('acting', 'Acting'),
  craft('direction', 'Direction'),
  craft('cinematography', 'Cinematography'),
  craft('music_sound', 'Music / sound'),
  craft('awards', 'Awards / recognition')
]

const TV_FACTORS = [
  { id: 'audience_tmdb', name: 'Audience rating (TMDB)', weight: 50, kind: 'tmdb_rating', minVotes: 10, priorWeight: 200, source: 'TMDB' },
  { id: 'audience_imdb', name: 'Audience rating (IMDb)', weight: 30, kind: 'imdb_rating', minVotes: 100, priorWeight: 500, source: 'IMDb via OMDb' },
  { id: 'critics_metascore', name: 'Critical reception (Metacritic)', weight: 20, kind: 'metascore', source: 'Metacritic via OMDb' },
  craft('series_craft', 'Writing, acting and production quality'),
  craft('awards', 'Awards / recognition')
]

const SEASON_FACTORS = [
  { id: 'season_rating', name: 'Season rating (TMDB)', weight: 40, kind: 'season_rating', source: 'TMDB' },
  { id: 'episode_average', name: 'Episode rating average (TMDB)', weight: 60, kind: 'episode_average', minRatedEpisodes: 3, minEpisodeVotes: 3, minCoverage: 0.6, source: 'TMDB' },
  craft('critics', 'Critical reception'),
  craft('awards', 'Awards / recognition')
]

export const SCORING_PROFILES = Object.freeze({
  movie_vs_movie: Object.freeze({ version: 'movie_v1', comparisonType: 'movie_vs_movie', factors: Object.freeze(MOVIE_FACTORS) }),
  tv_vs_tv: Object.freeze({ version: 'tv_v1', comparisonType: 'tv_vs_tv', factors: Object.freeze(TV_FACTORS) }),
  season_vs_season: Object.freeze({ version: 'season_v1', comparisonType: 'season_vs_season', factors: Object.freeze(SEASON_FACTORS) })
})

export function totalScoredWeight(profile) {
  return profile.factors.reduce((sum, f) => sum + (f.weight > 0 ? f.weight : 0), 0)
}

/** Throws if a profile is malformed. Called once at module load and from tests. */
export function assertValidProfile(profile) {
  const ids = new Set()
  for (const f of profile.factors) {
    if (!f.id || ids.has(f.id)) throw new Error(`Invalid scoring profile ${profile.version}: duplicate or missing factor id.`)
    ids.add(f.id)
    if (!Number.isFinite(f.weight) || f.weight < 0) throw new Error(`Invalid weight for ${f.id}.`)
    if (f.weight === 0 && f.kind !== 'not_scorable') throw new Error(`${f.id}: zero weight requires kind 'not_scorable'.`)
    if (f.weight > 0 && f.kind === 'not_scorable') throw new Error(`${f.id}: not_scorable factors must have weight 0.`)
  }
  if (totalScoredWeight(profile) !== 100) throw new Error(`Scored weights of ${profile.version} must total 100.`)
  return true
}

Object.values(SCORING_PROFILES).forEach(assertValidProfile)
