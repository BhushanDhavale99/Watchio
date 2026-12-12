import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import util from 'node:util'
import express from 'express'

import app from '../app.js'
import { createTmdbController } from '../controllers/tmdb.controller.js'
import { errorHandler } from '../middleware/errorHandler.js'
import { createTmdbRateLimiter } from '../middleware/tmdbRateLimit.js'

import { TMDB_CACHE_SCHEMA_VERSION } from '../config/tmdb.js'
import { createTmdbClient, TmdbError } from '../services/tmdb/apiClient.js'
import { isAnime } from '../services/tmdb/animeFilter.js'
import { createCatalogService } from '../services/tmdb/catalog.service.js'
import { createContentCache, isFresh } from '../services/tmdb/contentCache.service.js'
import {
  buildTmdbDiscoverQuery,
  mergeDiscoverPages,
  NEWEST_MIN_VOTES,
  toSortKey
} from '../services/tmdb/discoverQuery.js'
import { createGenreService } from '../services/tmdb/genreService.js'
import {
  buildUnifiedGenreIndex,
  listUnifiedGenres,
  resolveGenreIds
} from '../services/tmdb/genreUnify.js'
import { buildImageUrl, buildSrcSet, IMAGE_SIZES as SERVER_IMAGE_SIZES } from '../services/tmdb/imageService.js'
import {
  normalizedToDto,
  normalizeDetailsToSyncPayload,
  normalizePagedListResponse,
  rowToDto,
  safeDate,
  safeRating
} from '../services/tmdb/metadataNormalizer.js'
import { IMAGE_SIZES as CLIENT_IMAGE_SIZES } from '../../client/src/lib/image.js'
import { validateContentSyncPayload } from '../validators/content.validator.js'
import {
  parsePage,
  parseSearchQuery,
  parseSeasonNumber,
  parseTmdbId,
  validateCollectionQuery,
  validateDiscoverQuery,
  validateGenresQuery,
  validateSearchParams
} from '../validators/tmdb.validator.js'

const TEST_SECRET_TOKEN = 'tmdb-secret-bearer-token-unit-test'

describe('TMDB API Client', () => {
  it('sends Bearer authorization header, skips empty query params, and returns JSON body', async () => {
    let seenUrl = null
    let seenInit = null

    const client = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      baseUrl: 'https://api.themoviedb.org/3',
      fetchImpl: async (url, init) => {
        seenUrl = url
        seenInit = init
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          async json() {
            return { id: 603, title: 'The Matrix' }
          }
        }
      }
    })

    const data = await client.get('/movie/603', {
      language: 'en-US',
      empty: '',
      missing: undefined,
      nil: null
    })

    assert.equal(data.id, 603)
    assert.equal(seenInit.method, 'GET')
    assert.equal(seenInit.headers.Authorization, `Bearer ${TEST_SECRET_TOKEN}`)
    assert.equal(seenInit.headers.Accept, 'application/json')
    assert.equal(seenUrl.toString(), 'https://api.themoviedb.org/3/movie/603?language=en-US')
  })

  it('retries 5xx responses with exponential backoff (300ms, 600ms) bounded by maxRetries', async () => {
    const delays = []
    let calls = 0

    const client = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      maxRetries: 2,
      baseDelayMs: 300,
      maxDelayMs: 5000,
      random: () => 1,
      sleep: async (ms) => {
        delays.push(ms)
      },
      fetchImpl: async () => {
        calls += 1
        if (calls < 3) {
          return {
            ok: false,
            status: 500,
            headers: new Headers(),
            async arrayBuffer() {}
          }
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          async json() {
            return { recovered: true }
          }
        }
      }
    })

    const data = await client.get('/movie/popular')
    assert.equal(data.recovered, true)
    assert.equal(calls, 3)
    assert.deepEqual(delays, [300, 600])

    // Exhausted retries stop at maxRetries + 1 attempts
    let boundedCalls = 0
    const failingClient = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      maxRetries: 2,
      sleep: async () => {},
      fetchImpl: async () => {
        boundedCalls += 1
        return { ok: false, status: 502, headers: new Headers(), async arrayBuffer() {} }
      }
    })

    await assert.rejects(
      () => failingClient.get('/movie/popular'),
      (err) => err instanceof TmdbError && err.statusCode === 502 && err.code === 'TmdbUnavailable'
    )
    assert.equal(boundedCalls, 3)
  })

  it('honors Retry-After on 429 and immediately fails without sleeping if Retry-After exceeds maxDelayMs', async () => {
    const delays = []
    let calls = 0

    const recoveringClient = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      maxRetries: 2,
      maxDelayMs: 5000,
      sleep: async (ms) => {
        delays.push(ms)
      },
      fetchImpl: async () => {
        calls += 1
        if (calls === 1) {
          return {
            ok: false,
            status: 429,
            headers: new Headers({ 'retry-after': '1' }),
            async arrayBuffer() {}
          }
        }
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          async json() {
            return { ok: true }
          }
        }
      }
    })

    const res = await recoveringClient.get('/trending/all/day')
    assert.equal(res.ok, true)
    assert.deepEqual(delays, [1000])

    // Huge Retry-After (3600s) does not hang and throws TmdbRateLimited (503)
    const hugeDelays = []
    const blockedClient = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      maxRetries: 3,
      maxDelayMs: 5000,
      sleep: async (ms) => {
        hugeDelays.push(ms)
      },
      fetchImpl: async () => ({
        ok: false,
        status: 429,
        headers: new Headers({ 'retry-after': '3600' }),
        async arrayBuffer() {}
      })
    })

    await assert.rejects(
      () => blockedClient.get('/trending/all/day'),
      (err) =>
        err instanceof TmdbError &&
        err.statusCode === 503 &&
        err.code === 'TmdbRateLimited' &&
        err.retryAfterSeconds === 3600
    )
    assert.deepEqual(hugeDelays, [])
  })

  it('does not retry 404 or 401/403, maps 401/403 to 502, and never leaks secrets in errors', async () => {
    let count404 = 0
    const client404 = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      maxRetries: 3,
      sleep: async () => {},
      fetchImpl: async () => {
        count404 += 1
        return { ok: false, status: 404, headers: new Headers(), async arrayBuffer() {} }
      }
    })

    await assert.rejects(
      () => client404.get('/movie/999999'),
      (err) => err instanceof TmdbError && err.statusCode === 404 && err.code === 'ContentNotFound'
    )
    assert.equal(count404, 1)

    for (const upstreamAuthStatus of [401, 403]) {
      let authCalls = 0
      const authFailClient = createTmdbClient({
        token: TEST_SECRET_TOKEN,
        maxRetries: 3,
        sleep: async () => {},
        fetchImpl: async () => {
          authCalls += 1
          return {
            ok: false,
            status: upstreamAuthStatus,
            headers: new Headers(),
            async arrayBuffer() {}
          }
        }
      })

      let caught = null
      try {
        await authFailClient.get('/movie/603')
      } catch (err) {
        caught = err
      }

      assert.ok(caught instanceof TmdbError)
      assert.equal(caught.statusCode, 502)
      assert.equal(caught.code, 'TmdbAuthFailed')
      assert.equal(authCalls, 1)
      assert.equal(util.inspect(caught).includes(TEST_SECRET_TOKEN), false)
    }
  })

  it('handles network failures, AbortController timeouts, malformed JSON, and missing token safely', async () => {
    let networkAttempts = 0
    const networkClient = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      maxRetries: 1,
      sleep: async () => {},
      fetchImpl: async () => {
        networkAttempts += 1
        throw new TypeError(`fetch failed with ${TEST_SECRET_TOKEN}`)
      }
    })

    let netErr = null
    try {
      await networkClient.get('/movie/603')
    } catch (err) {
      netErr = err
    }
    assert.equal(networkAttempts, 2)
    assert.equal(netErr.statusCode, 502)
    assert.equal(netErr.code, 'TmdbUnavailable')
    assert.equal(util.inspect(netErr).includes(TEST_SECRET_TOKEN), false)

    // AbortController timeout test
    const timeoutClient = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      timeoutMs: 25,
      maxRetries: 0,
      fetchImpl: (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            const abortErr = new Error('The operation was aborted')
            abortErr.name = 'AbortError'
            reject(abortErr)
          })
        })
    })

    await assert.rejects(
      () => timeoutClient.get('/movie/603'),
      (err) => err instanceof TmdbError && err.statusCode === 504 && err.code === 'TmdbTimeout'
    )

    // Malformed JSON response is not retried
    let jsonCalls = 0
    const malformedClient = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      maxRetries: 3,
      fetchImpl: async () => {
        jsonCalls += 1
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          async json() {
            throw new SyntaxError('Unexpected token')
          }
        }
      }
    })
    await assert.rejects(
      () => malformedClient.get('/movie/603'),
      (err) => err instanceof TmdbError && err.statusCode === 502 && err.code === 'TmdbMalformedResponse'
    )
    assert.equal(jsonCalls, 1)

    // Missing token makes zero fetch calls
    let missingCalls = 0
    const missingTokenClient = createTmdbClient({
      token: '',
      fetchImpl: async () => {
        missingCalls += 1
        return {}
      }
    })
    await assert.rejects(
      () => missingTokenClient.get('/movie/603'),
      (err) => err instanceof TmdbError && err.statusCode === 503 && err.code === 'TmdbNotConfigured'
    )
    assert.equal(missingCalls, 0)
  })

  it('caps simultaneous outbound TMDB requests at maxConcurrent', async () => {
    let inFlight = 0
    let maxObserved = 0

    const client = createTmdbClient({
      token: TEST_SECRET_TOKEN,
      maxConcurrent: 3,
      fetchImpl: async (url) => {
        inFlight += 1
        maxObserved = Math.max(maxObserved, inFlight)
        await new Promise((resolve) => setTimeout(resolve, 15))
        inFlight -= 1
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          async json() {
            return { ok: true, path: url.pathname }
          }
        }
      }
    })

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => client.get(`/movie/${i + 1}`))
    )

    assert.equal(results.length, 20)
    assert.ok(maxObserved <= 3, `Expected max 3 in-flight calls, saw ${maxObserved}`)
    assert.equal(maxObserved, 3)
  })
})

