import { RATING_PRIOR, SCORING_THRESHOLDS, assertValidProfile, totalScoredWeight } from './profiles.js'

const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100
const inRange = (v, lo, hi) => isNum(v) && v >= lo && v <= hi

/** (v*R + m*C) / (v + m): shrinks ratings with few votes toward the prior mean. Result stays in 0..10. */
export function confidenceAdjustedRating(rating, votes, priorWeight, priorMean = RATING_PRIOR.mean) {
  if (!inRange(rating, 0, 10) || !isNum(votes) || votes < 0 || !isNum(priorWeight) || priorWeight < 0) return null
  const denom = votes + priorWeight
  if (denom === 0) return null
  return (votes * rating + priorWeight * priorMean) / denom
}

const unavailable = (reason) => ({ available: false, reason })
const available = (score, detail) => ({ available: true, score, detail })

/**
 * Computes one factor for ONE item. `source` shape (every part optional):
 * { tmdb:{rating,votes}, imdb:{rating,votes}, metascore, rtCritics, season:{rating}, episodes:{ratedCount,airedCount,mean} }
 */
export function computeFactor(factor, source = {}) {
  switch (factor.kind) {
    case 'tmdb_rating': {
      const { rating, votes } = source.tmdb || {}
      if (!inRange(rating, 0, 10)) return unavailable('missing_rating')
      if (!isNum(votes) || votes < factor.minVotes) return unavailable('too_few_votes')
      const score = confidenceAdjustedRating(rating, votes, factor.priorWeight)
      return available(score, { raw: rating, votes, adjusted: round2(score) })
    }
    case 'imdb_rating': {
      const { rating, votes } = source.imdb || {}
      if (!inRange(rating, 0, 10)) return unavailable('missing_rating')
      if (!isNum(votes) || votes < factor.minVotes) return unavailable('too_few_votes')
      const score = confidenceAdjustedRating(rating, votes, factor.priorWeight)
      return available(score, { raw: rating, votes, adjusted: round2(score) })
    }
    case 'metascore':
      return inRange(source.metascore, 0, 100) ? available(source.metascore / 10, { raw: source.metascore }) : unavailable('missing_rating')
    case 'rt_critics':
      return inRange(source.rtCritics, 0, 100) ? available(source.rtCritics / 10, { raw: source.rtCritics }) : unavailable('missing_rating')
    case 'season_rating': {
      const rating = source.season?.rating
      // TMDB reports 0 for "no rating yet": that is missing data, never a real zero.
      return inRange(rating, 0, 10) && rating > 0 ? available(rating, { raw: rating }) : unavailable('missing_rating')
    }
    case 'episode_average': {
      const { ratedCount, airedCount, mean } = source.episodes || {}
      if (!inRange(mean, 0, 10) || !isNum(ratedCount) || !isNum(airedCount) || airedCount <= 0) return unavailable('insufficient_episode_data')
      if (ratedCount < factor.minRatedEpisodes || ratedCount / airedCount < factor.minCoverage) return unavailable('insufficient_episode_data')
      return available(mean, { raw: round2(mean), rated_episodes: ratedCount, aired_episodes: airedCount })
    }
    default:
      return unavailable('unsupported_factor')
  }
}

const REASON_TEXT = {
  missing_rating: 'No rating available',
  too_few_votes: 'Too few votes to be reliable',
  insufficient_episode_data: 'Not enough rated episodes',
  unsupported_factor: 'Unsupported factor'
}

/**
 * Scores two items with one profile. Pure and deterministic.
 * A factor missing for EITHER item is excluded for BOTH, then remaining weights are renormalized.
 * result is exactly one of: a_wins | b_wins | tie | insufficient_data
 */
export function scoreComparison(profile, sourceA, sourceB, thresholds = SCORING_THRESHOLDS) {
  assertValidProfile(profile)
  const totalWeight = totalScoredWeight(profile)
  const factors = []
  let availableWeight = 0
  let sumA = 0
  let sumB = 0

  for (const f of profile.factors) {
    const base = { id: f.id, name: f.name, weight: f.weight, source: f.source ?? null }
    if (f.kind === 'not_scorable') {
      factors.push({ ...base, status: 'not_scorable', score_a: null, score_b: null, reason: f.reason })
      continue
    }
    const a = computeFactor(f, sourceA)
    const b = computeFactor(f, sourceB)
    if (!a.available || !b.available) {
      factors.push({
        ...base,
        status: 'excluded',
        score_a: null,
        score_b: null,
        reason: [!a.available && `Item A: ${REASON_TEXT[a.reason]}`, !b.available && `Item B: ${REASON_TEXT[b.reason]}`].filter(Boolean).join('; ')
      })
      continue
    }
    availableWeight += f.weight
    sumA += a.score * f.weight
    sumB += b.score * f.weight
    factors.push({ ...base, status: 'available', score_a: round2(a.score), score_b: round2(b.score), detail_a: a.detail, detail_b: b.detail })
  }

  const coveragePercent = round2((availableWeight / totalWeight) * 100)
  const coverage = { available_weight: availableWeight, total_weight: totalWeight, percent: coveragePercent }
  const meta = {
    profile_version: profile.version,
    comparison_type: profile.comparisonType,
    thresholds: { min_coverage_percent: thresholds.MIN_COVERAGE_PERCENT, tie_points: thresholds.TIE_POINTS },
    factors,
    coverage
  }

  if (availableWeight === 0 || coveragePercent + 1e-9 < thresholds.MIN_COVERAGE_PERCENT) {
    return {
      ...meta,
      score_a: null,
      score_b: null,
      result: 'insufficient_data',
      reason: `Only ${coveragePercent}% of the scoring weight has reliable data for both titles (minimum ${thresholds.MIN_COVERAGE_PERCENT}%).`
    }
  }

  const scoreA = round2((sumA / availableWeight) * 10)
  const scoreB = round2((sumB / availableWeight) * 10)
  const diff = round2(Math.abs(scoreA - scoreB))
  const result = diff <= thresholds.TIE_POINTS ? 'tie' : scoreA > scoreB ? 'a_wins' : 'b_wins'
  const reason =
    result === 'tie'
      ? `Scores are within ${thresholds.TIE_POINTS} point(s) of each other.`
      : `${result === 'a_wins' ? 'Item A' : 'Item B'} leads by ${diff} points across ${coveragePercent}% of the scoring weight.`
  return { ...meta, score_a: scoreA, score_b: scoreB, result, reason }
}
