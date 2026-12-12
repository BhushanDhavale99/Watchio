import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { SCORING_PROFILES, SCORING_THRESHOLDS, assertValidProfile, totalScoredWeight } from '../services/comparison/profiles.js'
import { computeFactor, confidenceAdjustedRating, scoreComparison } from '../services/comparison/scoring.js'
import { parseOmdbRatings, summarizeEpisodes } from '../services/comparison/ratingsSource.js'
import { buildComparisonSignals } from '../services/comparison/signals.js'

const movie = SCORING_PROFILES.movie_vs_movie
const tv = SCORING_PROFILES.tv_vs_tv
const season = SCORING_PROFILES.season_vs_season
const tmdbOnly = (rating, votes) => ({ tmdb: { rating, votes } })
const full = (tm, im, ms, rt) => ({ tmdb: { rating: tm, votes: 50000 }, imdb: { rating: im, votes: 500000 }, metascore: ms, rtCritics: rt })

describe('profiles', () => {
  it('versions, scored weights total 100, craft categories are weight 0 and not_scorable', () => {
    assert.deepEqual([movie.version, tv.version, season.version], ['movie_v1', 'tv_v1', 'season_v1'])
    for (const p of Object.values(SCORING_PROFILES)) {
      assert.equal(totalScoredWeight(p), 100)
      assert.equal(assertValidProfile(p), true)
      for (const f of p.factors.filter((x) => x.weight === 0)) assert.equal(f.kind, 'not_scorable')
    }
    assert.deepEqual(movie.factors.filter((f) => f.weight > 0).map((f) => f.weight), [40, 20, 20, 20])
    assert.deepEqual(tv.factors.filter((f) => f.weight > 0).map((f) => f.weight), [50, 30, 20])
    assert.deepEqual(season.factors.filter((f) => f.weight > 0).map((f) => f.weight), [40, 60])
    assert.equal(SCORING_THRESHOLDS.MIN_COVERAGE_PERCENT, 40)
    assert.equal(SCORING_THRESHOLDS.TIE_POINTS, 1)
  })
  it('rejects malformed profiles (invalid weights, bad totals, duplicates)', () => {
    const f = (o) => ({ id: 'x', name: 'x', weight: 100, kind: 'metascore', ...o })
    assert.throws(() => assertValidProfile({ version: 'bad', factors: [f({ weight: 90 })] }), /total 100/)
    assert.throws(() => assertValidProfile({ version: 'bad', factors: [f({ weight: -5 })] }), /Invalid weight/)
    assert.throws(() => assertValidProfile({ version: 'bad', factors: [f({ weight: NaN })] }), /Invalid weight/)
    assert.throws(() => assertValidProfile({ version: 'bad', factors: [f({ weight: 50 }), f({ weight: 50 })] }), /duplicate/)
    assert.throws(() => assertValidProfile({ version: 'bad', factors: [f({ weight: 0 }), f({ id: 'y' })] }), /not_scorable/)
  })
})

describe('confidence-adjusted rating', () => {
  it('shrinks low-vote ratings toward the prior and leaves high-vote ratings nearly unchanged', () => {
    assert.equal(confidenceAdjustedRating(10, 0, 500), 6.5)
    assert.ok(Math.abs(confidenceAdjustedRating(8, 500, 500) - 7.25) < 1e-9)
    assert.ok(confidenceAdjustedRating(8, 1_000_000, 500) > 7.99)
    assert.equal(confidenceAdjustedRating(11, 100, 500), null)
    assert.equal(confidenceAdjustedRating(NaN, 100, 500), null)
    assert.equal(confidenceAdjustedRating(8, -1, 500), null)
  })
})