describe('TMDB Validators', () => {
  it('validates strict int32 TMDB IDs and rejects non-numeric or overflowing IDs', () => {
    assert.equal(parseTmdbId('603'), 603)
    assert.equal(parseTmdbId(2147483647), 2147483647)

    for (const badId of ['trending', '0', '-1', '1.5', '2147483648', '1e3', '', null, '123abc']) {
      assert.throws(
        () => parseTmdbId(badId, 'tmdbId'),
        (err) => err?.statusCode === 400
      )
    }
  })

  it('validates page (1..500), search q (1..100), seasonNumber (0..100), and collection enums', () => {
    assert.equal(parsePage(undefined), 1)
    assert.equal(parsePage(''), 1)
    assert.equal(parsePage('500'), 500)
    assert.throws(() => parsePage('0'), (err) => err?.statusCode === 400)
    assert.throws(() => parsePage('501'), (err) => err?.statusCode === 400)
    assert.throws(() => parsePage('1.5'), (err) => err?.statusCode === 400)

    assert.equal(parseSearchQuery('  dune   part  two '), 'dune part two')
    assert.throws(() => parseSearchQuery('   '), (err) => err?.statusCode === 400)
    assert.throws(() => parseSearchQuery('a'.repeat(101)), (err) => err?.statusCode === 400)

    assert.equal(parseSeasonNumber('0'), 0)
    assert.equal(parseSeasonNumber('100'), 100)
    assert.throws(() => parseSeasonNumber('-1'), (err) => err?.statusCode === 400)
    assert.throws(() => parseSeasonNumber('101'), (err) => err?.statusCode === 400)

    const trending = validateCollectionQuery({ list: 'trending', window: 'week', page: '2' })
    assert.deepEqual(trending, { list: 'trending', page: 2, window: 'week' })
    assert.throws(() => validateCollectionQuery({ list: 'anime' }), (err) => err?.statusCode === 400)
    assert.throws(
      () => validateCollectionQuery({ list: 'trending', window: 'month' }),
      (err) => err?.statusCode === 400
    )

    assert.deepEqual(validateSearchParams({ q: 'inception', type: 'movie', page: '3' }), {
      q: 'inception',
      type: 'movie',
      page: 3
    })
    assert.throws(() => validateSearchParams({ q: 'ok', type: 'anime' }), (err) => err?.statusCode === 400)

    assert.deepEqual(validateGenresQuery({ type: 'tv' }), { type: 'tv' })
    assert.deepEqual(validateGenresQuery({ type: 'all' }), { type: 'all' })
    assert.throws(() => validateGenresQuery({ type: 'anime' }), (err) => err?.statusCode === 400)
  })

  it('validates discover filters, forces vote_count >= 200 on vote_average sort, and drops unknown fields', () => {
    const valid = validateDiscoverQuery({
      type: 'movie',
      page: '2',
      sort_by: 'vote_average.desc',
      with_genres: '28, 12, 878',
      year: '2024',
      vote_average_gte: '7.5',
      vote_count_gte: '10',
      with_original_language: 'en',
      injectedParam: 'hacked'
    })

    assert.equal(valid.type, 'movie')
    assert.equal(valid.sort_by, 'vote_average.desc')
    assert.equal(valid.vote_count_gte, 200)
    assert.equal(valid.with_genres, '28,12,878')
    assert.equal('injectedParam' in valid, false)

    const unifiedValid = validateDiscoverQuery({
      type: 'all',
      sort: 'rating',
      genres: 'sci-fi, thriller, sci-fi',
      year: '2023',
      vote_average_gte: '7',
      with_original_language: 'en'
    })
    assert.equal(unifiedValid.type, 'all')
    assert.equal(unifiedValid.sort, 'rating')
    assert.equal(unifiedValid.vote_count_gte, 200)
    assert.deepEqual(unifiedValid.genres, ['sci-fi', 'thriller'])

    assert.equal(validateDiscoverQuery({ type: 'all', sort: 'newest' }).sort, 'newest')
    assert.equal(validateDiscoverQuery({ type: 'movie', sort: 'popularity' }).sort, 'popularity')

    assert.throws(() => validateDiscoverQuery({}), (err) => err?.statusCode === 400)
    assert.throws(
      () => validateDiscoverQuery({ type: 'tv', sort_by: 'primary_release_date.desc' }),
      (err) => err?.statusCode === 400
    )
    assert.throws(
      () => validateDiscoverQuery({ type: 'all', with_genres: '28' }),
      (err) => err?.statusCode === 400
    )
    assert.throws(
      () => validateDiscoverQuery({ type: 'movie', genres: 'action', with_genres: '28' }),
      (err) => err?.statusCode === 400
    )
    assert.throws(
      () => validateDiscoverQuery({ type: 'movie', sort: 'trending' }),
      (err) => err?.statusCode === 400
    )
    assert.throws(
      () => validateDiscoverQuery({ type: 'movie', genres: 'bad slug!' }),
      (err) => err?.statusCode === 400
    )
    assert.throws(
      () => validateDiscoverQuery({ type: 'movie', genres: 'a,b,c,d,e,f,g,h,i' }),
      (err) => err?.statusCode === 400
    )
    assert.throws(
      () => validateDiscoverQuery({ type: 'movie', with_genres: '1,2,3,4,5,6' }),
      (err) => err?.statusCode === 400
    )
    assert.throws(
      () => validateDiscoverQuery({ type: 'movie', with_original_language: 'eng' }),
      (err) => err?.statusCode === 400
    )
    assert.throws(
      () => validateDiscoverQuery({ type: 'movie', year: '1800' }),
      (err) => err?.statusCode === 400
    )
  })
})

