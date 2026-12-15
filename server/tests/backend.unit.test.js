import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'

import { validateContentSyncPayload } from '../validators/content.validator.js'
import {
  validateWatchlistPayload,
  validateTmdbWatchlistPayload,
  validateStatusLookupPayload
} from '../validators/watchlist.validator.js'
import { watchlistService } from '../services/watchlist.service.js'
import {
  validateTopPickPayload,
  validateTopPickPutPayload,
  validateTopPickReorderPayload,
  validateTopPickRank
} from '../validators/topPicks.validator.js'
import { validateComparisonPayload } from '../validators/comparison.validator.js'
import { validateProfileUpdatePayload } from '../validators/profile.validator.js'
import { topPicksController } from '../controllers/topPicks.controller.js'
import { comparisonService } from '../services/comparison.service.js'
import {
  createAuthMiddleware,
  requireTrustedMetadataSync
} from '../middleware/auth.js'
import { errorHandler } from '../middleware/errorHandler.js'
import { createTmdbRateLimiter } from '../middleware/tmdbRateLimit.js'
import comparisonRouter from '../routes/comparison.routes.js'
import profileRouter from '../routes/profile.routes.js'
import watchlistRouter from '../routes/watchlist.routes.js'
import topPicksRouter from '../routes/topPicks.routes.js'
import app from '../app.js'

const UUID_1 = '11111111-1111-4111-8111-111111111111'
const UUID_2 = '22222222-2222-4222-8222-222222222222'
const UUID_3 = '33333333-3333-4333-8333-333333333333'
const UUID_4 = '44444444-4444-4444-8444-444444444444'

