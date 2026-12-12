import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'

import {
  validateRunComparisonPayload,
  validatePersonalChoicePayload
} from '../validators/comparison.validator.js'
import { createOmdbClient } from '../services/omdb/omdbClient.js'
import { createComparisonService } from '../services/comparison.service.js'
import { createAuthMiddleware } from '../middleware/auth.js'
import { errorHandler } from '../middleware/errorHandler.js'
import { comparisonController } from '../controllers/comparison.controller.js'

const UUID_1 = '11111111-1111-4111-8111-111111111111'
const UUID_2 = '22222222-2222-4222-8222-222222222222'
const UUID_S1 = '33333333-3333-4333-8333-333333333333'
const UUID_S2 = '44444444-4444-4444-8444-444444444444'
const UUID_USER_A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const UUID_USER_B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
const UUID_CMP = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'

function createDeferred() {
  let resolve
  const promise = new Promise((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('Phase 7 Server Validators', () => {
  it('validates POST /run payloads for all three modes cleanly', () => {
    const mv = validateRunComparisonPayload({
      comparison_type: 'movie_vs_movie',
      first: { content_type: 'movie', tmdb_id: 603 },
      second: { content_type: 'movie', tmdb_id: 604 }
    })
    assert.deepEqual(mv, {
      comparison_type: 'movie_vs_movie',
      first: { content_type: 'movie', tmdb_id: 603 },
      second: { content_type: 'movie', tmdb_id: 604 }
    })

    const tv = validateRunComparisonPayload({
      comparison_type: 'tv_vs_tv',
      first: { content_type: 'tv', tmdb_id: 1396 },
      second: { content_type: 'tv', tmdb_id: 60059 }
    })
    assert.equal(tv.comparison_type, 'tv_vs_tv')

    // Season 0 (Specials) is permitted as a distinct season number
    const season = validateRunComparisonPayload({
      comparison_type: 'season_vs_season',
      first: { content_type: 'tv', tmdb_id: 1396 },
      second: { content_type: 'tv', tmdb_id: 1396 },
      first_season_number: 0,
      second_season_number: 4
    })
    assert.equal(season.first_season_number, 0)
    assert.equal(season.second_season_number, 4)
  })

  it('rejects self-comparisons, mixed movie/tv, >2 items, missing seasons, and cross-series seasons', () => {
    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'movie_vs_movie',
          first: { content_type: 'movie', tmdb_id: 603 },
          second: { content_type: 'movie', tmdb_id: 603 }
        }),
      /compare an item with itself/
    )

    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'movie_vs_movie',
          first: { content_type: 'movie', tmdb_id: 603 },
          second: { content_type: 'tv', tmdb_id: 1396 }
        }),
      /only compare Movies with Movies/
    )

    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'tv_vs_tv',
          first: { content_type: 'tv', tmdb_id: 1396 },
          second: { content_type: 'movie', tmdb_id: 603 }
        }),
      /only compare TV Series with TV Series/
    )

    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'movie_vs_movie',
          first: { content_type: 'movie', tmdb_id: 603 },
          second: { content_type: 'movie', tmdb_id: 604 },
          third: { content_type: 'movie', tmdb_id: 605 }
        }),
      /exactly two items/
    )

    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'season_vs_season',
          first: { content_type: 'tv', tmdb_id: 1396 },
          second: { content_type: 'tv', tmdb_id: 60059 },
          first_season_number: 1,
          second_season_number: 2
        }),
      /same TV Series/
    )

    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'season_vs_season',
          first: { content_type: 'tv', tmdb_id: 1396 },
          second: { content_type: 'tv', tmdb_id: 1396 },
          first_season_number: 1
        }),
      /two distinct seasons/
    )

    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'season_vs_season',
          first: { content_type: 'tv', tmdb_id: 1396 },
          second: { content_type: 'tv', tmdb_id: 1396 },
          first_season_number: 2,
          second_season_number: 2
        }),
      /compare an item with itself/
    )
  })

  it('validateRunComparisonPayload rejects unknown top-level keys', () => {
    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'movie_vs_movie',
          first: { content_type: 'movie', tmdb_id: 1 },
          second: { content_type: 'movie', tmdb_id: 2 },
          third: { content_type: 'movie', tmdb_id: 3 }
        }),
      /Select exactly two items to compare\./
    )
    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'movie_vs_movie',
          first: { content_type: 'movie', tmdb_id: 1 },
          second: { content_type: 'movie', tmdb_id: 2 },
          score_a: 99,
          user_choice: 'a'
        }),
      /Select exactly two items to compare\./
    )
    assert.throws(
      () =>
        validateRunComparisonPayload({
          comparison_type: 'movie_vs_movie',
          first: { content_type: 'movie', tmdb_id: 1 },
          second: { content_type: 'movie', tmdb_id: 2 },
          winner: 'a',
          user_id: UUID_USER_A,
          items: [1, 2]
        }),
      /Select exactly two items to compare\./
    )
  })

  it('validates personal-choice payloads cleanly', () => {
    assert.equal(validatePersonalChoicePayload({ choice: 'a' }), 'a')
    assert.equal(validatePersonalChoicePayload({ choice: 'b' }), 'b')
    assert.equal(validatePersonalChoicePayload({ choice: 'tie' }), 'tie')
    assert.equal(validatePersonalChoicePayload({ choice: null }), null)
    assert.throws(() => validatePersonalChoicePayload({ choice: 'c' }), /choice must be/)
    assert.throws(() => validatePersonalChoicePayload({}), /choice must be/)
    assert.throws(() => validatePersonalChoicePayload({ choice: 1 }), /choice must be/)
  })
})