describe('TMDB Normalizer, Anime Filter & Genre Service', () => {
  it('validates safeDate and safeRating edge cases safely', () => {
    assert.equal(safeDate('2024-03-15'), '2024-03-15')
    assert.equal(safeDate('2020-00-00'), null)
    assert.equal(safeDate('2021-02-29'), null)
    assert.equal(safeDate('bad-date'), null)

    assert.equal(safeRating(0, 0), null)
    assert.equal(safeRating(7.846, 150), 7.85)
    assert.equal(safeRating(12, 10), 10)
  })

  it('enforces exact anime exclusion rules without excluding ordinary animation', () => {
    assert.equal(isAnime({ genreIds: [16], originalLanguage: 'ja', originCountry: ['JP'] }), true)
    assert.equal(isAnime({ genreIds: [16], originalLanguage: 'en', originCountry: ['US'] }), false)
    assert.equal(isAnime({ genreIds: [16], originalLanguage: 'fr', originCountry: ['FR'] }), false)
    assert.equal(isAnime({ genreIds: [18], originalLanguage: 'ja', originCountry: ['JP'] }), false)
    assert.equal(isAnime({ genreIds: [16], originalLanguage: 'ja', originCountry: ['US'] }), false)
    assert.equal(
      isAnime({ genreIds: [18], originalLanguage: 'en', originCountry: ['US'], keywordIds: [210024] }),
      true
    )
  })

  it('normalizes movie and TV details into valid content sync payloads and keeps metadata under 32KB', () => {
    const moviePayload = normalizeDetailsToSyncPayload(
      {
        id: 603,
        title: 'The Matrix',
        original_title: 'The Matrix',
        overview: 'A computer hacker learns the truth.',
        release_date: '1999-03-31',
        poster_path: '/matrix.jpg',
        backdrop_path: '/matrix-bg.jpg',
        original_language: 'en',
        vote_average: 8.7,
        vote_count: 25000,
        popularity: 95.4,
        runtime: 136,
        status: 'Released',
        tagline: 'Free your mind',
        imdb_id: 'tt0133093',
        origin_country: ['US'],
        spoken_languages: [{ iso_639_1: 'en' }],
        genres: [{ id: 28, name: 'Action' }],
        keywords: { keywords: [{ id: 83, name: 'saving the world' }] },
        credits: {
          crew: [
            { id: 901, name: 'Lana Wachowski', job: 'Director' },
            { id: 902, name: 'Joel Silver', job: 'Producer' }
          ],
          cast: Array.from({ length: 200 }, (_, i) => ({
            id: 2000 + i,
            name: `Actor ${i} `.repeat(20),
            character: `Role ${i} `.repeat(20),
            profile_path: `/actor${i}.jpg`
          }))
        }
      },
      'movie',
      { fetchedAt: new Date('2026-12-04T00:00:00.000Z') }
    )

    const validatedMovie = validateContentSyncPayload(moviePayload)
    assert.equal(validatedMovie.tmdb_id, 603)
    assert.equal(validatedMovie.metadata.directors.length, 1)
    assert.equal(validatedMovie.metadata.cast.length, 15)
    assert.equal(validatedMovie.metadata.crew.length, 2)
    assert.deepEqual(
      validatedMovie.metadata.crew.map((c) => `${c.name}:${c.job}`),
      ['Lana Wachowski:Director', 'Joel Silver:Producer']
    )
    assert.equal(validatedMovie.metadata.cache.schema_version, TMDB_CACHE_SCHEMA_VERSION)
    assert.ok(Buffer.byteLength(JSON.stringify(validatedMovie.metadata), 'utf8') < 32768)

    // Crew allowlist, deduplication on id:job, cap at 12, and 32KB limit trimming
    const oversizePayload = normalizeDetailsToSyncPayload(
      {
        id: 604,
        title: 'Giant Crew Film',
        genres: [],
        credits: {
          crew: [
            { id: 1, name: 'Dup Writer', job: 'Writer', profile_path: '/w.jpg' },
            { id: 1, name: 'Dup Writer', job: 'Writer', profile_path: '/w.jpg' },
            { id: 1, name: 'Dup Writer', job: 'Director', profile_path: '/w.jpg' },
            { id: 2, name: 'Ignored Craft', job: 'Best Boy Grip' },
            ...Array.from({ length: 15 }, (_, idx) => ({
              id: 50 + idx,
              name: `Producer ${idx}`,
              job: 'Producer'
            }))
          ],
          cast: Array.from({ length: 15 }, (_, idx) => ({
            id: 500 + idx,
            name: `Huge Actor ${idx} ${'X'.repeat(140)}`,
            character: `Huge Role ${idx} ${'Y'.repeat(140)}`
          }))
        }
      },
      'movie'
    )
    assert.equal(oversizePayload.metadata.crew.length, 12)
    assert.equal(
      oversizePayload.metadata.crew.some((c) => c.job === 'Best Boy Grip'),
      false
    )

    const massiveTrimPayload = normalizeDetailsToSyncPayload(
      {
        id: 605,
        title: 'Massive Cast Crew Film',
        tagline: 'T'.repeat(500),
        origin_country: Array.from({ length: 15 }, (_, i) => `C${i}`),
        spoken_languages: Array.from({ length: 15 }, (_, i) => ({ iso_639_1: `l${i}` })),
        genres: [],
        credits: {
          crew: Array.from({ length: 12 }, (_, idx) => ({
            id: 1000 + idx,
            name: `Crew ${idx} ${'Z'.repeat(140)}`,
            job: 'Producer'
          })),
          cast: Array.from({ length: 15 }, (_, idx) => ({
            id: 2000 + idx,
            name: `Actor ${idx} ${'A'.repeat(140)}`,
            character: `Role ${idx} ${'B'.repeat(140)}`,
            profile_path: `/p_${'x'.repeat(200)}.jpg`
          }))
        }
      },
      'movie'
    )
    assert.ok(Buffer.byteLength(JSON.stringify(massiveTrimPayload.metadata), 'utf8') <= 32768)

    const tvPayload = normalizeDetailsToSyncPayload(
      {
        id: 1399,
        name: 'Game of Thrones',
        original_name: 'Game of Thrones',
        first_air_date: '',
        vote_average: 0,
        vote_count: 0,
        episode_run_time: [60],
        number_of_seasons: 2,
        number_of_episodes: 20,
        last_air_date: '2019-05-19',
        in_production: false,
        status: 'Ended',
        genres: [{ id: 18, name: 'Drama' }],
        keywords: { results: [{ id: 500, name: 'dragon' }] },
        external_ids: { imdb_id: 'tt0944947' },
        created_by: [{ id: 1, name: 'David Benioff' }],
        seasons: [
          { season_number: 0, name: '', episode_count: 15, vote_average: 0 },
          { season_number: 1, name: 'Season 1', episode_count: 10, vote_average: 8.9 }
        ]
      },
      'tv'
    )

    const validatedTv = validateContentSyncPayload(tvPayload)
    assert.equal(validatedTv.release_date, null)
    assert.equal(validatedTv.tmdb_rating, null)
    assert.equal(validatedTv.keywords[0].name, 'dragon')
    assert.equal('name' in validatedTv.seasons[0], false)
    assert.equal(validatedTv.seasons[0].tmdb_rating, null)
    assert.equal(validatedTv.seasons[1].tmdb_rating, 8.9)
    assert.equal(validatedTv.metadata.imdb_id, 'tt0944947')

    // DTO shape parity between DB row and fallback normalized payload
    const dbStyleRow = { id: '11111111-1111-4111-8111-111111111111', ...validatedTv }
    assert.deepEqual(
      Object.keys(rowToDto(dbStyleRow)).sort(),
      Object.keys(normalizedToDto(validatedTv)).sort()
    )
  })

  it('filters multi search persons and anime titles while preserving totalPages <= 500 cap', () => {
    const paged = normalizePagedListResponse(
      {
        page: 1,
        total_pages: 900,
        total_results: 18000,
        results: [
          { id: 1, media_type: 'person', name: 'Tom Cruise' },
          {
            id: 2,
            media_type: 'tv',
            name: 'Anime Show',
            genre_ids: [16],
            original_language: 'ja',
            origin_country: ['JP']
          },
          {
            id: 3,
            media_type: 'movie',
            title: 'Spider-Man: Into the Spider-Verse',
            genre_ids: [16, 28],
            original_language: 'en',
            vote_average: 8.4,
            vote_count: 15000
          }
        ]
      },
      'multi',
      { movie: new Map([[16, 'Animation'], [28, 'Action']]) }
    )

    assert.equal(paged.items.length, 1)
    assert.equal(paged.items[0].title, 'Spider-Man: Into the Spider-Verse')
    assert.equal(paged.pagination.totalPages, 500)
  })

  it('caches genre lists in memory for 24h with in-flight deduplication', async () => {
    let calls = 0
    let fakeNow = 1000
    const genres = createGenreService({
      now: () => fakeNow,
      ttlMs: 10000,
      client: {
        async get(path) {
          calls += 1
          assert.equal(path, '/genre/movie/list')
          await new Promise((r) => setTimeout(r, 10))
          return { genres: [{ id: 28, name: 'Action' }] }
        }
      }
    })

    const [first, second] = await Promise.all([genres.getGenres('movie'), genres.getGenres('movie')])
    assert.equal(calls, 1)
    assert.equal(first[0].name, 'Action')
    assert.equal(second[0].tmdb_genre_id, 28)

    fakeNow += 5000
    await genres.getGenres('movie')
    assert.equal(calls, 1)

    fakeNow += 6000
    await genres.getGenres('movie')
    assert.equal(calls, 2)
  })
})