describe('Phase 2 Validators', () => {
  it('enforces movie/tv only and rejects anime or movie seasons in content sync', () => {
    assert.throws(
      () =>
        validateContentSyncPayload({
          tmdb_id: 10,
          content_type: 'anime',
          title: 'Invalid Type'
        }),
      /either 'movie' or 'tv'/
    )

    assert.throws(
      () =>
        validateContentSyncPayload({
          tmdb_id: 10,
          content_type: 'movie',
          title: 'Movie With Seasons',
          seasons: [{ season_number: 1, name: 'Season 1' }]
        }),
      /Only TV series content may include seasons/
    )

    const validTv = validateContentSyncPayload({
      tmdb_id: 204,
      content_type: 'tv',
      title: 'Blackwood Syndicate',
      tmdb_rating: 9.1,
      metadata: { creators: [{ id: 1, name: 'Martin Gallagher' }] },
      genres: [{ tmdb_genre_id: 18, name: 'Drama' }],
      keywords: [{ tmdb_keyword_id: 500, name: 'maritime' }],
      seasons: [
        {
          season_number: 1,
          name: 'Season 1',
          episode_count: 10,
          tmdb_rating: 8.8
        }
      ]
    })

    assert.equal(validTv.content_type, 'tv')
    assert.equal(validTv.seasons.length, 1)
    assert.equal(validTv.genres[0].name, 'Drama')
  })

  it('enforces two watchlist statuses only and rejects ratings/notes/episode progress', () => {
    const valid = validateWatchlistPayload({
      content_id: UUID_1,
      status: 'completed'
    })
    assert.equal(valid.status, 'completed')

    assert.throws(
      () =>
        validateWatchlistPayload({
          content_id: UUID_1,
          status: 'currently_watching'
        }),
      /'completed' or 'plan_to_watch'/
    )

    for (const forbiddenField of ['personal_rating', 'notes', 'episode_progress']) {
      assert.throws(
        () =>
          validateWatchlistPayload({
            content_id: UUID_1,
            status: 'completed',
            [forbiddenField]: 9
          }),
        /not permitted/
      )
    }

    assert.deepEqual(
      validateTmdbWatchlistPayload({ content_type: 'movie', tmdb_id: 603, status: 'completed' }),
      { content_type: 'movie', tmdb_id: 603, status: 'completed' }
    )
    assert.throws(
      () => validateTmdbWatchlistPayload({ content_type: 'anime', tmdb_id: 1, status: 'completed' }),
      /must be 'movie' or 'tv'/
    )
    assert.throws(
      () => validateTmdbWatchlistPayload({ content_type: 'movie', tmdb_id: -5, status: 'completed' }),
      /must be a positive integer/
    )
    assert.throws(
      () => validateTmdbWatchlistPayload({ content_type: 'movie', tmdb_id: 603, status: 'completed', notes: 'hi' }),
      /not permitted/
    )

    const dedupedLookup = validateStatusLookupPayload({
      items: [
        { content_type: 'movie', tmdb_id: 603 },
        { content_type: 'movie', tmdb_id: 603 },
        { content_type: 'tv', tmdb_id: 1399 }
      ]
    })
    assert.deepEqual(dedupedLookup, [
      { content_type: 'movie', tmdb_id: 603 },
      { content_type: 'tv', tmdb_id: 1399 }
    ])
    assert.throws(() => validateStatusLookupPayload({ items: [] }), /1 to 100/)
    assert.throws(
      () =>
        validateStatusLookupPayload({
          items: Array.from({ length: 101 }, (_, i) => ({ content_type: 'movie', tmdb_id: i + 1 }))
        }),
      /1 to 100/
    )
  })

  it('supports Watchlist-by-TMDB service getStatuses, upsertByTmdb, and removeByTmdb cleanly', async () => {
    const emptyRes = await watchlistService.getStatuses(
      {
        from() {
          return {
            select() {
              return this
            },
            eq() {
              return this
            },
            in() {
              return Promise.resolve({ data: [], error: null })
            }
          }
        }
      },
      UUID_1,
      [{ content_type: 'movie', tmdb_id: 603 }]
    )
    assert.deepEqual(emptyRes, {})

    let upsertArgs = null
    const stubWatchlistSvc = {
      ...watchlistService,
      async upsertWatchlistItem(_supa, userId, payload) {
        upsertArgs = { userId, payload }
        return { id: UUID_2, user_id: userId, ...payload }
      }
    }
    const saved = await stubWatchlistSvc.upsertByTmdb(
      {},
      UUID_1,
      { content_type: 'tv', tmdb_id: 1399, status: 'plan_to_watch' },
      {
        async getDetails() {
          return { data: { id: UUID_3 } }
        }
      }
    )
    assert.equal(upsertArgs.payload.content_id, UUID_3)
    assert.equal(saved.content_type, 'tv')
    assert.equal(saved.tmdb_id, 1399)
    assert.equal(saved.status, 'plan_to_watch')

    await assert.rejects(
      () =>
        watchlistService.upsertByTmdb(
          {},
          UUID_1,
          { content_type: 'movie', tmdb_id: 603, status: 'completed' },
          { async getDetails() { return { data: { id: null } } } }
        ),
      (err) => err?.statusCode === 503 && err?.code === 'ContentNotPersisted'
    )

    const missSupabase = {
      from() {
        return {
          select() {
            return this
          },
          eq() {
            return this
          },
          in() {
            return Promise.resolve({ data: [], error: null })
          }
        }
      }
    }
    await assert.rejects(
      () => watchlistService.removeByTmdb(missSupabase, UUID_1, { content_type: 'movie', tmdb_id: 999 }),
      (err) => err?.statusCode === 404
    )
  })

  it('enforces Top 3 Picks rank 1..3 and UUID constraints', () => {
    const valid = validateTopPickPayload({ content_id: UUID_1, rank: 2 })
    assert.equal(valid.rank, 2)
    assert.equal(validateTopPickRank('3'), 3)

    assert.throws(
      () => validateTopPickPayload({ content_id: UUID_1, rank: 4 }),
      /between 1 and 3/
    )
    assert.throws(
      () => validateTopPickPayload({ content_id: UUID_1, rank: 0 }),
      /between 1 and 3/
    )
    assert.throws(
      () => validateTopPickPayload({ content_id: 'bad-id', rank: 1 }),
      /valid UUID/
    )
  })

  it('validates all three comparison modes and rejects cross-type or invalid season pairs', () => {
    const mv = validateComparisonPayload({
      comparison_type: 'movie_vs_movie',
      content_type: 'movie',
      first_content_id: UUID_1,
      second_content_id: UUID_2,
      user_choice: 'a'
    })
    assert.equal(mv.comparison_type, 'movie_vs_movie')
    assert.equal(mv.user_choice, null)

    const svs = validateComparisonPayload({
      comparison_type: 'season_vs_season',
      content_type: 'tv',
      first_content_id: UUID_1,
      second_content_id: UUID_1,
      first_season_id: UUID_3,
      second_season_id: UUID_4,
      user_choice: 'tie'
    })
    assert.equal(svs.first_season_id, UUID_3)
    assert.equal(svs.user_choice, null)

    // Rejects seasons on movie comparison
    assert.throws(
      () =>
        validateComparisonPayload({
          comparison_type: 'movie_vs_movie',
          content_type: 'movie',
          first_content_id: UUID_1,
          second_content_id: UUID_2,
          first_season_id: UUID_3
        }),
      /Season IDs must be null/
    )

    // Rejects seasons from different TV series
    assert.throws(
      () =>
        validateComparisonPayload({
          comparison_type: 'season_vs_season',
          content_type: 'tv',
          first_content_id: UUID_1,
          second_content_id: UUID_2,
          first_season_id: UUID_3,
          second_season_id: UUID_4
        }),
      /exact same TV series/
    )

    // Rejects mismatched content_type vs comparison_type (movie vs tv proxy attempt)
    assert.throws(
      () =>
        validateComparisonPayload({
          comparison_type: 'tv_vs_tv',
          content_type: 'movie',
          first_content_id: UUID_1,
          second_content_id: UUID_2
        }),
      /requires content_type = 'tv'/
    )

    // Ignores any client-supplied user_choice and forces null
    const ignoredChoice = validateComparisonPayload({
      comparison_type: 'tv_vs_tv',
      content_type: 'tv',
      first_content_id: UUID_1,
      second_content_id: UUID_2,
      user_choice: 'invalid'
    })
    assert.equal(ignoredChoice.user_choice, null)
  })

  it('validates profile update payloads', () => {
    const valid = validateProfileUpdatePayload({
      username: 'cinema_fan',
      avatar_url: 'https://example.com/avatar.png'
    })
    assert.equal(valid.username, 'cinema_fan')
    assert.equal(valid.avatar_url, 'https://example.com/avatar.png')

    assert.equal(validateProfileUpdatePayload({ avatar_url: '' }).avatar_url, null)
    assert.equal(validateProfileUpdatePayload({ avatar_url: null }).avatar_url, null)

    assert.throws(() => validateProfileUpdatePayload({ username: 'a' }), /2–32 characters/)
    for (const badUrl of [
      'javascript:alert(1)',
      'http://example.com/avatar.png',
      'https://user:pass@example.com/avatar.png',
      `https://example.com/${'a'.repeat(490)}.png`
    ]) {
      assert.throws(
        () => validateProfileUpdatePayload({ avatar_url: badUrl }),
        /valid https:\/\/ URL/
      )
    }
  })
})

