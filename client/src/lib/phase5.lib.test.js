import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { COMPARE_MAX, toggleCompareSelection, parseStoredSelection } from './compareSelection'
import { createStatusStore } from './watchlistStore'
import {
  API_STATUS_TO_UI,
  UI_STATUS_TO_API,
  makeUid,
  formatRuntime,
  mapApiItemToMedia,
  mapDetailsToMedia
} from './mediaMapper'
import { describeApiError } from './apiErrors'

describe('compareSelection', () => {
  const movieA = { uid: 'movie:1', id: '1', contentType: 'Movie', title: 'Matrix' }
  const movieB = { uid: 'movie:2', id: '2', contentType: 'Movie', title: 'Inception' }
  const movieC = { uid: 'movie:3', id: '3', contentType: 'Movie', title: 'Interstellar' }
  const tvSameNumericId = { uid: 'tv:1', id: '1', contentType: 'TV Series', title: 'Breaking Bad' }

  it('adds, removes, replaces at COMPARE_MAX=2, and rejects cross-type selection', () => {
    expect(COMPARE_MAX).toBe(2)

    const r1 = toggleCompareSelection([], movieA)
    expect(r1.result).toBe('added')
    expect(r1.list).toHaveLength(1)

    const cross = toggleCompareSelection(r1.list, tvSameNumericId)
    expect(cross.result).toBe('rejected_type')
    expect(cross.list).toEqual(r1.list)

    const r2 = toggleCompareSelection(r1.list, movieB)
    expect(r2.result).toBe('added')
    expect(r2.list.map((i) => i.uid)).toEqual(['movie:1', 'movie:2'])

    const r3 = toggleCompareSelection(r2.list, movieC)
    expect(r3.result).toBe('replaced')
    expect(r3.list.map((i) => i.uid)).toEqual(['movie:2', 'movie:3'])

    const removed = toggleCompareSelection(r3.list, movieB)
    expect(removed.result).toBe('removed')
    expect(removed.list.map((i) => i.uid)).toEqual(['movie:3'])
  })

  it('validates stored sessionStorage JSON strictly', () => {
    expect(parseStoredSelection('not-json')).toEqual([])
    expect(parseStoredSelection('{"uid":"movie:1"}')).toEqual([])
    expect(
      parseStoredSelection(
        JSON.stringify([
          { uid: 'movie:1', id: '1', contentType: 'Movie', title: 'One' },
          { uid: 'tv:2', id: '2', contentType: 'TV Series', title: 'Two' }
        ])
      )
    ).toEqual([])
    expect(
      parseStoredSelection(
        JSON.stringify([{ uid: 'movie:abc', id: 'abc', contentType: 'Movie', title: 'Bad' }])
      )
    ).toEqual([])
    expect(
      parseStoredSelection(
        JSON.stringify([
          { uid: 'movie:10', id: '10', contentType: 'Movie', title: 'Valid One', year: 2020 },
          { uid: 'movie:11', id: '11', contentType: 'Movie', title: 'Valid Two', year: 2021 },
          { uid: 'movie:12', id: '12', contentType: 'Movie', title: 'Extra' }
        ])
      )
    ).toHaveLength(2)
  })
})