describe('computeFactor', () => {
  const tmdbFactor = movie.factors.find((f) => f.id === 'audience_tmdb')
  it('requires a valid rating and enough votes; never turns missing into zero', () => {
    assert.equal(computeFactor(tmdbFactor, {}).reason, 'missing_rating')
    assert.equal(computeFactor(tmdbFactor, tmdbOnly(8, 3)).reason, 'too_few_votes')
    assert.equal(computeFactor(tmdbFactor, tmdbOnly(11, 5000)).available, false)
    assert.equal(computeFactor(tmdbFactor, tmdbOnly(-1, 5000)).available, false)
    assert.equal(computeFactor(tmdbFactor, tmdbOnly(NaN, 5000)).available, false)
    assert.equal(computeFactor(tmdbFactor, tmdbOnly(0, 5000)).available, true) // a real 0.0 with many votes is a real score
  })
  it('season rating of 0 is "no rating yet" (unavailable), episode average needs coverage', () => {
    const sf = season.factors.find((f) => f.id === 'season_rating')
    const ef = season.factors.find((f) => f.id === 'episode_average')
    assert.equal(computeFactor(sf, { season: { rating: 0 } }).available, false)
    assert.equal(computeFactor(sf, { season: { rating: 8.2 } }).score, 8.2)
    assert.equal(computeFactor(ef, { episodes: { ratedCount: 2, airedCount: 2, mean: 8 } }).available, false) // < 3 rated
    assert.equal(computeFactor(ef, { episodes: { ratedCount: 4, airedCount: 10, mean: 8 } }).available, false) // 40% coverage < 60%
    assert.equal(computeFactor(ef, { episodes: { ratedCount: 6, airedCount: 10, mean: 8 } }).score, 8)
  })
})

describe('scoreComparison', () => {
  it('scores normally with all four movie factors and keeps scores within 0..100', () => {
    const r = scoreComparison(movie, full(8.5, 8.7, 90, 95), full(6.0, 6.1, 55, 50))
    assert.equal(r.result, 'a_wins')
    assert.equal(r.coverage.percent, 100)
    assert.ok(r.score_a > r.score_b && r.score_a <= 100 && r.score_b >= 0)
    assert.equal(r.profile_version, 'movie_v1')
    assert.equal(r.factors.filter((f) => f.status === 'available').length, 4)
    assert.equal(r.factors.filter((f) => f.status === 'not_scorable').length, 6)
  })
  it('excludes a factor missing for EITHER item from BOTH and renormalizes', () => {
    const a = full(8, 8, 80, 80)
    const b = { tmdb: { rating: 7, votes: 50000 }, imdb: { rating: 7, votes: 500000 }, rtCritics: 70 } // no Metascore for B
    const r = scoreComparison(movie, a, b)
    const meta = r.factors.find((f) => f.id === 'critics_metascore')
    assert.equal(meta.status, 'excluded')
    assert.equal(meta.score_a, null) // A's metascore is NOT used either
    assert.equal(r.coverage.available_weight, 80)
    const manualA = (confAdj(8, 50000, 500) * 40 + confAdj(8, 500000, 1000) * 20 + 8 * 20) / 80 * 10
    assert.ok(Math.abs(r.score_a - Math.round(manualA * 100) / 100) < 0.011)
  })
  it('returns insufficient_data (null scores, no winner) below the minimum coverage', () => {
    const r = scoreComparison(movie, tmdbOnly(8, 9000), tmdbOnly(7, 9000)) // 40% -> exactly the minimum -> allowed
    assert.equal(r.coverage.percent, 40)
    assert.notEqual(r.result, 'insufficient_data')
    const low = scoreComparison(movie, { metascore: 80 }, { metascore: 60 }) // 20%
    assert.equal(low.result, 'insufficient_data')
    assert.equal(low.score_a, null)
    assert.equal(low.score_b, null)
    assert.match(low.reason, /20%/)
    const none = scoreComparison(movie, {}, {})
    assert.equal(none.result, 'insufficient_data')
    assert.equal(none.coverage.percent, 0)
  })
  it('missing data never becomes zero and never helps one side', () => {
    const withMeta = scoreComparison(movie, full(8, 8, 90, 90), full(8, 8, 90, 90))
    assert.equal(withMeta.result, 'tie')
    const oneSided = scoreComparison(movie, { ...full(8, 8, 90, 90) }, { tmdb: full(8, 8, 0, 0).tmdb, imdb: full(8, 8, 0, 0).imdb })
    assert.equal(oneSided.factors.find((f) => f.id === 'critics_rotten_tomatoes').status, 'excluded')
    assert.equal(oneSided.result, 'tie') // identical on the remaining shared factors
  })
  it('tie threshold: <= 1.0 point is a tie, > 1.0 is a win', () => {
    const pf = { version: 'edge', comparisonType: 'movie_vs_movie', factors: [{ id: 'm', name: 'M', weight: 100, kind: 'metascore', source: 't' }] }
    assert.equal(scoreComparison(pf, { metascore: 80 }, { metascore: 79 }).result, 'tie') // diff 1.0
    assert.equal(scoreComparison(pf, { metascore: 80 }, { metascore: 78 }).result, 'a_wins') // diff 2.0
    assert.equal(scoreComparison(pf, { metascore: 70 }, { metascore: 73 }).result, 'b_wins')
    assert.equal(scoreComparison(pf, { metascore: 80 }, { metascore: 80 }).result, 'tie')
  })
  it('identical inputs give identical scores and the result is deterministic', () => {
    const a = full(7.7, 7.9, 71, 80)
    const r1 = scoreComparison(movie, a, a)
    const r2 = scoreComparison(movie, structuredClone(a), structuredClone(a))
    assert.equal(r1.score_a, r1.score_b)
    assert.equal(r1.result, 'tie')
    assert.deepEqual(r1, r2)
  })
  it('TV and season profiles work with their own factors', () => {
    const t = scoreComparison(tv, { tmdb: { rating: 8.8, votes: 20000 }, imdb: { rating: 9.0, votes: 900000 } }, { tmdb: { rating: 7.0, votes: 20000 } })
    assert.equal(t.profile_version, 'tv_v1')
    assert.equal(t.coverage.percent, 50) // IMDb excluded for both; only TMDB counts
    assert.equal(t.result, 'a_wins')
    const s = scoreComparison(season, { season: { rating: 8.9 }, episodes: { ratedCount: 8, airedCount: 8, mean: 8.7 } }, { season: { rating: 7.1 }, episodes: { ratedCount: 8, airedCount: 8, mean: 7.0 } })
    assert.equal(s.profile_version, 'season_v1')
    assert.equal(s.result, 'a_wins')
    const sLow = scoreComparison(season, { season: { rating: 0 } }, { season: { rating: 0 } })
    assert.equal(sLow.result, 'insufficient_data')
  })
})

