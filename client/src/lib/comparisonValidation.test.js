import { describe, expect, it } from 'vitest'
import {
  buildComparisonRunPayload,
  validateComparisonPair
} from '@/lib/comparisonValidation'

const MOVIE_A = { uid: 'movie:603', id: '603', tmdbId: 603, contentType: 'Movie', title: 'The Matrix' }
const MOVIE_B = { uid: 'movie:604', id: '604', tmdbId: 604, contentType: 'Movie', title: 'The Matrix Reloaded' }
const TV_A = { uid: 'tv:1396', id: '1396', tmdbId: 1396, contentType: 'TV Series', title: 'Breaking Bad' }
const TV_B = { uid: 'tv:60059', id: '60059', tmdbId: 60059, contentType: 'TV Series', title: 'Better Call Saul' }

describe('comparisonValidation', () => {
  it('validates movie-vs-movie pairs and rejects empty, duplicate, and cross-type selections', () => {
    expect(validateComparisonPair({ mode: 'movie-vs-movie', itemA: MOVIE_A, itemB: null })).toEqual({
      valid: false,
      error: 'Select exactly two items to compare.'
    })

    expect(validateComparisonPair({ mode: 'movie-vs-movie', itemA: MOVIE_A, itemB: { ...MOVIE_A } })).toEqual({
      valid: false,
      error: 'You cannot compare an item with itself.'
    })

    expect(validateComparisonPair({ mode: 'movie-vs-movie', itemA: MOVIE_A, itemB: TV_A })).toEqual({
      valid: false,
      error: 'You can only compare Movies with Movies.'
    })

    expect(validateComparisonPair({ mode: 'movie-vs-movie', itemA: MOVIE_A, itemB: MOVIE_B })).toEqual({
      valid: true,
      error: null
    })

    expect(buildComparisonRunPayload({ mode: 'movie-vs-movie', itemA: MOVIE_A, itemB: MOVIE_B })).toEqual({
      comparison_type: 'movie_vs_movie',
      first: { content_type: 'movie', tmdb_id: 603 },
      second: { content_type: 'movie', tmdb_id: 604 }
    })
  })

  it('validates series-vs-series pairs cleanly', () => {
    expect(validateComparisonPair({ mode: 'series-vs-series', itemA: TV_A, itemB: MOVIE_A })).toEqual({
      valid: false,
      error: 'You can only compare TV Series with TV Series.'
    })

    expect(validateComparisonPair({ mode: 'series-vs-series', itemA: TV_A, itemB: TV_A })).toEqual({
      valid: false,
      error: 'You cannot compare an item with itself.'
    })

    expect(validateComparisonPair({ mode: 'series-vs-series', itemA: TV_A, itemB: TV_B })).toEqual({
      valid: true,
      error: null
    })

    expect(buildComparisonRunPayload({ mode: 'series-vs-series', itemA: TV_A, itemB: TV_B })).toEqual({
      comparison_type: 'tv_vs_tv',
      first: { content_type: 'tv', tmdb_id: 1396 },
      second: { content_type: 'tv', tmdb_id: 60059 }
    })
  })

  it('validates same-series season-vs-season including Season 0 (Specials) and rejects cross-series or duplicates', () => {
    expect(validateComparisonPair({ mode: 'season-vs-season', series: null })).toEqual({
      valid: false,
      error: 'Select a TV Series first, then pick two seasons.'
    })

    expect(
      validateComparisonPair({
        mode: 'season-vs-season',
        series: TV_A,
        seasonA: { seasonNumber: 1, parentTmdbId: 1396 },
        seasonB: { seasonNumber: 1, parentTmdbId: 1396 }
      })
    ).toEqual({
      valid: false,
      error: 'You cannot compare an item with itself.'
    })

    expect(
      validateComparisonPair({
        mode: 'season-vs-season',
        series: TV_A,
        seasonA: { seasonNumber: 1, parentTmdbId: 1396 },
        seasonB: { seasonNumber: 2, parentTmdbId: 60059 }
      })
    ).toEqual({
      valid: false,
      error: 'Both seasons must belong to the same TV Series.'
    })

    const seasonZero = { seasonNumber: 0, title: 'Specials', parentTmdbId: 1396 }
    const seasonFour = { seasonNumber: 4, title: 'Season 4', parentTmdbId: 1396 }
    expect(
      validateComparisonPair({
        mode: 'season-vs-season',
        series: TV_A,
        seasonA: seasonZero,
        seasonB: seasonFour
      })
    ).toEqual({ valid: true, error: null })

    expect(
      buildComparisonRunPayload({
        mode: 'season-vs-season',
        series: TV_A,
        seasonA: seasonZero,
        seasonB: seasonFour
      })
    ).toEqual({
      comparison_type: 'season_vs_season',
      first: { content_type: 'tv', tmdb_id: 1396 },
      second: { content_type: 'tv', tmdb_id: 1396 },
      first_season_number: 0,
      second_season_number: 4
    })
  })
})