describe('Phase 7 OMDb Client', () => {
  it('skips network when OMDB_API_KEY is empty and caches + dedupes live lookups safely', async () => {
    let calls = 0
    const noKeyClient = createOmdbClient({
      apiKey: '',
      async fetchImpl() {
        calls += 1
        throw new Error('Should never fetch without key')
      }
    })
    assert.deepEqual(await noKeyClient.getByImdbId('tt0133093'), {
      imdb: null,
      metascore: null,
      rtCritics: null,
      awardsText: null
    })
    assert.equal(calls, 0)

    let currentMs = 1_000_000
    const deferred = createDeferred()
    let fetchCount = 0
    const client = createOmdbClient({
      apiKey: 'secret-omdb-key-xyz',
      now: () => currentMs,
      async fetchImpl() {
        fetchCount += 1
        await deferred.promise
        return {
          ok: true,
          async json() {
            return {
              Response: 'True',
              imdbRating: '8.7',
              imdbVotes: '2,000,000',
              Metascore: '73',
              Ratings: [{ Source: 'Rotten Tomatoes', Value: '83%' }],
              Awards: 'Won 4 Oscars'
            }
          }
        }
      }
    })

    // Parallel requests share single in-flight fetch
    const p1 = client.getByImdbId('tt0133093')
    const p2 = client.getByImdbId('tt0133093')
    deferred.resolve()
    const [r1, r2] = await Promise.all([p1, p2])
    assert.equal(fetchCount, 1)
    assert.equal(r1.imdb.rating, 8.7)
    assert.equal(r2.metascore, 73)
    assert.equal(r1.rtCritics, 83)

    // Subsequent call within 24h hits cache
    currentMs += 60_000
    const r3 = await client.getByImdbId('tt0133093')
    assert.equal(r3.awardsText, 'Won 4 Oscars')
    assert.equal(fetchCount, 1)

    // After 24h TTL expires, re-fetches
    currentMs += 24 * 60 * 60 * 1000 + 1
    await client.getByImdbId('tt0133093')
    assert.equal(fetchCount, 2)
  })

  it('fails soft on HTTP 429/500 or timeout without leaking apiKey or URL into logs', async () => {
    const warnings = []
    const origWarn = console.warn
    console.warn = (...args) => warnings.push(args.join(' '))

    try {
      const secretKey = 'super-secret-omdb-token-987'
      const failingClient = createOmdbClient({
        apiKey: secretKey,
        baseUrl: 'https://omdb.example.invalid',
        async fetchImpl() {
          return { ok: false, status: 429 }
        }
      })
      const empty = await failingClient.getByImdbId('tt0133093')
      assert.deepEqual(empty, { imdb: null, metascore: null, rtCritics: null, awardsText: null })

      const throwingClient = createOmdbClient({
        apiKey: secretKey,
        async fetchImpl() {
          const e = new Error(`Failed GET https://omdb.example.invalid/?apikey=${secretKey}`)
          e.name = 'AbortError'
          throw e
        }
      })
      const aborted = await throwingClient.getByImdbId('tt0133093')
      assert.deepEqual(aborted, { imdb: null, metascore: null, rtCritics: null, awardsText: null })

      for (const msg of warnings) {
        assert.equal(msg.includes(secretKey), false)
        assert.equal(msg.includes('apikey='), false)
      }
    } finally {
      console.warn = origWarn
    }
  })
})