describe('ratingsSource', () => {
  it('parses OMDb responses, treating N/A and malformed data as missing', () => {
    const ok = parseOmdbRatings({ Response: 'True', imdbRating: '8.8', imdbVotes: '2,100,345', Metascore: '73', Awards: 'Won 4 Oscars. 100 wins.', Ratings: [{ Source: 'Rotten Tomatoes', Value: '87%' }] })
    assert.deepEqual(ok, { imdb: { rating: 8.8, votes: 2100345 }, metascore: 73, rtCritics: 87, awardsText: 'Won 4 Oscars. 100 wins.' })
    const na = parseOmdbRatings({ Response: 'True', imdbRating: 'N/A', imdbVotes: 'N/A', Metascore: 'N/A', Awards: 'N/A', Ratings: [] })
    assert.deepEqual(na, { imdb: null, metascore: null, rtCritics: null, awardsText: null })
    for (const bad of [null, undefined, 'x', { Response: 'False', Error: 'Movie not found!' }, { imdbRating: '99' }]) {
      assert.equal(parseOmdbRatings(bad).imdb, null)
    }
  })
  it('summarizes episodes without leaking per-episode data', () => {
    const eps = [
      { air_date: '2020-01-01', vote_average: 8, vote_count: 10 },
      { air_date: '2020-01-08', vote_average: 9, vote_count: 12 },
      { air_date: '2020-01-15', vote_average: 0, vote_count: 0 },
      { air_date: '2999-01-01', vote_average: 9, vote_count: 99 }
    ]
    const s = summarizeEpisodes(eps, { today: '2026-12-06' })
    assert.deepEqual(s, { airedCount: 3, ratedCount: 2, mean: 8.5 })
    assert.deepEqual(summarizeEpisodes(null), { airedCount: 0, ratedCount: 0, mean: null })
  })
})

describe('comparison signals', () => {
  it('interest for both titles (deduplicated), preference only for an explicit a/b choice, ties and nulls give none', () => {
    const rows = [
      { first_content_id: 'x', second_content_id: 'y', user_choice: null, calculated_result: 'a_wins' },
      { first_content_id: 'x', second_content_id: 'y', user_choice: 'b' },
      { first_content_id: 'x', second_content_id: 'y', user_choice: 'b' },
      { first_content_id: 'p', second_content_id: 'q', user_choice: 'tie' },
      { first_content_id: 's', second_content_id: 's', user_choice: 'a' }
    ]
    const sig = buildComparisonSignals(rows)
    assert.deepEqual(sig.interestContentIds.sort(), ['p', 'q', 's', 'x', 'y'])
    assert.deepEqual(sig.preferredContentIds.sort(), ['s', 'y'])
    assert.deepEqual(buildComparisonSignals(null), { interestContentIds: [], preferredContentIds: [] })
  })
})

function confAdj(r, v, m) { return (v * r + m * 6.5) / (v + m) }
