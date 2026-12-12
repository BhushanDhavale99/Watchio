import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { ComparisonResults } from '@/components/comparison/ComparisonResults'

function makeResult({
  calculatedResult = 'a_wins',
  scoreA = 85.4,
  scoreB = 73.1,
  factors = [],
  descriptive = { a: {}, b: {} },
  attribution = ['Ratings data: TMDB.', 'IMDb, Metacritic and Rotten Tomatoes ratings via OMDb.'],
  coverage = { available_weight: 80, total_weight: 100, percent: 80 },
  reason = null,
  mode = 'movie_vs_movie'
} = {}) {
  return {
    comparison: {
      id: 'cmp-direct-1',
      comparison_type: mode,
      calculated_result: calculatedResult,
      first_score: scoreA,
      second_score: scoreB,
      scoring_profile_version: mode === 'season_vs_season' ? 'season_v1' : mode === 'tv_vs_tv' ? 'tv_v1' : 'movie_v1',
      user_choice: null,
      factor_breakdown: {
        coverage,
        thresholds: { min_coverage_percent: 40, tie_points: 1 },
        reason,
        attribution,
        descriptive,
        factors
      }
    },
    items: [
      { title: 'Contender One', year: 2020, contentType: 'Movie', posterPath: '/a.jpg', tmdbId: 101 },
      { title: 'Contender Two', year: 2021, contentType: 'Movie', posterPath: '/b.jpg', tmdbId: 102 }
    ]
  }
}

function renderResults(result) {
  return render(
    <ComparisonResults
      result={result}
      onPersonalChoice={vi.fn()}
      onReplay={vi.fn()}
      onNewComparison={vi.fn()}
    />
  )
}