describe('watchlistStore', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('batches items, deduplicates requests, chunks by chunkSize, and drops stale resets', async () => {
    const calls = []
    let resolveDelayed
    const fetchStatuses = vi.fn((chunk) => {
      calls.push(chunk)
      if (calls.length === 1) {
        return Promise.resolve({ 'movie:1': 'completed', 'tv:2': 'plan_to_watch' })
      }
      return new Promise((resolve) => {
        resolveDelayed = resolve
      })
    })
    const onChange = vi.fn()
    const store = createStatusStore({ fetchStatuses, onChange, delayMs: 25, chunkSize: 2 })

    store.ensure([
      { uid: 'movie:1', apiType: 'movie', tmdbId: 1 },
      { uid: 'movie:1', apiType: 'movie', tmdbId: 1 },
      { uid: 'tv:2', apiType: 'tv', tmdbId: 2 },
      { uid: 'movie:3', apiType: 'movie', tmdbId: 3 }
    ])

    await vi.advanceTimersByTimeAsync(25)
    expect(calls).toHaveLength(2)
    expect(store.get('movie:1')).toBe('completed')
    expect(store.get('tv:2')).toBe('plan_to_watch')

    // Known items are not re-fetched; resetting cancels acceptance of delayed batch
    store.ensure([{ uid: 'movie:1', apiType: 'movie', tmdbId: 1 }])
    expect(fetchStatuses).toHaveBeenCalledTimes(2)

    store.reset()
    resolveDelayed({ 'movie:3': 'completed' })
    await Promise.resolve()
    expect(store.get('movie:3')).toBeUndefined()
  })

  it('clears inflight tracking on failed status fetch so future ensure can retry', async () => {
    const fetchStatuses = vi
      .fn()
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValueOnce({ 'movie:9': 'plan_to_watch' })
    const onChange = vi.fn()
    const store = createStatusStore({ fetchStatuses, onChange, delayMs: 10 })

    store.ensure([{ uid: 'movie:9', apiType: 'movie', tmdbId: 9 }])
    await vi.advanceTimersByTimeAsync(10)
    expect(store.get('movie:9')).toBeUndefined()

    store.ensure([{ uid: 'movie:9', apiType: 'movie', tmdbId: 9 }])
    await vi.advanceTimersByTimeAsync(10)
    expect(store.get('movie:9')).toBe('plan_to_watch')
  })
})

describe('mediaMapper & apiErrors', () => {
  it('maps statuses, runtime, Season 0 Specials, and fallback metadata cleanly', () => {
    expect(API_STATUS_TO_UI).toEqual({ completed: 'Completed', plan_to_watch: 'Plan to Watch' })
    expect(UI_STATUS_TO_API).toEqual({ Completed: 'completed', 'Plan to Watch': 'plan_to_watch' })
    expect(makeUid('tv', 1399)).toBe('tv:1399')

    expect(formatRuntime(null)).toBe('')
    expect(formatRuntime(0)).toBe('')
    expect(formatRuntime(45)).toBe('45m')
    expect(formatRuntime(120)).toBe('2h')
    expect(formatRuntime(136)).toBe('2h 16m')

    const item = mapApiItemToMedia(
      {
        tmdb_id: 603,
        content_type: 'movie',
        title: 'The Matrix',
        release_date: '1999-03-31',
        genres: [{ name: 'Action' }],
        tmdb_rating: 8.7,
        popularity: 88.6
      },
      'completed'
    )
    expect(item.uid).toBe('movie:603')
    expect(item.contentType).toBe('Movie')
    expect(item.year).toBe(1999)
    expect(item.watchlistStatus).toBe('Completed')
    expect(item.popularity).toBe(89)

    const tvDetails = mapDetailsToMedia({
      tmdb_id: 1399,
      content_type: 'tv',
      title: 'Game of Thrones',
      release_date: '2011-04-17',
      original_language: 'en',
      metadata: {
        creators: [{ id: 1, name: 'David Benioff' }],
        number_of_seasons: 2,
        number_of_episodes: 20,
        cast: [{ id: 10, name: 'Emilia Clarke' }],
        crew: [{ id: 11, name: 'Ramin Djawadi', job: 'Composer' }]
      },
      keywords: [{ name: 'dragon' }],
      seasons: [
        { season_number: 0, name: 'Season 0', episode_count: 5, tmdb_rating: null },
        { season_number: 1, episode_count: 10, tmdb_rating: 8.9 }
      ]
    })
    expect(tvDetails.contentType).toBe('TV Series')
    expect(tvDetails.creator).toBe('David Benioff')
    expect(tvDetails.durationOrSeasons).toBe('2 Seasons')
    expect(tvDetails.seasons[0].title).toBe('Specials')
    expect(tvDetails.seasons[1].title).toBe('Season 1')
    expect(tvDetails.keywords).toEqual(['dragon'])
    expect(tvDetails.crew[0].job).toBe('Composer')
  })

  it('formats API error messages consistently', () => {
    expect(describeApiError(null)).toMatch(/Something went wrong/)
    expect(describeApiError(new TypeError('Failed to fetch'))).toMatch(/Network error/)
    expect(describeApiError({ status: 429 })).toMatch(/Too many requests/)
    expect(describeApiError({ status: 404 })).toBe("This title isn't available.")
    expect(describeApiError({ status: 503 })).toMatch(/temporarily unavailable/)
    expect(describeApiError({ status: 400, message: 'Invalid year' })).toBe('Invalid year')
  })
})