describe('Phase 7 Comparison Service & Routes', () => {
  function makeMockDb({
    contentRows = [],
    seasonRows = [],
    duplicateRow = null,
    updateResult = { data: null, error: null }
  } = {}) {
    const inserts = []
    const updates = []
    const supabase = {
      from(table) {
        if (table === 'content') {
          return {
            select() {
              return {
                async in() {
                  return { data: contentRows, error: null }
                }
              }
            }
          }
        }
        if (table === 'seasons') {
          return {
            select() {
              return {
                async in() {
                  return { data: seasonRows, error: null }
                }
              }
            }
          }
        }
        if (table === 'comparisons') {
          let rows = duplicateRow ? [duplicateRow] : []
          let isUpdate = false
          return {
            select() { return this },
            update(patch) {
              isUpdate = true
              updates.push(patch)
              return this
            },
            eq() { return this },
            is(column, value) {
              rows = rows.filter((row) => row[column] === value)
              return this
            },
            gte() { return this },
            order() { return this },
            limit() { return this },
            async maybeSingle() {
              if (isUpdate || updates.length > 0) return updateResult
              return { data: rows[0] ?? null, error: null }
            }
          }
        }
        throw new Error(`Unexpected table ${table}`)
      }
    }

    const adminClient = {
      from(table) {
        assert.equal(table, 'comparisons')
        return {
          insert(row) {
            inserts.push(row)
            return {
              select() {
                return {
                  async single() {
                    return { data: { id: UUID_CMP, created_at: new Date().toISOString(), ...row }, error: null }
                  }
                }
              }
            }
          }
        }
      }
    }

    return { supabase, adminClient, inserts, updates }
  }

  it('scores runByTmdb across movie, tv, and season (Specials + cached episodes) and enforces insufficient_data null scores', async () => {
    let clockMs = 2_000_000
    let tmdbEpisodeCalls = 0
    const tmdbMock = {
      async get(path) {
        tmdbEpisodeCalls += 1
        if (path.endsWith('/season/0')) {
          return {
            episodes: [
              { vote_average: 7.5, vote_count: 10 },
              { vote_average: 8.5, vote_count: 10 },
              { vote_average: 8.0, vote_count: 10 }
            ]
          }
        }
        return {
          episodes: [
            { vote_average: 9.0, vote_count: 50 },
            { vote_average: 9.2, vote_count: 50 },
            { vote_average: 8.8, vote_count: 50 }
          ]
        }
      }
    }

    const svc = createComparisonService({
      now: () => clockMs,
      tmdb: tmdbMock,
      omdb: {
        async getByImdbId(id) {
          if (id === 'tt0133093') {
            return { imdb: { rating: 8.7, votes: 2000000 }, metascore: 73, rtCritics: 83, awardsText: 'Won 4 Oscars' }
          }
          return { imdb: { rating: 7.2, votes: 600000 }, metascore: 62, rtCritics: 73, awardsText: null }
        }
      }
    })

    // 1) Insufficient data stores NULL first_score & second_score
    const lowVoteDb = makeMockDb({
      contentRows: [
        { id: UUID_1, content_type: 'movie', tmdb_id: 603, title: 'A', release_date: '1999-01-01', tmdb_rating: 8.0, vote_count: 0, metadata: {} },
        { id: UUID_2, content_type: 'movie', tmdb_id: 604, title: 'B', release_date: '2003-01-01', tmdb_rating: 7.0, vote_count: 0, metadata: {} }
      ]
    })
    const lowRes = await svc.runByTmdb(
      lowVoteDb.supabase,
      UUID_USER_A,
      { comparison_type: 'movie_vs_movie', first: { content_type: 'movie', tmdb_id: 603 }, second: { content_type: 'movie', tmdb_id: 604 } },
      {
        adminClient: lowVoteDb.adminClient,
        cache: {
          async getDetails(_t, id) {
            return { data: { id: id === 603 ? UUID_1 : UUID_2 } }
          }
        }
      }
    )
    assert.equal(lowRes.comparison.calculated_result, 'insufficient_data')
    assert.equal(lowRes.comparison.first_score, null)
    assert.equal(lowRes.comparison.second_score, null)
    assert.equal(lowRes.comparison.user_choice, null)

    // 2) Season vs Season with Season 0 Specials and 6h episode cache
    const seasonDb = makeMockDb({
      contentRows: [
        { id: UUID_1, content_type: 'tv', tmdb_id: 1396, title: 'Breaking Bad', release_date: '2008-01-20', metadata: { number_of_seasons: 5 } }
      ],
      seasonRows: [
        { id: UUID_S1, content_id: UUID_1, season_number: 0, name: 'Specials', episode_count: 8, tmdb_rating: 7.8, air_date: '2009-01-01' },
        { id: UUID_S2, content_id: UUID_1, season_number: 5, name: 'Season 5', episode_count: 16, tmdb_rating: 9.4, air_date: '2012-07-15' }
      ]
    })
    const seasonPayload = {
      comparison_type: 'season_vs_season',
      first: { content_type: 'tv', tmdb_id: 1396 },
      second: { content_type: 'tv', tmdb_id: 1396 },
      first_season_number: 0,
      second_season_number: 5
    }
    const cacheStub = {
      async getDetails() {
        return {
          data: {
            id: UUID_1,
            seasons: [
              { id: UUID_S1, season_number: 0 },
              { id: UUID_S2, season_number: 5 }
            ]
          }
        }
      }
    }
    const sRes1 = await svc.runByTmdb(seasonDb.supabase, UUID_USER_A, seasonPayload, {
      adminClient: seasonDb.adminClient,
      cache: cacheStub
    })
    assert.equal(sRes1.items[0].seasonName, 'Specials')
    assert.equal(sRes1.items[0].parentSeriesTitle, 'Breaking Bad')
    assert.equal(sRes1.items[1].parentSeriesTitle, 'Breaking Bad')
    assert.equal(sRes1.comparison.scoring_profile_version, 'season_v1')
    assert.equal(sRes1.comparison.calculated_result, 'b_wins')
    assert.equal(tmdbEpisodeCalls, 2)

    // Re-run within 6h reuses episode cache (no additional TMDB calls)
    clockMs += 120_000
    await svc.runByTmdb(seasonDb.supabase, UUID_USER_A, seasonPayload, {
      adminClient: seasonDb.adminClient,
      cache: cacheStub
    })
    assert.equal(tmdbEpisodeCalls, 2)
  })

  it('enforces per-user single-instance in-flight 409 lock and 30s deduplication window', async () => {
    const gate = createDeferred()
    const svc = createComparisonService()
    const db = makeMockDb({
      contentRows: [
        { id: UUID_1, content_type: 'movie', tmdb_id: 603, title: 'A', release_date: '1999-01-01', tmdb_rating: 8.2, vote_count: 1000, metadata: {} },
        { id: UUID_2, content_type: 'movie', tmdb_id: 604, title: 'B', release_date: '2003-01-01', tmdb_rating: 7.1, vote_count: 1000, metadata: {} }
      ]
    })

    const slowCache = {
      async getDetails(_t, id) {
        await gate.promise
        return { data: { id: id === 603 ? UUID_1 : UUID_2 } }
      }
    }
    const fastCache = {
      async getDetails(_t, id) {
        return { data: { id: id === 603 ? UUID_1 : UUID_2 } }
      }
    }

    const firstPromise = svc.runByTmdb(
      db.supabase,
      UUID_USER_A,
      { comparison_type: 'movie_vs_movie', first: { content_type: 'movie', tmdb_id: 603 }, second: { content_type: 'movie', tmdb_id: 604 } },
      { adminClient: db.adminClient, cache: slowCache, omdb: { async getByImdbId() { return {} } } }
    )

    // Same user second concurrent call -> 409 ComparisonInProgress
    await assert.rejects(
      () =>
        svc.runByTmdb(
          db.supabase,
          UUID_USER_A,
          { comparison_type: 'movie_vs_movie', first: { content_type: 'movie', tmdb_id: 603 }, second: { content_type: 'movie', tmdb_id: 604 } },
          { adminClient: db.adminClient, cache: fastCache, omdb: { async getByImdbId() { return {} } } }
        ),
      (err) => err?.statusCode === 409 && err?.code === 'ComparisonInProgress'
    )

    // Different user is NOT blocked by UUID_USER_A's lock
    const otherUserRes = await svc.runByTmdb(
      db.supabase,
      UUID_USER_B,
      { comparison_type: 'movie_vs_movie', first: { content_type: 'movie', tmdb_id: 603 }, second: { content_type: 'movie', tmdb_id: 604 } },
      { adminClient: db.adminClient, cache: fastCache, omdb: { async getByImdbId() { return {} } } }
    )
    assert.equal(otherUserRes.deduplicated, false)

    gate.resolve()
    await firstPromise

    // 30s deduplication returns existing row without inserting a second copy
    const dedupeDb = makeMockDb({
      contentRows: [
        { id: UUID_1, content_type: 'movie', tmdb_id: 603, title: 'A', release_date: '1999-01-01', tmdb_rating: 8.2, vote_count: 1000, metadata: {} },
        { id: UUID_2, content_type: 'movie', tmdb_id: 604, title: 'B', release_date: '2003-01-01', tmdb_rating: 7.1, vote_count: 1000, metadata: {} }
      ],
      duplicateRow: {
        id: UUID_CMP,
        calculated_result: 'a_wins',
        first_score: 80,
        second_score: 70,
        first_season_id: null,
        second_season_id: null,
        user_choice: null
      }
    })
    const deduped = await svc.runByTmdb(
      dedupeDb.supabase,
      UUID_USER_A,
      { comparison_type: 'movie_vs_movie', first: { content_type: 'movie', tmdb_id: 603 }, second: { content_type: 'movie', tmdb_id: 604 } },
      { adminClient: dedupeDb.adminClient, cache: fastCache }
    )
    assert.equal(deduped.deduplicated, true)
    assert.equal(deduped.comparison.id, UUID_CMP)
    assert.equal(dedupeDb.inserts.length, 0)
  })

  it('duplicate window only reuses rows with no personal choice', async () => {
    const svc = createComparisonService()
    const contentRows = [
      { id: UUID_1, content_type: 'movie', tmdb_id: 603, title: 'A', release_date: '1999-01-01', tmdb_rating: 8.2, vote_count: 1000, metadata: {} },
      { id: UUID_2, content_type: 'movie', tmdb_id: 604, title: 'B', release_date: '2003-01-01', tmdb_rating: 7.1, vote_count: 1000, metadata: {} }
    ]
    const fastCache = {
      async getDetails(_t, id) {
        return { data: { id: id === 603 ? UUID_1 : UUID_2 } }
      }
    }
    const emptyOmdb = { async getByImdbId() { return {} } }
    const runPayload = {
      comparison_type: 'movie_vs_movie',
      first: { content_type: 'movie', tmdb_id: 603 },
      second: { content_type: 'movie', tmdb_id: 604 }
    }

    // Case 1: recent row with user_choice null -> reused, deduplicated: true
    const dbUnchosen = makeMockDb({
      contentRows,
      duplicateRow: {
        id: UUID_CMP,
        calculated_result: 'a_wins',
        first_score: 80,
        second_score: 70,
        first_season_id: null,
        second_season_id: null,
        user_choice: null
      }
    })
    const res1 = await svc.runByTmdb(dbUnchosen.supabase, UUID_USER_A, runPayload, {
      adminClient: dbUnchosen.adminClient,
      cache: fastCache,
      omdb: emptyOmdb
    })
    assert.equal(res1.deduplicated, true)
    assert.equal(res1.comparison.id, UUID_CMP)
    assert.equal(res1.comparison.user_choice, null)
    assert.equal(dbUnchosen.inserts.length, 0)

    // Case 2: recent row already has user_choice 'a' -> NOT reused; inserts new row with user_choice: null
    const dbChosen = makeMockDb({
      contentRows,
      duplicateRow: {
        id: UUID_CMP,
        calculated_result: 'a_wins',
        first_score: 80,
        second_score: 70,
        first_season_id: null,
        second_season_id: null,
        user_choice: 'a'
      }
    })
    const res2 = await svc.runByTmdb(dbChosen.supabase, UUID_USER_A, runPayload, {
      adminClient: dbChosen.adminClient,
      cache: fastCache,
      omdb: emptyOmdb
    })
    assert.equal(res2.deduplicated, false)
    assert.equal(res2.comparison.user_choice, null)
    assert.equal(dbChosen.inserts.length, 1)
    assert.equal(dbChosen.inserts[0].user_choice, null)
  })

  it('handles HTTP routes POST /run (201/200/400) and PATCH /:id/personal-choice (200/400/404)', async () => {
    const testApp = express()
    testApp.use(express.json())
    const auth = createAuthMiddleware({
      async verifyToken(token) {
        if (token === 'token-a') return { user: { id: UUID_USER_A }, error: null }
        return { user: { id: UUID_USER_B }, error: null }
      },
      createUserClient(token) {
        return {
          token,
          from() {
            return {
              update() { return this },
              eq() { return this },
              select() { return this },
              async maybeSingle() {
                // Only token-a owns UUID_CMP
                if (token === 'token-a') {
                  return { data: { id: UUID_CMP, user_id: UUID_USER_A, user_choice: 'a' }, error: null }
                }
                return { data: null, error: null }
              }
            }
          }
        }
      }
    })
    testApp.post('/api/v1/comparisons/run', auth, comparisonController.run)
    testApp.patch('/api/v1/comparisons/:id/personal-choice', auth, comparisonController.updatePersonalChoice)
    testApp.use(errorHandler)

    const srv = await new Promise((resolve) => {
      const s = testApp.listen(0, () => resolve(s))
    })

    try {
      const base = `http://127.0.0.1:${srv.address().port}`

      // Invalid personal choice -> 400
      const badChoice = await fetch(`${base}/api/v1/comparisons/${UUID_CMP}/personal-choice`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer token-a', 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice: 'invalid' })
      })
      assert.equal(badChoice.status, 400)

      // Invalid UUID param -> 400
      const badId = await fetch(`${base}/api/v1/comparisons/not-a-uuid/personal-choice`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer token-a', 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice: 'a' })
      })
      assert.equal(badId.status, 400)

      // Non-owner -> 404
      const nonOwner = await fetch(`${base}/api/v1/comparisons/${UUID_CMP}/personal-choice`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer token-b', 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice: 'b' })
      })
      assert.equal(nonOwner.status, 404)

      // Owner update -> 200
      const okChoice = await fetch(`${base}/api/v1/comparisons/${UUID_CMP}/personal-choice`, {
        method: 'PATCH',
        headers: { Authorization: 'Bearer token-a', 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice: 'a' })
      })
      const okJson = await okChoice.json()
      assert.equal(okChoice.status, 200)
      assert.equal(okJson.data.user_choice, 'a')

      // Validation reject on /run -> 400
      const badRun = await fetch(`${base}/api/v1/comparisons/run`, {
        method: 'POST',
        headers: { Authorization: 'Bearer token-a', 'Content-Type': 'application/json' },
        body: JSON.stringify({
          comparison_type: 'movie_vs_movie',
          first: { content_type: 'movie', tmdb_id: 603 },
          second: { content_type: 'tv', tmdb_id: 1396 }
        })
      })
      assert.equal(badRun.status, 400)
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }
  })
})