describe('ComparisonResults cleanup & accuracy', () => {
  afterEach(() => cleanup())

  it('renders valid available factors without redundant Available badge and uses concise explanation', () => {
    renderResults(
      makeResult({
        factors: [
          {
            id: 'audience_tmdb',
            name: 'Audience rating (TMDB)',
            source: 'TMDB',
            weight: 40,
            status: 'available',
            score_a: 8.4,
            score_b: 7.2,
            detail_a: { raw: 8.5, adjusted: 8.4, votes: 25000 },
            detail_b: { raw: 7.2, adjusted: 7.2, votes: 14000 }
          },
          {
            id: 'critics_metascore',
            name: 'Critical reception (Metacritic)',
            source: 'Metacritic via OMDb',
            weight: 20,
            status: 'excluded',
            score_a: null,
            score_b: null,
            reason: 'Item B: No rating available'
          }
        ]
      })
    )

    expect(screen.getByText('Audience rating (TMDB)')).toBeTruthy()
    expect(screen.getByText('Source: TMDB')).toBeTruthy()
    expect(screen.getByText('50% effective (base 40%)')).toBeTruthy()
    expect(screen.getByText(/adj\. 8\.4\/10 · 25,000 votes/)).toBeTruthy()
    expect(screen.getByText(/8\.5 \/ 10 \(8\.40 pts\)/)).toBeTruthy()
    expect(screen.getByText(/Scores use only reliable data available for both titles\. Effective weights are adjusted accordingly\./)).toBeTruthy()

    // No redundant Available badge or excluded/missing factor explanations
    expect(screen.queryByText('Available')).toBeNull()
    expect(screen.queryByText('Excluded')).toBeNull()
    expect(screen.queryByText('Not Scorable')).toBeNull()
    expect(screen.queryByText('Critical reception (Metacritic)')).toBeNull()
    expect(screen.queryByText(/Missing factors/i)).toBeNull()
    expect(screen.queryByText(/unavailable sources/i)).toBeNull()
  })

  it('hides factors with status available when score_a or score_b is null, undefined, or malformed', () => {
    renderResults(
      makeResult({
        factors: [
          {
            id: 'audience_tmdb',
            name: 'Audience rating (TMDB)',
            source: 'TMDB',
            weight: 40,
            status: 'available',
            score_a: 8.1,
            score_b: 7.4,
            detail_a: { raw: 8.1, votes: 1000 },
            detail_b: { raw: 7.4, votes: 900 }
          },
          {
            id: 'audience_imdb',
            name: 'Audience rating (IMDb)',
            source: 'IMDb via OMDb',
            weight: 20,
            status: 'available',
            score_a: null,
            score_b: 7.5
          },
          {
            id: 'critics_rotten_tomatoes',
            name: 'Critical reception (Rotten Tomatoes)',
            source: 'Rotten Tomatoes via OMDb',
            weight: 20,
            status: 'available',
            score_a: 8.0,
            score_b: undefined
          },
          {
            id: 'critics_metascore',
            name: 'Critical reception (Metacritic)',
            source: 'Metacritic via OMDb',
            weight: 20,
            status: 'available',
            score_a: '8.0',
            score_b: Infinity
          }
        ]
      })
    )

    expect(screen.getByText('Audience rating (TMDB)')).toBeTruthy()
    expect(screen.queryByText('Audience rating (IMDb)')).toBeNull()
    expect(screen.queryByText('Critical reception (Rotten Tomatoes)')).toBeNull()
    expect(screen.queryByText('Critical reception (Metacritic)')).toBeNull()
    expect(screen.getByText('Sources used: TMDB.')).toBeTruthy()
    expect(screen.queryByText(/OMDb/)).toBeNull()
  })

  it('hides factors with status available when score_a or score_b is NaN', () => {
    renderResults(
      makeResult({
        factors: [
          {
            id: 'audience_tmdb',
            name: 'Audience rating (TMDB)',
            source: 'TMDB',
            weight: 50,
            status: 'available',
            score_a: Number.NaN,
            score_b: 7.8
          },
          {
            id: 'audience_imdb',
            name: 'Audience rating (IMDb)',
            source: 'IMDb via OMDb',
            weight: 30,
            status: 'available',
            score_a: 8.2,
            score_b: Number.NaN
          },
          {
            id: 'critics_metascore',
            name: 'Critical reception (Metacritic)',
            source: 'Metacritic via OMDb',
            weight: 20,
            status: 'available',
            score_a: 7.9,
            score_b: 7.1,
            detail_a: { raw: 79 },
            detail_b: { raw: 71 }
          }
        ]
      })
    )

    expect(screen.queryByText('Audience rating (TMDB)')).toBeNull()
    expect(screen.queryByText('Audience rating (IMDb)')).toBeNull()
    expect(screen.getByText('Critical reception (Metacritic)')).toBeTruthy()
    expect(screen.queryByText(/TMDB/)).toBeNull()
    expect(screen.getByText('Sources used: Metacritic via OMDb.')).toBeTruthy()
  })

  it('shows empty-state message and omits all source attribution when all factors are invalid', () => {
    renderResults(
      makeResult({
        calculatedResult: 'insufficient_data',
        scoreA: null,
        scoreB: null,
        coverage: { available_weight: 0, total_weight: 100, percent: 0 },
        reason: 'Only 0% of the scoring weight has reliable data for both titles.',
        factors: [
          {
            id: 'audience_tmdb',
            name: 'Audience rating (TMDB)',
            source: 'TMDB',
            weight: 40,
            status: 'available',
            score_a: null,
            score_b: 7.0
          },
          {
            id: 'critics_metascore',
            name: 'Critical reception (Metacritic)',
            source: 'Metacritic via OMDb',
            weight: 20,
            status: 'available',
            score_a: Number.NaN,
            score_b: 6.5
          },
          {
            id: 'awards',
            name: 'Awards / recognition',
            source: null,
            weight: 0,
            status: 'not_scorable',
            score_a: null,
            score_b: null
          }
        ]
      })
    )

    expect(screen.getByText('No scoring factors have reliable data for both titles.')).toBeTruthy()
    expect(screen.queryByText('Audience rating (TMDB)')).toBeNull()
    expect(screen.queryByText('Critical reception (Metacritic)')).toBeNull()
    expect(screen.queryByText(/Sources used:/i)).toBeNull()
    expect(screen.queryByText(/TMDB/)).toBeNull()
    expect(screen.queryByText(/OMDb/)).toBeNull()
  })

  it('derives accurate source attribution from available factors only, never attributing excluded-only sources', () => {
    // Stored breakdown.attribution misleadingly claims TMDB + OMDb, while only OMDb IMDb actually contributed
    renderResults(
      makeResult({
        attribution: ['Ratings data: TMDB.', 'IMDb, Metacritic and Rotten Tomatoes ratings via OMDb.'],
        factors: [
          {
            id: 'audience_tmdb',
            name: 'Audience rating (TMDB)',
            source: 'TMDB',
            weight: 40,
            status: 'excluded',
            score_a: null,
            score_b: null
          },
          {
            id: 'audience_imdb',
            name: 'Audience rating (IMDb)',
            source: 'IMDb via OMDb',
            weight: 20,
            status: 'available',
            score_a: 8.6,
            score_b: 7.9,
            detail_a: { raw: 8.6, votes: 120000 },
            detail_b: { raw: 7.9, votes: 95000 }
          },
          {
            id: 'critics_metascore',
            name: 'Critical reception (Metacritic)',
            source: 'Metacritic via OMDb',
            weight: 20,
            status: 'excluded',
            score_a: null,
            score_b: null
          }
        ]
      })
    )

    expect(screen.getByText('Sources used: IMDb via OMDb.')).toBeTruthy()
    expect(screen.queryByText(/TMDB/)).toBeNull()
    expect(screen.queryByText(/Metacritic/)).toBeNull()
  })

  it('deduplicates repeated source labels and provider suffixes in attribution', () => {
    renderResults(
      makeResult({
        mode: 'tv_vs_tv',
        factors: [
          {
            id: 'season_rating',
            name: 'Season rating (TMDB)',
            source: 'TMDB',
            weight: 40,
            status: 'available',
            score_a: 8.8,
            score_b: 8.2
          },
          {
            id: 'episode_average',
            name: 'Episode rating average (TMDB)',
            source: 'TMDB',
            weight: 60,
            status: 'available',
            score_a: 8.9,
            score_b: 8.3
          },
          {
            id: 'audience_imdb',
            name: 'Audience rating (IMDb)',
            source: 'IMDb via OMDb',
            weight: 30,
            status: 'available',
            score_a: 9.1,
            score_b: 8.5
          },
          {
            id: 'critics_metascore',
            name: 'Critical reception (Metacritic)',
            source: 'Metacritic via OMDb',
            weight: 20,
            status: 'available',
            score_a: 8.5,
            score_b: 7.7
          }
        ]
      })
    )

    const line = screen.getByText(/^Sources used:/).textContent
    expect(line).toBe('Sources used: TMDB; IMDb and Metacritic via OMDb.')
    expect(line.match(/TMDB/g)).toHaveLength(1)
    expect(line.match(/OMDb/g)).toHaveLength(1)
  })

  it('validates descriptive metadata: rejects negative numbers and preserves valid zero counts when both contenders have values', () => {
    renderResults(
      makeResult({
        descriptive: {
          a: {
            release_year: 2020,
            runtime: 120,
            seasons_count: 0,
            episodes_count: 0,
            genres_count: 0,
            popularity: 0,
            awards: 'N/A'
          },
          b: {
            release_year: 2021,
            runtime: -10,
            seasons_count: 0,
            episodes_count: -4,
            genres_count: 0,
            popularity: 0,
            awards: 'Won 1 Oscar'
          }
        },
        factors: [
          {
            id: 'audience_tmdb',
            name: 'Audience rating (TMDB)',
            source: 'TMDB',
            weight: 40,
            status: 'available',
            score_a: 8.0,
            score_b: 7.5
          }
        ]
      })
    )

    // Both valid (>0 release_year, valid >=0 counts/popularity including 0) are shown
    expect(screen.getByText('Release Year')).toBeTruthy()
    expect(screen.getByText('Seasons')).toBeTruthy()
    expect(screen.getByText('Genres')).toBeTruthy()
    expect(screen.getByText('TMDB Popularity')).toBeTruthy()
    expect(screen.getAllByText('0.0')).toHaveLength(2)

    // Negative / invalid rows or one-sided valid values are hidden
    expect(screen.queryByText('Runtime')).toBeNull()
    expect(screen.queryByText('Episodes')).toBeNull()
    expect(screen.queryByText('Awards & Nominations')).toBeNull()
    expect(screen.queryByText('—')).toBeNull()
  })
})