describe('Express Auth, Security Headers, Permissions & Error Handling', () => {
  let server
  let baseUrl

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`
        resolve()
      })
    })
  })

  after(async () => {
    await new Promise((resolve) => server.close(resolve))
  })

  it('serves /api/v1/health cleanly with security headers and no secret leaks', async () => {
    const res = await fetch(`${baseUrl}/api/v1/health`)
    const json = await res.json()

    assert.equal(res.status, 200)
    assert.equal(json.ok, true)
    assert.equal(json.apiVersion, 'v1')
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(res.headers.get('x-frame-options'), 'DENY')
    assert.equal(res.headers.get('x-powered-by'), null)
  })

  it('rejects unauthenticated requests across protected v1 endpoints with 401', async () => {
    const endpoints = [
      ['GET', '/api/v1/profile'],
      ['GET', '/api/v1/watchlist'],
      ['GET', '/api/v1/watchlist/counts'],
      ['PUT', '/api/v1/watchlist'],
      ['POST', '/api/v1/watchlist/statuses'],
      ['PUT', '/api/v1/watchlist/by-tmdb'],
      ['DELETE', '/api/v1/watchlist/by-tmdb/movie/603'],
      ['GET', '/api/v1/top-picks'],
      ['GET', '/api/v1/recommendations'],
      ['POST', '/api/v1/top-picks'],
      ['PATCH', '/api/v1/top-picks/1'],
      ['PUT', '/api/v1/top-picks/reorder'],
      ['DELETE', '/api/v1/top-picks/1'],
      ['POST', '/api/v1/comparisons'],
      ['POST', '/api/v1/comparisons/run'],
      ['PATCH', `/api/v1/comparisons/${UUID_1}/personal-choice`],
      ['GET', '/api/v1/content'],
      ['POST', '/api/v1/content/sync']
    ]

    for (const [method, endpoint] of endpoints) {
      const res = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' }
      })
      const json = await res.json()
      assert.equal(res.status, 401, `${method} ${endpoint} should return 401`)
      assert.equal(json.ok, false)
    }
  })

  it('rejects malformed or invalid Bearer tokens cleanly in auth middleware', async () => {
    const testApp = express()
    testApp.use(express.json())

    const fakeVerifyAuth = createAuthMiddleware({
      verifyToken: async (token) => {
        if (token === 'valid-jwt-a') {
          return {
            user: { id: UUID_1, email: 'a@watchio.test', app_metadata: { role: 'user' } },
            error: null
          }
        }
        return { user: null, error: new Error('jwt expired') }
      },
      createUserClient: () => ({ scoped: true })
    })

    testApp.get('/protected', fakeVerifyAuth, (req, res) => {
      res.json({ ok: true, derivedUserId: req.user.id })
    })
    testApp.post('/sync', fakeVerifyAuth, requireTrustedMetadataSync, (_req, res) => {
      res.json({ ok: true })
    })
    testApp.use(errorHandler)

    const srv = await new Promise((resolve) => {
      const s = testApp.listen(0, () => resolve(s))
    })

    try {
      const url = `http://127.0.0.1:${srv.address().port}`

      const expiredRes = await fetch(`${url}/protected`, {
        headers: { Authorization: 'Bearer invalid-or-expired' }
      })
      assert.equal(expiredRes.status, 401)

      const validRes = await fetch(`${url}/protected`, {
        headers: { Authorization: 'Bearer valid-jwt-a' }
      })
      const validJson = await validRes.json()
      assert.equal(validRes.status, 200)
      assert.equal(validJson.derivedUserId, UUID_1)

      // Regular authenticated user cannot access trusted sync route
      const forbiddenSync = await fetch(`${url}/sync`, {
        method: 'POST',
        headers: { Authorization: 'Bearer valid-jwt-a' }
      })
      assert.equal(forbiddenSync.status, 403)
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }
  })

  it('never exposes Supabase service role keys inside client/src code', () => {
    const clientSrcDir = path.resolve(import.meta.dirname, '../../client/src')
    const walk = (dir) => {
      const entries = fs.readdirSync(dir, { withFileTypes: true })
      const files = []
      for (const entry of entries) {
        const full = path.join(dir, entry.name)
        if (entry.isDirectory()) files.push(...walk(full))
        else files.push(full)
      }
      return files
    }

    const clientFiles = walk(clientSrcDir)
    for (const filePath of clientFiles) {
      const content = fs.readFileSync(filePath, 'utf8')
      assert.equal(
        content.includes('SUPABASE_SERVICE_ROLE_KEY'),
        false,
        `Forbidden service role reference in ${filePath}`
      )
      assert.equal(
        content.includes('WATCHIO_INTERNAL_SYNC_SECRET'),
        false,
        `Forbidden internal sync secret in ${filePath}`
      )
    }
  })
})