describe('TMDB Cache Service, Catalog Discovery & Images', () => {
  const movieFixture = {
    id: 603,
    title: 'The Matrix',
    overview: 'Neo wakes up.',
    release_date: '1999-03-31',
    poster_path: '/matrix.jpg',
    backdrop_path: '/matrix-bg.jpg',
    original_language: 'en',
    vote_average: 8.7,
    vote_count: 25000,
    popularity: 95,
    runtime: 136,
    status: 'Released',
    genres: [{ id: 28, name: 'Action' }],
    keywords: { keywords: [{ id: 83, name: 'hacker' }] },
    credits: { crew: [{ id: 9, name: 'Lana Wachowski', job: 'Director' }], cast: [] }
  }

  const tvFixture = {
    id: 1399,
    name: 'Game of Thrones',
    first_air_date: '2011-04-17',
    last_air_date: '2019-05-19',
    in_production: false,
    status: 'Ended',
    vote_average: 8.4,
    vote_count: 20000,
    genres: [{ id: 18, name: 'Drama' }],
    keywords: { results: [] },
    seasons: [{ season_number: 1, name: 'Season 1', episode_count: 10, vote_average: 8.5 }]
  }

  it('evaluates isFresh strictly across schema_version, detail_level, and TTL boundaries', () => {
    const now = Date.parse('2026-12-04T12:00:00.000Z')
    const validRow = {
      metadata_updated_at: '2026-12-04T11:00:00.000Z',
      metadata: { cache: { schema_version: TMDB_CACHE_SCHEMA_VERSION, detail_level: 'full' } }
    }
    const staleV1Row = {
      metadata_updated_at: '2026-12-04T11:00:00.000Z',
      metadata: { cache: { schema_version: 1, detail_level: 'full' } }
    }
    assert.equal(isFresh(validRow, 2 * 3600 * 1000, TMDB_CACHE_SCHEMA_VERSION, now), true)
    assert.equal(isFresh(staleV1Row, 2 * 3600 * 1000, TMDB_CACHE_SCHEMA_VERSION, now), false)
    assert.equal(isFresh(validRow, 30 * 60 * 1000, TMDB_CACHE_SCHEMA_VERSION, now), false)
    assert.equal(isFresh(validRow, 2 * 3600 * 1000, TMDB_CACHE_SCHEMA_VERSION + 1, now), false)
    assert.equal(
      isFresh(
        {
          metadata_updated_at: '2026-12-04T11:00:00.000Z',
          metadata: { cache: { schema_version: TMDB_CACHE_SCHEMA_VERSION, detail_level: 'list' } }
        },
        2 * 3600 * 1000,
        TMDB_CACHE_SCHEMA_VERSION,
        now
      ),
      false
    )
    assert.equal(
      isFresh({ metadata_updated_at: '2026-12-04T11:00:00.000Z', metadata: {} }, 10000, TMDB_CACHE_SCHEMA_VERSION, now),
      false
    )
  })

  it('handles cache hit, miss, stale refresh, stale fallback on 5xx, no stale on 404, and DB failures', async () => {
    let nowMs = Date.parse('2026-12-04T12:00:00.000Z')
    let cachedRow = null
    let tmdbCalls = 0
    let syncCalls = 0

    const cache = createContentCache({
      now: () => nowMs,
      ttls: { movieMs: 10000, tvAiringMs: 5000, tvEndedMs: 20000 },
      tmdb: {
        async get(path) {
          tmdbCalls += 1
          if (path === '/tv/1399') return tvFixture
          return movieFixture
        }
      },
      store: {
        async findByTmdbId() {
          return cachedRow
        },
        async sync(payload) {
          syncCalls += 1
          cachedRow = { id: 'uuid-1', metadata_updated_at: new Date(nowMs).toISOString(), ...payload }
          return cachedRow
        }
      }
    })

    // Cache miss -> TMDB + sync
    const missRes = await cache.getDetails('movie', 603)
    assert.equal(missRes.meta.source, 'tmdb')
    assert.equal(missRes.meta.cached, false)
    assert.equal(tmdbCalls, 1)
    assert.equal(syncCalls, 1)

    // Cache hit -> 0 TMDB calls
    nowMs += 3000
    const hitRes = await cache.getDetails('movie', 603)
    assert.equal(hitRes.meta.source, 'cache')
    assert.equal(hitRes.meta.cached, true)
    assert.equal(tmdbCalls, 1)

    // Stale -> refreshes from TMDB
    nowMs += 10000
    const staleRefresh = await cache.getDetails('movie', 603)
    assert.equal(staleRefresh.meta.source, 'tmdb')
    assert.equal(tmdbCalls, 2)

    // TV season derivation uses cached series details
    cachedRow = null
    const seasonRes = await cache.getSeasonDetails(1399, 1)
    assert.equal(seasonRes.data.name, 'Season 1')
    assert.equal(seasonRes.data.episode_count, 10)
    await assert.rejects(() => cache.getSeasonDetails(1399, 99), (err) => err?.statusCode === 404)

    // Stale fallback on 5xx vs NO stale on 404
    nowMs += 30000
    let errorMode = '502'
    const fallbackCache = createContentCache({
      now: () => nowMs,
      ttls: { movieMs: 10000, tvAiringMs: 5000, tvEndedMs: 20000 },
      tmdb: {
        async get() {
          if (errorMode === '404') throw new TmdbError(404, 'Not found', 'ContentNotFound')
          throw new TmdbError(502, 'Upstream unavailable', 'TmdbUnavailable')
        }
      },
      store: {
        async findByTmdbId() {
          return cachedRow
        },
        async sync() {
          throw new Error('should not sync')
        }
      }
    })

    const staleFallback = await fallbackCache.getDetails('tv', 1399)
    assert.equal(staleFallback.meta.source, 'stale-cache')
    assert.equal(staleFallback.meta.stale, true)

    errorMode = '404'
    await assert.rejects(() => fallbackCache.getDetails('tv', 1399), (err) => err?.statusCode === 404)

    // DB read failure -> miss, DB sync failure -> returns TMDB data with cached: false
    const resilientCache = createContentCache({
      tmdb: {
        async get() {
          return movieFixture
        }
      },
      store: {
        async findByTmdbId() {
          throw new Error('DB connection dropped')
        },
        async sync() {
          throw new Error('DB write failed')
        }
      }
    })
    const liveNoCache = await resilientCache.getDetails('movie', 603)
    assert.equal(liveNoCache.data.title, 'The Matrix')
    assert.equal(liveNoCache.meta.cached, false)
    assert.equal(liveNoCache.meta.source, 'tmdb')
  })

  it('deduplicates 10 concurrent detail calls and never caches anime', async () => {
    let fetchCount = 0
    let syncCount = 0

    const dedupeCache = createContentCache({
      tmdb: {
        async get() {
          fetchCount += 1
          await new Promise((r) => setTimeout(r, 15))
          return {
            id: 603,
            title: 'The Matrix',
            genres: [{ id: 28, name: 'Action' }],
            keywords: { keywords: [] },
            credits: { crew: [], cast: [] }
          }
        }
      },
      store: {
        async findByTmdbId() {
          return null
        },
        async sync(payload) {
          syncCount += 1
          return { id: 'uuid-603', ...payload }
        }
      }
    })

    const responses = await Promise.all(
      Array.from({ length: 10 }, () => dedupeCache.getDetails('movie', 603))
    )
    assert.equal(responses.length, 10)
    assert.equal(fetchCount, 1)
    assert.equal(syncCount, 1)

    // Anime response responds 404 and never writes to DB
    let animeSynced = false
    const animeCache = createContentCache({
      tmdb: {
        async get() {
          return {
            id: 99999,
            name: 'Anime Series',
            genres: [{ id: 16, name: 'Animation' }],
            original_language: 'ja',
            origin_country: ['JP'],
            keywords: { results: [] }
          }
        }
      },
      store: {
        async findByTmdbId() {
          return null
        },
        async sync() {
          animeSynced = true
          return {}
        }
      }
    })

    await assert.rejects(() => animeCache.getDetails('tv', 99999), (err) => err?.statusCode === 404)
    assert.equal(animeSynced, false)
  })

  it('builds recent/discover/search queries cleanly without caching list results', async () => {
    const calls = []
    const catalog = createCatalogService({
      now: () => Date.parse('2026-12-04T12:00:00.000Z'),
      tmdb: {
        async get(path, query) {
          calls.push({ path, query })
          return {
            page: 1,
            total_pages: 1,
            total_results: 1,
            results: [{ id: 603, title: 'The Matrix', genre_ids: [28], vote_average: 8.7, vote_count: 100 }]
          }
        }
      },
      genres: {
        async getGenreMap() {
          return new Map([[28, 'Action']])
        }
      },
      hydrateIds: async () => new Map([[603, 'uuid-603']])
    })

    const recentMovies = await catalog.listCollection('movie', { list: 'recent', page: 1 })
    assert.equal(calls[0].path, '/discover/movie')
    assert.equal(calls[0].query.with_release_type, '2|3')
    assert.equal(calls[0].query['primary_release_date.lte'], '2026-12-04')
    assert.equal(calls[0].query['primary_release_date.gte'], '2026-09-05')
    assert.equal(recentMovies.data[0].content_id, 'uuid-603')

    await catalog.discoverContent({
      type: 'tv',
      page: 1,
      sort_by: 'vote_average.desc',
      vote_count_gte: 200,
      year: 2024
    })
    assert.equal(calls[1].path, '/discover/tv')
    assert.equal(calls[1].query.first_air_date_year, 2024)
    assert.equal(calls[1].query.without_keywords, '210024')
  })

  it('unifies genres across movie/tv and builds pipe-delimited OR discover queries', () => {
    const index = buildUnifiedGenreIndex(
      [
        { tmdb_genre_id: 28, name: 'Action' },
        { tmdb_genre_id: 878, name: 'Science Fiction' },
        { tmdb_genre_id: 53, name: 'Thriller' }
      ],
      [
        { tmdb_genre_id: 10759, name: 'Action & Adventure' },
        { tmdb_genre_id: 10765, name: 'Sci-Fi & Fantasy' },
        { tmdb_genre_id: 18, name: 'Drama' }
      ]
    )

    const unifiedList = listUnifiedGenres(index)
    const sciFi = unifiedList.find((g) => g.key === 'sci-fi')
    const thriller = unifiedList.find((g) => g.key === 'thriller')
    assert.deepEqual(sciFi, { key: 'sci-fi', name: 'Sci-Fi', movie: true, tv: true })
    assert.deepEqual(thriller, { key: 'thriller', name: 'Thriller', movie: true, tv: false })

    assert.deepEqual(resolveGenreIds(index, ['sci-fi', 'action'], 'movie'), [878, 28])
    assert.deepEqual(resolveGenreIds(index, ['sci-fi', 'action'], 'tv'), [10765, 10759])
    assert.deepEqual(resolveGenreIds(index, ['thriller'], 'tv'), [])
    assert.equal(resolveGenreIds(index, ['unknown-genre'], 'movie'), null)

    const qMovieNewest = buildTmdbDiscoverQuery({
      type: 'movie',
      page: 2,
      sortKey: 'newest',
      genreIds: [878, 53],
      today: '2026-12-06',
      base: { include_adult: false, without_keywords: '210024' }
    })
    assert.equal(qMovieNewest.with_genres, '878|53')
    assert.equal(qMovieNewest.sort_by, 'primary_release_date.desc')
    assert.equal(qMovieNewest['primary_release_date.lte'], '2026-12-06')
    assert.equal(qMovieNewest['vote_count.gte'], NEWEST_MIN_VOTES)
    assert.equal(qMovieNewest.include_adult, false)
    assert.equal(qMovieNewest.without_keywords, '210024')

    assert.equal(toSortKey(undefined, 'vote_average.desc', 'tv'), 'rating')
    assert.equal(toSortKey(undefined, 'first_air_date.desc', 'tv'), 'newest')

    const merged = mergeDiscoverPages(
      {
        data: [{ tmdb_id: 1, content_type: 'movie', tmdb_rating: 8.2, popularity: 40 }],
        pagination: { page: 1, totalPages: 4, totalResults: 80 }
      },
      {
        data: [{ tmdb_id: 2, content_type: 'tv', tmdb_rating: 9.0, popularity: 20 }],
        pagination: { page: 1, totalPages: 2, totalResults: 30 }
      },
      'rating'
    )
    assert.deepEqual(
      merged.data.map((d) => `${d.content_type}:${d.tmdb_id}`),
      ['tv:2', 'movie:1']
    )
    assert.deepEqual(merged.pagination, { page: 1, totalPages: 4, totalResults: 110 })
  })

  it('handles type=all discover, one-sided genre skips, and page > 1 partial resilience', async () => {
    const calls = []
    let failTvOnPage = null

    const unifiedIndex = buildUnifiedGenreIndex(
      [
        { tmdb_genre_id: 878, name: 'Science Fiction' },
        { tmdb_genre_id: 53, name: 'Thriller' }
      ],
      [{ tmdb_genre_id: 10765, name: 'Sci-Fi & Fantasy' }]
    )

    const catalog = createCatalogService({
      now: () => Date.parse('2026-12-06T12:00:00.000Z'),
      tmdb: {
        async get(path, query) {
          calls.push({ path, query })
          if (path === '/discover/tv' && query.page === failTvOnPage) {
            throw new TmdbError(503, 'TV upstream unavailable', 'TmdbUnavailable')
          }
          if (path === '/discover/movie') {
            return {
              page: query.page,
              total_pages: 5,
              total_results: 100,
              results: [{ id: 10, title: 'Movie Ten', genre_ids: [878], popularity: 55, vote_average: 7.5 }]
            }
          }
          return {
            page: query.page,
            total_pages: 3,
            total_results: 60,
            results: [{ id: 20, name: 'TV Twenty', genre_ids: [10765], popularity: 80, vote_average: 8.1 }]
          }
        }
      },
      genres: {
        async getGenreMap(type) {
          return type === 'movie'
            ? new Map([
                [878, 'Science Fiction'],
                [53, 'Thriller']
              ])
            : new Map([[10765, 'Sci-Fi & Fantasy']])
        },
        async getUnifiedIndex() {
          return unifiedIndex
        }
      },
      hydrateIds: async () => new Map()
    })

    // type=all with multi-genre OR across movie & tv
    const both = await catalog.discoverContent({ type: 'all', page: 1, sort: 'popularity', genres: ['sci-fi', 'thriller'] })
    assert.equal(calls.length, 2)
    assert.equal(calls.find((c) => c.path === '/discover/movie').query.with_genres, '878|53')
    assert.equal(calls.find((c) => c.path === '/discover/tv').query.with_genres, '10765')
    assert.equal(both.data[0].content_type, 'tv')
    assert.equal(both.data[1].content_type, 'movie')

    // One-sided genre ('thriller') on type=all skips /discover/tv without unfiltered fallback
    calls.length = 0
    const movieOnlyFromAll = await catalog.discoverContent({
      type: 'all',
      page: 1,
      sort: 'popularity',
      genres: ['thriller']
    })
    assert.equal(calls.length, 1)
    assert.equal(calls[0].path, '/discover/movie')
    assert.equal(movieOnlyFromAll.data.length, 1)

    // Unknown genre key -> 400 BadRequest
    await assert.rejects(
      () => catalog.discoverContent({ type: 'movie', page: 1, genres: ['nonexistent-key'] }),
      (err) => err?.statusCode === 400
    )

    // page === 1 throws if either side rejects; page > 1 returns surviving side
    failTvOnPage = 1
    await assert.rejects(
      () => catalog.discoverContent({ type: 'all', page: 1, sort: 'popularity' }),
      (err) => err?.code === 'TmdbUnavailable'
    )

    failTvOnPage = 2
    const partialPage2 = await catalog.discoverContent({ type: 'all', page: 2, sort: 'popularity' })
    assert.equal(partialPage2.data.length, 1)
    assert.equal(partialPage2.data[0].tmdb_id, 10)
    assert.equal(partialPage2.pagination.page, 2)
  })

  it('caches public catalog responses with tiered TTLs, coalesces concurrent requests, excludes failures/malformed payloads, and clears cleanly', async () => {
    let fakeNow = Date.parse('2026-12-10T12:00:00.000Z')
    let nextFailure = null
    let nextMalformed = false
    const calls = []

    const catalog = createCatalogService({
      now: () => fakeNow,
      tmdb: {
        async get(path, query) {
          calls.push({ path, query })
          if (nextFailure) {
            const err = nextFailure
            nextFailure = null
            throw err
          }
          if (nextMalformed) {
            nextMalformed = false
            return { ok: true } // missing results array
          }
          const isTv = path.includes('/tv')
          return {
            page: query.page || 1,
            total_pages: 1,
            total_results: 1,
            results: [
              isTv
                ? { id: 1396, name: 'Breaking Bad', genre_ids: [18], popularity: 90, vote_average: 8.9, vote_count: 1000 }
                : { id: 603, title: 'The Matrix', media_type: 'movie', genre_ids: [28], popularity: 95, vote_average: 8.7, vote_count: 1000 }
            ]
          }
        }
      },
      genres: {
        async getGenreMap() {
          return new Map([
            [28, 'Action'],
            [18, 'Drama']
          ])
        }
      },
      hydrateIds: async () => new Map()
    })

    // Concurrent calls for combined trending share ONE TMDB upstream call
    const [t1, t2, t3] = await Promise.all([
      catalog.listCombinedTrending({ window: 'day', page: 1 }),
      catalog.listCombinedTrending({ window: 'day', page: 1 }),
      catalog.listCombinedTrending({ window: 'day', page: 1 })
    ])
    assert.equal(calls.length, 1)
    assert.deepEqual(t1, t2)
    assert.deepEqual(t2, t3)

    // Repeat at +30s hits cache; different window/page misses; +61s misses (popular TTL = 60s)
    fakeNow += 30_000
    await catalog.listCombinedTrending({ window: 'day', page: 1 })
    assert.equal(calls.length, 1)
    await catalog.listCombinedTrending({ window: 'week', page: 1 })
    assert.equal(calls.length, 2)
    fakeNow += 31_000
    await catalog.listCombinedTrending({ window: 'day', page: 1 })
    assert.equal(calls.length, 3)

    // Rating tier lasts 3 min (180s), Recent tier lasts 10 min (600s) and differentiates query parameters
    calls.length = 0
    await catalog.discoverContent({ type: 'movie', page: 1, sort: 'rating' })
    await catalog.discoverContent({ type: 'tv', page: 1, sort: 'newest' })
    assert.equal(calls.length, 2)

    fakeNow += 90_000 // +90s: rating & recent both still warm
    await catalog.discoverContent({ type: 'movie', page: 1, sort: 'rating' })
    await catalog.discoverContent({ type: 'tv', page: 1, sort: 'newest' })
    assert.equal(calls.length, 2)

    // Different filter parameter (year) creates a distinct cache key
    await catalog.discoverContent({ type: 'movie', page: 1, sort: 'rating', year: 1999 })
    assert.equal(calls.length, 3)

    // Failed and malformed responses are never cached and subsequent retries succeed
    nextFailure = new TmdbError(429, 'Rate limited', 'TmdbRateLimited')
    await assert.rejects(() => catalog.discoverContent({ type: 'movie', page: 2, sort: 'popularity' }), (e) => e?.statusCode === 429 || e?.statusCode === 503)
    nextMalformed = true
    await assert.rejects(() => catalog.discoverContent({ type: 'movie', page: 2, sort: 'popularity' }), /Malformed catalog payload/)
    const recovered = await catalog.discoverContent({ type: 'movie', page: 2, sort: 'popularity' })
    assert.equal(recovered.data[0].tmdb_id, 603)

    // clearCache resets entries cleanly
    assert.ok(catalog.getCacheStats().popular.entries >= 1)
    catalog.clearCache()
    assert.equal(catalog.getCacheStats().popular.entries, 0)
    assert.equal(catalog.getCacheStats().rating.entries, 0)
    assert.equal(catalog.getCacheStats().recent.entries, 0)
  })

  it('keeps server and client IMAGE_SIZES tables identical', () => {
    assert.deepEqual(SERVER_IMAGE_SIZES, CLIENT_IMAGE_SIZES)
    assert.equal(buildImageUrl('/abc.jpg', 'poster', 'xl'), 'https://image.tmdb.org/t/p/w780/abc.jpg')
    assert.equal(
      buildSrcSet('/abc.jpg', 'poster'),
      'https://image.tmdb.org/t/p/w185/abc.jpg 185w, https://image.tmdb.org/t/p/w342/abc.jpg 342w, https://image.tmdb.org/t/p/w500/abc.jpg 500w'
    )
    assert.equal(buildSrcSet('abc.jpg', 'poster'), undefined)
  })
})