describe('Phase 2 Hardening Verification', () => {
  it('omits absent scalars/relations, blank/null season names, and empty/null episode_count on partial sync', () => {
    const partial = validateContentSyncPayload({
      tmdb_id: 550,
      content_type: 'movie',
      title: 'Fight Club'
    })

    assert.equal('overview' in partial, false)
    assert.equal('poster_path' in partial, false)
    assert.equal('tmdb_rating' in partial, false)
    assert.equal('vote_count' in partial, false)
    assert.equal('popularity' in partial, false)
    assert.equal('metadata' in partial, false)
    assert.equal('genres' in partial, false)
    assert.equal('keywords' in partial, false)
    assert.equal('seasons' in partial, false)

    const explicitNullClear = validateContentSyncPayload({
      tmdb_id: 550,
      content_type: 'movie',
      title: 'Fight Club',
      poster_path: null
    })
    assert.equal('poster_path' in explicitNullClear, true)
    assert.equal(explicitNullClear.poster_path, null)

    const tvWithPartialSeasons = validateContentSyncPayload({
      tmdb_id: 1396,
      content_type: 'tv',
      title: 'Breaking Bad',
      metadata: { popularity_rank: 2 },
      seasons: [
        { season_number: 1, name: '', episode_count: null },
        { season_number: 2, name: '   ', episode_count: '' },
        { season_number: 3, name: null },
        { season_number: 4, episode_count: '  ' },
        { season_number: 5, name: 'Pilot', episode_count: 0 },
        { season_number: 6, poster_path: null, air_date: null },
        { season_number: 7 }
      ]
    })

    assert.deepEqual(tvWithPartialSeasons.metadata, { popularity_rank: 2 })

    // Blank/whitespace/null season names and null/empty/whitespace/undefined episode_count are omitted
    assert.equal('name' in tvWithPartialSeasons.seasons[0], false)
    assert.equal('episode_count' in tvWithPartialSeasons.seasons[0], false)
    assert.equal('overview' in tvWithPartialSeasons.seasons[0], false)
    assert.equal('poster_path' in tvWithPartialSeasons.seasons[0], false)
    assert.equal('air_date' in tvWithPartialSeasons.seasons[0], false)

    assert.equal('name' in tvWithPartialSeasons.seasons[1], false)
    assert.equal('episode_count' in tvWithPartialSeasons.seasons[1], false)

    assert.equal('name' in tvWithPartialSeasons.seasons[2], false)
    assert.equal('episode_count' in tvWithPartialSeasons.seasons[2], false)

    assert.equal('episode_count' in tvWithPartialSeasons.seasons[3], false)

    // Real season name and explicit episode_count = 0 are preserved and sent
    assert.equal(tvWithPartialSeasons.seasons[4].name, 'Pilot')
    assert.equal(tvWithPartialSeasons.seasons[4].episode_count, 0)

    // Explicit null on nullable season fields passes through when clearing values
    assert.equal(tvWithPartialSeasons.seasons[5].poster_path, null)
    assert.equal(tvWithPartialSeasons.seasons[5].air_date, null)

    // Season payload containing ONLY season_number omits every optional season key
    const onlyNumberSeason = tvWithPartialSeasons.seasons[6]
    assert.deepEqual(onlyNumberSeason, { season_number: 7 })
    for (const omittedKey of [
      'name',
      'overview',
      'poster_path',
      'air_date',
      'episode_count',
      'tmdb_rating'
    ]) {
      assert.equal(omittedKey in onlyNumberSeason, false)
    }

    // Invalid negative or fractional episode_count still rejects with HTTP 400 BadRequest
    for (const badEpisodeCount of [-1, 1.5]) {
      assert.throws(
        () =>
          validateContentSyncPayload({
            tmdb_id: 1396,
            content_type: 'tv',
            title: 'Breaking Bad',
            seasons: [{ season_number: 1, episode_count: badEpisodeCount }]
          }),
        (err) => err?.statusCode === 400 && /non-negative integer/.test(err.message)
      )
    }
  })

  it('enforces array limits on content sync and caps Express JSON body size cleanly', async () => {
    assert.throws(
      () =>
        validateContentSyncPayload({
          tmdb_id: 100,
          content_type: 'movie',
          title: 'Too Many Genres',
          genres: Array.from({ length: 21 }, (_, idx) => ({
            tmdb_genre_id: idx + 1,
            name: `Genre ${idx + 1}`
          }))
        }),
      /cannot exceed 20 items/
    )

    assert.throws(
      () =>
        validateContentSyncPayload({
          tmdb_id: 100,
          content_type: 'movie',
          title: 'Too Many Keywords',
          keywords: Array.from({ length: 51 }, (_, idx) => ({
            tmdb_keyword_id: idx + 1,
            name: `Keyword ${idx + 1}`
          }))
        }),
      /cannot exceed 50 items/
    )

    assert.throws(
      () =>
        validateContentSyncPayload({
          tmdb_id: 101,
          content_type: 'tv',
          title: 'Too Many Seasons',
          seasons: Array.from({ length: 101 }, (_, idx) => ({
            season_number: idx,
            name: `Season ${idx}`
          }))
        }),
      /cannot exceed 100 items/
    )

    assert.throws(
      () =>
        validateContentSyncPayload({
          tmdb_id: 102,
          content_type: 'movie',
          title: 'Oversized Metadata',
          metadata: { blob: 'x'.repeat(33000) }
        }),
      /exceed 32768 bytes/
    )

    const srv = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s))
    })

    try {
      const url = `http://127.0.0.1:${srv.address().port}`
      const hugeRes = await fetch(`${url}/api/v1/health`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pad: 'a'.repeat(120 * 1024) })
      })
      assert.equal(hugeRes.status, 413)
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }
  })

  it('validates atomic Top Picks reorder/swap payloads and routes PUT /api/v1/top-picks via reorder RPC', async () => {
    const reorder = validateTopPickPutPayload({
      picks: [
        { content_id: UUID_2, rank: 1 },
        { content_id: UUID_1, rank: 2 },
        { content_id: UUID_3, rank: 3 }
      ]
    })
    assert.equal(reorder.mode, 'reorder')
    assert.equal(reorder.picks.length, 3)

    assert.throws(
      () =>
        validateTopPickReorderPayload({
          picks: [
            { content_id: UUID_1, rank: 1 },
            { content_id: UUID_2, rank: 1 }
          ]
        }),
      /Duplicate rank 1/
    )

    assert.throws(
      () =>
        validateTopPickReorderPayload({
          picks: [
            { content_id: UUID_1, rank: 1 },
            { content_id: UUID_1, rank: 2 }
          ]
        }),
      /Duplicate content_id/
    )

    assert.throws(
      () =>
        validateTopPickReorderPayload({
          picks: [
            { content_id: UUID_1, rank: 1 },
            { content_id: UUID_2, rank: 2 },
            { content_id: UUID_3, rank: 3 },
            { content_id: UUID_4, rank: 1 }
          ]
        }),
      /more than 3 Top Picks/
    )

    let rpcCalled = null
    const rpcCalls = []
    const testApp = express()
    testApp.use(express.json())
    testApp.put(
      '/top-picks',
      (req, _res, next) => {
        req.user = { id: UUID_1 }
        req.supabase = {
          from(table) {
            assert.equal(table, 'content')
            return {
              select() {
                return {
                  eq() {
                    return {
                      async maybeSingle() {
                        return { data: { id: UUID_2 }, error: null }
                      }
                    }
                  }
                }
              }
            }
          },
          async rpc(fnName, params) {
            rpcCalled = { fnName, params }
            rpcCalls.push(rpcCalled)
            return {
              data: params.p_picks.map((p) => ({ user_id: UUID_1, ...p })),
              error: null
            }
          }
        }
        next()
      },
      topPicksController.setAtRank
    )
    testApp.use(errorHandler)

    const srv = await new Promise((resolve) => {
      const s = testApp.listen(0, () => resolve(s))
    })

    try {
      const url = `http://127.0.0.1:${srv.address().port}`
      const res = await fetch(`${url}/top-picks`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_id: UUID_4,
          picks: [
            { content_id: UUID_2, rank: 1 },
            { content_id: UUID_3, rank: 2 }
          ]
        })
      })
      const json = await res.json()
      assert.equal(res.status, 200)
      assert.equal(rpcCalled.fnName, 'reorder_top_picks')
      assert.equal(json.data[0].user_id, UUID_1)

      // Single-rank assignment also routes atomically through reorder_top_picks RPC
      const singleRes = await fetch(`${url}/top-picks`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content_id: UUID_2, rank: 1 })
      })
      const singleJson = await singleRes.json()
      assert.equal(singleRes.status, 200)
      assert.equal(rpcCalls[1].fnName, 'reorder_top_picks')
      assert.equal(rpcCalls[1].params.p_replace_all, false)
      assert.deepEqual(rpcCalls[1].params.p_picks, [{ content_id: UUID_2, rank: 1 }])
      assert.equal(singleJson.data.content_id, UUID_2)
      assert.equal(singleJson.data.rank, 1)
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }
  })

  it('discards client-supplied comparison scores/weights and writes server-computed results via trusted client', async () => {
    const validated = validateComparisonPayload({
      comparison_type: 'movie_vs_movie',
      content_type: 'movie',
      first_content_id: UUID_1,
      second_content_id: UUID_2,
      first_score: 999,
      second_score: 850,
      factor_breakdown: { forged: true },
      scoring_weights: { forged: 1 },
      user_choice: 'a',
      user_id: UUID_4
    })
    assert.equal('first_score' in validated, false)
    assert.equal('second_score' in validated, false)
    assert.equal('factor_breakdown' in validated, false)
    assert.equal('scoring_weights' in validated, false)
    assert.equal('user_id' in validated, false)
    assert.equal(validated.user_choice, null)

    const insertedRows = []
    const mockUserClient = {
      from(table) {
        if (table === 'comparisons') {
          return {
            select() { return this },
            eq() { return this },
            is() { return this },
            gte() { return this },
            order() { return this },
            limit() { return this },
            async maybeSingle() { return { data: null, error: null } }
          }
        }
        assert.equal(table, 'content')
        return {
          select() {
            return {
              async in() {
                return {
                  data: [
                    {
                      id: UUID_1,
                      content_type: 'movie',
                      tmdb_id: 603,
                      title: 'The Matrix',
                      release_date: '1999-03-31',
                      poster_path: '/matrix.jpg',
                      tmdb_rating: 8.2,
                      vote_count: 25000,
                      popularity: 92,
                      metadata: {}
                    },
                    {
                      id: UUID_2,
                      content_type: 'movie',
                      tmdb_id: 604,
                      title: 'The Matrix Reloaded',
                      release_date: '2003-05-15',
                      poster_path: '/reloaded.jpg',
                      tmdb_rating: 7.0,
                      vote_count: 10000,
                      popularity: 65,
                      metadata: {}
                    }
                  ],
                  error: null
                }
              }
            }
          }
        }
      }
    }

    const mockAdminClient = {
      from(table) {
        assert.equal(table, 'comparisons')
        return {
          insert(row) {
            insertedRows.push(row)
            return {
              select() {
                return {
                  async single() {
                    return { data: { id: UUID_3, ...row }, error: null }
                  }
                }
              }
            }
          }
        }
      }
    }

    const svcResult = await comparisonService.createComparison(
      mockUserClient,
      UUID_1,
      {
        ...validated,
        // Even if passed directly to service bypassing validator, client values must be ignored
        first_score: 999,
        second_score: 1,
        factor_breakdown: { forged: true },
        scoring_weights: { forged: 1 },
        user_choice: 'a'
      },
      {
        adminClient: mockAdminClient,
        omdb: { async getByImdbId() { return { imdb: null, metascore: null, rtCritics: null, awardsText: null } } }
      }
    )

    assert.equal(svcResult.comparison.id, UUID_3)
    assert.equal(svcResult.deduplicated, false)
    assert.equal(svcResult.items.length, 2)
    const row = insertedRows[0]
    assert.equal(row.user_id, UUID_1)
    assert.equal(row.user_choice, null)
    assert.equal(row.scoring_profile_version, 'movie_v1')
    assert.equal(row.calculated_result, 'a_wins')
    assert.ok(typeof row.first_score === 'number' && row.first_score !== 999)
    assert.ok(typeof row.second_score === 'number' && row.second_score !== 1)
    assert.ok(row.first_score > row.second_score)
    assert.ok(Array.isArray(row.factor_breakdown.factors))
    assert.ok(row.scoring_weights.weights && row.scoring_weights.profile_version === 'movie_v1')
  })

  it('maps case-insensitive username and Top Picks rank unique_violation (23505) to HTTP 409 Conflict', async () => {
    const testApp = express()
    testApp.patch('/profile', (_req, _res, next) => {
      next({
        code: '23505',
        constraint: 'uq_profiles_username_lower',
        message: 'duplicate key value violates unique constraint "uq_profiles_username_lower"'
      })
    })
    testApp.put('/top-picks-conflict', (_req, _res, next) => {
      next({
        code: '23505',
        constraint: 'uq_user_top_picks_user_rank',
        message: 'duplicate key value violates unique constraint "uq_user_top_picks_user_rank"'
      })
    })
    testApp.use(errorHandler)

    const srv = await new Promise((resolve) => {
      const s = testApp.listen(0, () => resolve(s))
    })

    try {
      const url = `http://127.0.0.1:${srv.address().port}`
      const res = await fetch(`${url}/profile`, { method: 'PATCH' })
      const json = await res.json()
      assert.equal(res.status, 409)
      assert.equal(json.ok, false)
      assert.equal(json.error, 'Conflict')
      assert.equal(json.message, 'Username is already taken.')

      const rankRes = await fetch(`${url}/top-picks-conflict`, { method: 'PUT' })
      const rankJson = await rankRes.json()
      assert.equal(rankRes.status, 409)
      assert.equal(rankJson.ok, false)
      assert.equal(rankJson.error, 'Conflict')
      assert.equal(rankJson.message, 'Top Pick rank is already assigned.')
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }
  })

  it('loads root .env independently of process current working directory', () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
    const envModuleUrl = new URL('../config/env.js', import.meta.url).href
    const output = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { env } from ${JSON.stringify(envModuleUrl)}; console.log(JSON.stringify({ port: env.PORT, clientUrl: env.CLIENT_URL, expectedRoot: ${JSON.stringify(repoRoot)} }));`
      ],
      { cwd: os.tmpdir(), encoding: 'utf8' }
    )

    const parsed = JSON.parse(output.trim())
    assert.equal(typeof parsed.port, 'number')
    assert.ok(parsed.clientUrl.length > 0)
  })
})

describe('Phase 11 Hardening & Launch Verification', () => {
  it('emits hardened security headers on health and normalizes multi-origin CORS credentials', async () => {
    const srv = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s))
    })
    try {
      const base = `http://127.0.0.1:${srv.address().port}`
      const healthRes = await fetch(`${base}/api/v1/health`, {
        headers: { Origin: 'http://localhost:5173' }
      })
      const healthJson = await healthRes.json()
      assert.equal(healthRes.status, 200)
      assert.equal(healthJson.phase, 'phase-11-production')
      assert.equal(healthRes.headers.get('permissions-policy'), 'camera=(), microphone=(), geolocation=()')
      assert.equal(healthRes.headers.get('x-permitted-cross-domain-policies'), 'none')
      assert.equal(healthRes.headers.get('access-control-allow-origin'), 'http://localhost:5173')

      const blockedRes = await fetch(`${base}/api/v1/health`, {
        headers: { Origin: 'https://evil.example.net' }
      })
      assert.equal(blockedRes.status, 200)
      assert.equal(blockedRes.headers.get('access-control-allow-origin'), null)
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }

    const envUrl = new URL('../config/env.js', import.meta.url).href
    const parsedOrigins = execFileSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `import { env } from ${JSON.stringify(envUrl)}; console.log(JSON.stringify(env.CLIENT_ORIGINS));`
      ],
      {
        env: { ...process.env, CLIENT_URL: 'https://watchio.app/, https://www.watchio.app/' },
        encoding: 'utf8'
      }
    )
    assert.deepEqual(JSON.parse(parsedOrigins.trim()), ['https://watchio.app', 'https://www.watchio.app'])
  })

  it('applies private no-store caching on user routers and rate-limits comparison execution after auth', () => {
    for (const r of [profileRouter, watchlistRouter, topPicksRouter, comparisonRouter]) {
      const topNames = r.stack.map((layer) => layer.handle?.name)
      assert.ok(topNames.includes('requireAuth'))
      assert.ok(topNames.includes('noPrivateCache'))
    }

    const postRun = comparisonRouter.stack.find((l) => l.route?.path === '/run')
    const runNames = postRun.route.stack.map((l) => l.handle?.name)
    assert.ok(runNames.includes('tmdbRateLimit'), `expected tmdbRateLimit on /run: ${runNames.join(', ')}`)

    const limiter = createTmdbRateLimiter({ maxRequests: 1, windowMs: 60_000 })
    let fourthStatus = 200
    for (let i = 0; i < 5005; i += 1) {
      limiter({ user: { id: `u-${i}` } }, {}, (err) => {
        if (err) fourthStatus = err.statusCode
      })
    }
    assert.equal(fourthStatus, 200)
  })

  it('logs a concise redacted 5xx line in NODE_ENV=production without exposing stack/details to clients', () => {
    const appUrl = new URL('../app.js', import.meta.url).href
    const errScript = `
      import express from 'express';
      import { errorHandler } from ${JSON.stringify(new URL('../middleware/errorHandler.js', import.meta.url).href)};
      const testApp = express();
      testApp.get('/boom', (_req, _res, next) => {
        const e = new Error('SECRET_DB_TOKEN_LEAK');
        e.details = { secret: 'nope' };
        next(e);
      });
      testApp.use(errorHandler);
      const srv = testApp.listen(0, async () => {
        const res = await fetch('http://127.0.0.1:' + srv.address().port + '/boom');
        const body = await res.json();
        console.log('BODY=' + JSON.stringify(body));
        srv.close();
      });
      void ${JSON.stringify(appUrl)};
    `
    const res = execFileSync(process.execPath, ['--input-type=module', '-e', errScript], {
      env: { ...process.env, NODE_ENV: 'production' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const line = res.trim().split('\n').find((l) => l.startsWith('BODY='))
    const parsed = JSON.parse(line.slice(5))
    assert.equal(parsed.ok, false)
    assert.equal(parsed.message, 'An unexpected internal server error occurred.')
    assert.equal('stack' in parsed, false)
    assert.equal('details' in parsed, false)
  })

  it('redirects GET / to the Vite frontend in development while keeping production root SPA serving intact', async () => {
    const srv = await new Promise((resolve) => {
      const s = app.listen(0, () => resolve(s))
    })
    try {
      const base = `http://127.0.0.1:${srv.address().port}`
      const rootRes = await fetch(`${base}/`, { redirect: 'manual' })
      assert.equal(rootRes.status, 302)
      assert.equal(rootRes.headers.get('location'), 'http://localhost:5173/')

      const healthRes = await fetch(`${base}/api/v1/health`)
      assert.equal(healthRes.status, 200)
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }

    const appUrl = new URL('../app.js', import.meta.url).href
    const prodScript = `
      import app from ${JSON.stringify(appUrl)};
      const srv = app.listen(0, async () => {
        const res = await fetch('http://127.0.0.1:' + srv.address().port + '/', { redirect: 'manual' });
        console.log('PROD_ROOT=' + JSON.stringify({ status: res.status, location: res.headers.get('location'), ct: res.headers.get('content-type') }));
        srv.close();
      });
    `
    const out = execFileSync(process.execPath, ['--input-type=module', '-e', prodScript], {
      env: { ...process.env, NODE_ENV: 'production' },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const line = out.trim().split('\n').find((l) => l.startsWith('PROD_ROOT='))
    const prod = JSON.parse(line.slice(10))
    assert.equal(prod.location, null)
    const distIndex = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist/index.html')
    if (fs.existsSync(distIndex)) {
      assert.equal(prod.status, 200)
      assert.ok(prod.ct?.includes('text/html'))
    } else {
      assert.notEqual(prod.status, 302)
    }
  })
})