function collectFilesRecursive(dir) {
  if (!fs.existsSync(dir)) return []
  const files = []
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(full))
    } else if (/\.(js|jsx|mjs|cjs|html|css|json)$/i.test(entry.name)) {
      files.push(full)
    }
  }
  return files
}

describe('TMDB Rate Limit, Controller Routing & Security Scan', () => {
  it('enforces per-user sliding window limits and resets after windowMs', () => {
    let fakeNow = 100_000
    const limiter = createTmdbRateLimiter({
      maxRequests: 3,
      windowMs: 60_000,
      now: () => fakeNow
    })

    const runCall = (userId) => {
      let capturedErr = null
      limiter({ user: { id: userId }, ip: '127.0.0.1' }, {}, (err) => {
        capturedErr = err || null
      })
      return capturedErr
    }

    assert.equal(runCall('user-a'), null)
    assert.equal(runCall('user-a'), null)
    assert.equal(runCall('user-a'), null)

    const blocked = runCall('user-a')
    assert.equal(blocked.statusCode, 429)
    assert.equal(blocked.code, 'RateLimited')
    assert.equal(blocked.retryAfterSeconds, 60)

    // Independent bucket for user B still succeeds
    assert.equal(runCall('user-b'), null)

    // Advance past 60s window -> user A allowed again
    fakeNow += 60_001
    assert.equal(runCall('user-a'), null)
  })

  it('rejects unauthenticated requests on /api/v1/tmdb routes and emits Retry-After on 429', async () => {
    const server = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s))
    })

    try {
      const baseUrl = `http://127.0.0.1:${server.address().port}`
      const unauthEndpoints = [
        '/api/v1/tmdb/movies',
        '/api/v1/tmdb/movies/603',
        '/api/v1/tmdb/tv',
        '/api/v1/tmdb/tv/1399',
        '/api/v1/tmdb/tv/1399/seasons/1',
        '/api/v1/tmdb/search?q=matrix',
        '/api/v1/tmdb/trending',
        '/api/v1/tmdb/genres?type=movie',
        '/api/v1/tmdb/discover?type=movie'
      ]

      for (const ep of unauthEndpoints) {
        const res = await fetch(`${baseUrl}${ep}`)
        assert.equal(res.status, 401, `Expected 401 on ${ep}`)
        const json = await res.json()
        assert.equal(json.ok, false)
        assert.equal(json.error, 'Unauthorized')
      }
    } finally {
      await new Promise((resolve) => server.close(resolve))
    }

    // Isolated router test verifying Retry-After header and controller wiring
    const miniApp = express()
    let clock = 10_000
    const ctrl = createTmdbController({
      catalog: {
        listCollection: async (contentType, q) => ({
          data: [{ tmdb_id: 603, content_type: contentType, list: q.list }],
          pagination: { page: q.page, totalPages: 1, totalResults: 1 }
        })
      },
      cache: {
        getDetails: async (type, id) => ({
          data: { tmdb_id: id, content_type: type },
          meta: { source: 'cache', cached: true, stale: false }
        }),
        getSeasonDetails: async () => ({ data: { season_number: 1 }, meta: { source: 'cache', cached: true, stale: false } })
      },
      genres: {
        getGenres: async () => [{ tmdb_genre_id: 28, name: 'Action' }],
        getUnifiedGenres: async () => [{ key: 'action', name: 'Action', movie: true, tv: false }]
      }
    })

    miniApp.use((req, _res, next) => {
      req.user = { id: 'rate-limit-test-user' }
      next()
    })
    miniApp.use(createTmdbRateLimiter({ maxRequests: 2, windowMs: 30_000, now: () => clock }))
    miniApp.get('/movies', ctrl.listMovies)
    miniApp.get('/movies/:tmdbId', ctrl.getMovieDetails)
    miniApp.get('/genres', ctrl.genres)
    miniApp.use(errorHandler)

    const miniServer = await new Promise((resolve) => {
      const s = miniApp.listen(0, () => resolve(s))
    })

    try {
      const baseUrl = `http://127.0.0.1:${miniServer.address().port}`
      const ok1 = await fetch(`${baseUrl}/movies?list=popular&page=1`)
      assert.equal(ok1.status, 200)
      const json1 = await ok1.json()
      assert.equal(json1.ok, true)
      assert.equal(json1.data[0].tmdb_id, 603)

      const ok2 = await fetch(`${baseUrl}/movies/603`)
      assert.equal(ok2.status, 200)

      const limited = await fetch(`${baseUrl}/movies`)
      assert.equal(limited.status, 429)
      assert.equal(limited.headers.get('retry-after'), '30')
      const errJson = await limited.json()
      assert.equal(errJson.ok, false)
      assert.equal(errJson.error, 'RateLimited')

      clock += 30_001
      const allGenresRes = await fetch(`${baseUrl}/genres?type=all`)
      assert.equal(allGenresRes.status, 200)
      const allGenresJson = await allGenresRes.json()
      assert.equal(allGenresJson.data[0].key, 'action')
    } finally {
      await new Promise((resolve) => miniServer.close(resolve))
    }
  })

  it('never leaks TMDB credentials, API host, or service_role strings into client/src or client/dist', () => {
    const thisDir = path.dirname(fileURLToPath(import.meta.url))
    const repoRoot = path.resolve(thisDir, '../..')
    const scanDirs = [path.join(repoRoot, 'client', 'src')]
    const distDir = path.join(repoRoot, 'client', 'dist')
    if (fs.existsSync(distDir)) {
      scanDirs.push(distDir)
    }

    const forbidden = [
      'TMDB_API_READ_ACCESS_TOKEN',
      'TMDB_READ_ACCESS_TOKEN',
      'SUPABASE_SERVICE_ROLE_KEY',
      'service_role',
      'SERVICE_ROLE',
      'api.themoviedb.org',
      'VITE_TMDB'
    ]
    for (const secretKey of [
      'TMDB_API_READ_ACCESS_TOKEN',
      'TMDB_READ_ACCESS_TOKEN',
      'TMDB_API_KEY',
      'SUPABASE_SERVICE_ROLE_KEY'
    ]) {
      const val = process.env[secretKey]
      if (typeof val === 'string' && val.length >= 12) {
        forbidden.push(val)
      }
    }

    const files = scanDirs.flatMap((d) => collectFilesRecursive(d))
    assert.ok(files.length > 0, 'Expected client source files to scan')

    for (const file of files) {
      const content = fs.readFileSync(file, 'utf8')
      for (const token of forbidden) {
        assert.equal(
          content.includes(token),
          false,
          `Forbidden token "${token}" found in ${path.relative(repoRoot, file)}`
        )
      }
    }
  })

  it('logs a single string line for Tmdb* HttpErrors and full error objects for plain Errors', () => {
    const createMockRes = () => {
      const headers = {}
      let statusCode = null
      let body = null
      return {
        headers,
        get statusCode() {
          return statusCode
        },
        get body() {
          return body
        },
        setHeader(k, v) {
          headers[k.toLowerCase()] = v
        },
        status(code) {
          statusCode = code
          return this
        },
        json(payload) {
          body = payload
          return this
        }
      }
    }

    const logCalls = []
    const originalConsoleError = console.error
    console.error = (...args) => {
      logCalls.push(args)
    }

    try {
      const tmdbErr = new TmdbError(503, 'The metadata provider timed out.', 'TmdbTimeout', {
        retryAfterSeconds: 10
      })
      const tmdbRes = createMockRes()
      errorHandler(tmdbErr, {}, tmdbRes, () => {})

      assert.equal(tmdbRes.statusCode, 503)
      assert.equal(tmdbRes.headers['retry-after'], '10')
      assert.equal(tmdbRes.body.ok, false)
      assert.equal(tmdbRes.body.error, 'TmdbTimeout')
      assert.equal(logCalls.length, 1)
      assert.equal(logCalls[0].length, 1)
      assert.equal(typeof logCalls[0][0], 'string')
      assert.equal(logCalls[0][0], '[Watchio Server Error] TmdbTimeout: The metadata provider timed out.')

      const plainErr = new Error('Unexpected local failure')
      const plainRes = createMockRes()
      errorHandler(plainErr, {}, plainRes, () => {})

      assert.equal(plainRes.statusCode, 500)
      assert.equal(plainRes.body.ok, false)
      assert.equal(logCalls.length, 2)
      assert.equal(logCalls[1].length, 2)
      assert.equal(logCalls[1][0], '[Watchio Server Error]')
      assert.equal(logCalls[1][1], plainErr)
    } finally {
      console.error = originalConsoleError
    }
  })
})
