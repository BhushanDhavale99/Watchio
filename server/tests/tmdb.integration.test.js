import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import dotenv from 'dotenv'
import { createClient } from '@supabase/supabase-js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
dotenv.config({ path: path.resolve(__dirname, '../../.env') })

const hasSupabase =
  Boolean(process.env.SUPABASE_URL?.trim()) &&
  Boolean(process.env.SUPABASE_ANON_KEY?.trim()) &&
  Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim())

describe('TMDB + Supabase Metadata Cache Integration Tests', () => {
  if (!hasSupabase) {
    it('requires live Supabase credentials in root .env', () => {
      assert.fail('Missing SUPABASE_URL, SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY.')
    })
    return
  }

  const runSuffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`
  const baseTmdbId = 9500000 + Math.floor(Math.random() * 400000)
  const movieId = baseTmdbId + 1
  const movieConcurrentId = baseTmdbId + 2
  const tvId = baseTmdbId + 3
  const animeMovieId = baseTmdbId + 4
  const animeTvId = baseTmdbId + 5
  const uncachedListMovieId = baseTmdbId + 6
  const coldWatchlistMovieId = baseTmdbId + 7
  const missingId = baseTmdbId + 99

  // Phase 9 isolated IDs & mock catalog
  const recSeedIds = [baseTmdbId + 201, baseTmdbId + 202, baseTmdbId + 203]
  const recPlanId = baseTmdbId + 204
  const recTopId = baseTmdbId + 205
  const recCandIds = [
    baseTmdbId + 211,
    baseTmdbId + 212,
    baseTmdbId + 213,
    baseTmdbId + 214,
    baseTmdbId + 215
  ]
  const recKeywordIds = [baseTmdbId + 251, baseTmdbId + 252, baseTmdbId + 253, baseTmdbId + 254]

  const makeRecDetail = (id, title, genres, keywords, rating = 8.4, votes = 1800) => ({
    id,
    title,
    original_title: title,
    overview: `Mock Phase 9 overview for ${title}`,
    release_date: '2021-06-15',
    runtime: 124,
    original_language: 'en',
    vote_average: rating,
    vote_count: votes,
    popularity: 85,
    poster_path: `/poster-${id}.jpg`,
    backdrop_path: `/backdrop-${id}.jpg`,
    status: 'Released',
    genres,
    keywords: { keywords },
    credits: {
      cast: [{ id: 5001, name: 'Test Lead', character: 'Lead', profile_path: null, order: 0 }],
      crew: [{ id: 6001, name: 'Test Director', job: 'Director' }]
    }
  })

  // Uses genres already present in mock /genre/movie/list (28 Action, 18 Drama)
  const recCatalog = new Map([
    [
      recSeedIds[0],
      makeRecDetail(
        recSeedIds[0],
        `Orbital Echo ${runSuffix}`,
        [
          { id: 28, name: 'Action' },
          { id: 18, name: 'Drama' }
        ],
        [
          { id: recKeywordIds[0], name: `rec-space-${runSuffix}` },
          { id: recKeywordIds[1], name: `rec-timeloop-${runSuffix}` }
        ],
        8.5,
        2200
      )
    ],
    [
      recSeedIds[1],
      makeRecDetail(
        recSeedIds[1],
        `Deep Horizon ${runSuffix}`,
        [{ id: 28, name: 'Action' }],
        [
          { id: recKeywordIds[0], name: `rec-space-${runSuffix}` },
          { id: recKeywordIds[2], name: `rec-survival-${runSuffix}` }
        ],
        8.3,
        1900
      )
    ],
    [
      recSeedIds[2],
      makeRecDetail(
        recSeedIds[2],
        `Signal Zero ${runSuffix}`,
        [
          { id: 28, name: 'Action' },
          { id: 18, name: 'Drama' }
        ],
        [
          { id: recKeywordIds[1], name: `rec-timeloop-${runSuffix}` },
          { id: recKeywordIds[3], name: `rec-mystery-${runSuffix}` }
        ],
        8.1,
        1600
      )
    ],
    [
      recPlanId,
      makeRecDetail(
        recPlanId,
        `Planned Odyssey ${runSuffix}`,
        [{ id: 28, name: 'Action' }],
        [{ id: recKeywordIds[0], name: `rec-space-${runSuffix}` }],
        8.6,
        2500
      )
    ],
    [
      recTopId,
      makeRecDetail(
        recTopId,
        `Apex Singularity ${runSuffix}`,
        [
          { id: 28, name: 'Action' },
          { id: 18, name: 'Drama' }
        ],
        [
          { id: recKeywordIds[0], name: `rec-space-${runSuffix}` },
          { id: recKeywordIds[1], name: `rec-timeloop-${runSuffix}` }
        ],
        8.9,
        4100
      )
    ],
    [
      recCandIds[0],
      makeRecDetail(
        recCandIds[0],
        `Starlight Drift ${runSuffix}`,
        [
          { id: 28, name: 'Action' },
          { id: 18, name: 'Drama' }
        ],
        [
          { id: recKeywordIds[0], name: `rec-space-${runSuffix}` },
          { id: recKeywordIds[1], name: `rec-timeloop-${runSuffix}` }
        ],
        8.6,
        2600
      )
    ],
    [
      recCandIds[1],
      makeRecDetail(
        recCandIds[1],
        `Chrono Vault ${runSuffix}`,
        [{ id: 28, name: 'Action' }],
        [
          { id: recKeywordIds[1], name: `rec-timeloop-${runSuffix}` },
          { id: recKeywordIds[2], name: `rec-survival-${runSuffix}` }
        ],
        8.4,
        2100
      )
    ],
    [
      recCandIds[2],
      makeRecDetail(
        recCandIds[2],
        `Quiet Meridian ${runSuffix}`,
        [{ id: 18, name: 'Drama' }],
        [
          { id: recKeywordIds[0], name: `rec-space-${runSuffix}` },
          { id: recKeywordIds[3], name: `rec-mystery-${runSuffix}` }
        ],
        8.2,
        1750
      )
    ],
    [
      recCandIds[3],
      makeRecDetail(
        recCandIds[3],
        `Solaris North ${runSuffix}`,
        [{ id: 28, name: 'Action' }],
        [{ id: recKeywordIds[0], name: `rec-space-${runSuffix}` }],
        8.0,
        1400
      )
    ],
    [
      recCandIds[4],
      makeRecDetail(
        recCandIds[4],
        `Glass Orbit ${runSuffix}`,
        [{ id: 18, name: 'Drama' }],
        [{ id: recKeywordIds[1], name: `rec-timeloop-${runSuffix}` }],
        7.9,
        1300
      )
    ]
  ])

  const toRecListEntry = (d) => ({
    id: d.id,
    media_type: 'movie',
    title: d.title,
    release_date: d.release_date,
    poster_path: d.poster_path,
    vote_average: d.vote_average,
    vote_count: d.vote_count,
    popularity: d.popularity,
    original_language: d.original_language,
    genre_ids: d.genres.map((g) => g.id)
  })

  const admin = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  const anon = createClient(process.env.SUPABASE_URL, process.env.SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  })

  let mockTmdbServer = null
  let appServer = null
  let appBaseUrl = ''
  let testUser = null
  let accessToken = ''
  let secondUser = null
  let secondAccessToken = ''
  let expectedSchemaVersion = 2
  let failDetailsWith503 = false
  const hitCounts = new Map()
  const mockRequests = []
  const createdContentIds = new Set()

  function incrementHit(key) {
    hitCounts.set(key, (hitCounts.get(key) || 0) + 1)
  }

  before(async () => {
    // 1. Start mock TMDB server BEFORE importing env.js / app.js so env picks up mock base URL
    mockTmdbServer = http.createServer((req, res) => {
      const reqUrl = new URL(req.url, 'http://127.0.0.1')
      const pathname = reqUrl.pathname
      mockRequests.push({
        path: pathname,
        query: Object.fromEntries(reqUrl.searchParams.entries()),
        auth: req.headers.authorization || null
      })

      if (req.headers.authorization !== 'Bearer test-tmdb-integration-token') {
        res.writeHead(401, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status_message: 'Invalid API token' }))
        return
      }

      if (failDetailsWith503 && pathname === `/movie/${movieId}`) {
        incrementHit(`movie:${movieId}:fail`)
        res.writeHead(503, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ status_message: 'Upstream temporary failure' }))
        return
      }

      res.setHeader('Content-Type', 'application/json')

      if (pathname === `/movie/${movieId}`) {
        incrementHit(`movie:${movieId}`)
        res.end(
          JSON.stringify({
            id: movieId,
            title: `Cached Matrix ${runSuffix}`,
            original_title: `Cached Matrix ${runSuffix}`,
            overview: 'Mock TMDB detailed movie payload synced to Supabase.',
            release_date: '1999-03-31',
            poster_path: '/mock-matrix.jpg',
            backdrop_path: '/mock-matrix-bg.jpg',
            original_language: 'en',
            vote_average: 8.71,
            vote_count: 24000,
            popularity: 120.5,
            runtime: 136,
            tagline: 'Welcome to the Real World.',
            status: 'Released',
            imdb_id: 'tt0133093',
            genres: [{ id: 28, name: 'Action' }],
            keywords: {
              keywords: [{ id: baseTmdbId + 101, name: `mock-cyberpunk-${runSuffix}` }]
            },
            credits: {
              cast: [
                {
                  id: 6384,
                  name: 'Keanu Reeves',
                  character: 'Neo',
                  profile_path: '/keanu.jpg',
                  order: 0
                }
              ],
              crew: [{ id: 9339, name: 'Lana Wachowski', job: 'Director' }]
            }
          })
        )
        return
      }

      if (pathname === `/movie/${movieConcurrentId}`) {
        incrementHit(`movie:${movieConcurrentId}`)
        setTimeout(() => {
          res.end(
            JSON.stringify({
              id: movieConcurrentId,
              title: `Concurrent Movie ${runSuffix}`,
              release_date: '2024-06-01',
              original_language: 'en',
              vote_average: 7.9,
              vote_count: 850,
              genres: [{ id: 18, name: 'Drama' }],
              keywords: { keywords: [] },
              credits: { cast: [], crew: [] }
            })
          )
        }, 40)
        return
      }

      if (pathname === `/movie/${coldWatchlistMovieId}`) {
        incrementHit(`movie:${coldWatchlistMovieId}`)
        res.end(
          JSON.stringify({
            id: coldWatchlistMovieId,
            title: `Cold Watchlist Movie ${runSuffix}`,
            release_date: '2023-10-12',
            original_language: 'en',
            vote_average: 7.8,
            vote_count: 640,
            popularity: 42.1,
            runtime: 118,
            genres: [{ id: 28, name: 'Action' }],
            keywords: { keywords: [] },
            credits: { cast: [], crew: [{ id: 12, name: 'Director Cold', job: 'Director' }] }
          })
        )
        return
      }

      if (pathname === `/movie/${animeMovieId}`) {
        incrementHit(`movie:${animeMovieId}`)
        res.end(
          JSON.stringify({
            id: animeMovieId,
            title: 'Anime Movie Excluded',
            original_language: 'ja',
            origin_country: ['JP'],
            genres: [{ id: 16, name: 'Animation' }],
            keywords: { keywords: [{ id: 210024, name: 'anime' }] }
          })
        )
        return
      }

      if (pathname === `/tv/${tvId}`) {
        incrementHit(`tv:${tvId}`)
        res.end(
          JSON.stringify({
            id: tvId,
            name: `Integration Series ${runSuffix}`,
            original_name: `Integration Series ${runSuffix}`,
            overview: 'Series cached into Supabase with normalized seasons.',
            first_air_date: '2020-01-10',
            last_air_date: '2024-05-20',
            in_production: false,
            status: 'Ended',
            original_language: 'en',
            origin_country: ['US'],
            vote_average: 8.6,
            vote_count: 5400,
            popularity: 85.4,
            number_of_seasons: 2,
            number_of_episodes: 18,
            genres: [{ id: 18, name: 'Drama' }],
            keywords: { results: [] },
            credits: { cast: [], crew: [] },
            external_ids: { imdb_id: 'tt9999999' },
            seasons: [
              {
                id: baseTmdbId + 201,
                season_number: 1,
                name: 'Season 1',
                overview: 'First season.',
                poster_path: '/s1.jpg',
                air_date: '2020-01-10',
                episode_count: 8,
                vote_average: 8.4
              },
              {
                id: baseTmdbId + 202,
                season_number: 2,
                name: 'Season 2',
                overview: 'Second season.',
                poster_path: '/s2.jpg',
                air_date: '2022-02-15',
                episode_count: 10,
                vote_average: 8.9
              }
            ]
          })
        )
        return
      }

      if (pathname === `/tv/${animeTvId}`) {
        incrementHit(`tv:${animeTvId}`)
        res.end(
          JSON.stringify({
            id: animeTvId,
            name: 'Anime Series Excluded',
            original_language: 'ja',
            origin_country: ['JP'],
            genres: [{ id: 16, name: 'Animation' }],
            keywords: { results: [] }
          })
        )
        return
      }

      if (pathname === '/genre/movie/list') {
        incrementHit('genre:movie')
        res.end(
          JSON.stringify({
            genres: [
              { id: 28, name: 'Action' },
              { id: 16, name: 'Animation' },
              { id: 18, name: 'Drama' }
            ]
          })
        )
        return
      }

      if (pathname === '/genre/tv/list') {
        incrementHit('genre:tv')
        res.end(
          JSON.stringify({
            genres: [{ id: 18, name: 'Drama' }]
          })
        )
        return
      }

      if (pathname === '/search/multi') {
        res.end(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            total_results: 4,
            results: [
              { id: 10, media_type: 'person', name: 'Keanu Reeves' },
              {
                id: animeTvId,
                media_type: 'tv',
                name: 'Anime Hidden',
                genre_ids: [16],
                original_language: 'ja',
                origin_country: ['JP']
              },
              {
                id: movieId,
                media_type: 'movie',
                title: `Cached Matrix ${runSuffix}`,
                genre_ids: [28],
                vote_average: 8.7,
                vote_count: 24000
              },
              {
                id: uncachedListMovieId,
                media_type: 'movie',
                title: `Uncached List Title ${runSuffix}`,
                genre_ids: [18],
                vote_average: 7.4,
                vote_count: 500
              }
            ]
          })
        )
        return
      }

      if (pathname === '/trending/all/day') {
        res.end(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            total_results: 1,
            results: [
              {
                id: uncachedListMovieId,
                media_type: 'movie',
                title: `Trending Movie ${runSuffix}`,
                genre_ids: [28],
                vote_average: 7.5,
                vote_count: 900
              }
            ]
          })
        )
        return
      }

      if (pathname === '/discover/movie') {
        res.end(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            total_results: 1,
            results: [
              {
                id: uncachedListMovieId,
                title: `Discover Movie ${runSuffix}`,
                genre_ids: [18],
                vote_average: 8.1,
                vote_count: 420
              }
            ]
          })
        )
        return
      }

      if (pathname === '/discover/tv') {
        res.end(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            total_results: 1,
            results: [
              {
                id: tvId,
                name: `Discover Series ${runSuffix}`,
                genre_ids: [18],
                vote_average: 8.6,
                vote_count: 5400,
                popularity: 95
              }
            ]
          })
        )
        return
      }

      const recDetailMatch = /^\/movie\/(\d+)$/.exec(pathname)
      if (recDetailMatch && recCatalog.has(Number(recDetailMatch[1]))) {
        res.end(JSON.stringify(recCatalog.get(Number(recDetailMatch[1]))))
        return
      }

      const recGraphMatch = /^\/movie\/(\d+)\/recommendations$/.exec(pathname)
      if (recGraphMatch && recCatalog.has(Number(recGraphMatch[1]))) {
        const results = [recPlanId, ...recCandIds].map((id) => toRecListEntry(recCatalog.get(id)))
        res.end(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            total_results: results.length,
            results
          })
        )
        return
      }

      if (pathname === '/trending/all/week' || pathname === '/movie/top_rated') {
        const results = recCandIds.map((id) => toRecListEntry(recCatalog.get(id)))
        res.end(
          JSON.stringify({
            page: 1,
            total_pages: 1,
            total_results: results.length,
            results
          })
        )
        return
      }

      if (pathname === '/tv/top_rated') {
        res.end(JSON.stringify({ page: 1, total_pages: 1, total_results: 0, results: [] }))
        return
      }

      res.writeHead(404)
      res.end(JSON.stringify({ status_message: 'The resource you requested could not be found.' }))
    })

    await new Promise((resolve) => mockTmdbServer.listen(0, '127.0.0.1', resolve))
    const mockUrl = `http://127.0.0.1:${mockTmdbServer.address().port}`

    process.env.TMDB_API_BASE_URL = mockUrl
    process.env.TMDB_BASE_URL = mockUrl
    process.env.TMDB_API_READ_ACCESS_TOKEN = 'test-tmdb-integration-token'
    process.env.TMDB_READ_ACCESS_TOKEN = 'test-tmdb-integration-token'
    process.env.TMDB_MAX_RETRIES = '0'

    const [{ default: app }, { TMDB_CACHE_SCHEMA_VERSION }] = await Promise.all([
      import('../app.js'),
      import('../config/tmdb.js')
    ])
    expectedSchemaVersion = TMDB_CACHE_SCHEMA_VERSION
    await new Promise((resolve) => {
      appServer = app.listen(0, '127.0.0.1', () => {
        appBaseUrl = `http://127.0.0.1:${appServer.address().port}`
        resolve()
      })
    })

    // 2. Create an isolated Supabase Auth user and obtain real JWT
    const email = `watchio_tmdb_${runSuffix}@example.com`
    const password = 'TmdbTestPassword!2026'
    const created = await admin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { username: `watchio_tmdb_${runSuffix}` }
    })
    assert.ifError(created.error)
    testUser = created.data.user

    const signedIn = await anon.auth.signInWithPassword({ email, password })
    assert.ifError(signedIn.error)
    accessToken = signedIn.data.session.access_token

    const secondEmail = `watchio_tmdb_b_${runSuffix}@example.com`
    const createdSecond = await admin.auth.admin.createUser({
      email: secondEmail,
      password,
      email_confirm: true,
      user_metadata: { username: `watchio_tmdb_b_${runSuffix}` }
    })
    assert.ifError(createdSecond.error)
    secondUser = createdSecond.data.user

    const signedInSecond = await anon.auth.signInWithPassword({ email: secondEmail, password })
    assert.ifError(signedInSecond.error)
    secondAccessToken = signedInSecond.data.session.access_token
  })

  after(async () => {
    if (appServer) {
      await new Promise((resolve) => appServer.close(resolve))
    }
    if (mockTmdbServer) {
      await new Promise((resolve) => mockTmdbServer.close(resolve))
    }
    if (testUser?.id) {
      await admin.auth.admin.deleteUser(testUser.id).catch(() => {})
    }
    if (secondUser?.id) {
      await admin.auth.admin.deleteUser(secondUser.id).catch(() => {})
    }
    const ids = Array.from(createdContentIds)
    if (ids.length > 0) {
      try {
        await admin.from('content').delete().in('id', ids)
      } catch {
        // Ignore cleanup failures
      }
    }
    try {
      await admin
        .from('keywords')
        .delete()
        .eq('tmdb_keyword_id', baseTmdbId + 101)
    } catch {
      // Ignore cleanup failures
    }
  })

  it('requires authentication on /api/v1/tmdb endpoints', async () => {
    const res = await fetch(`${appBaseUrl}/api/v1/tmdb/movies`)
    assert.equal(res.status, 401)
  })

  it('caches movie details in Supabase on miss, serves cache on hit, and supports watchlist persistence', async () => {
    const first = await fetch(`${appBaseUrl}/api/v1/tmdb/movies/${movieId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    const firstJson = await first.json()
    assert.equal(first.status, 200)
    assert.equal(firstJson.ok, true)
    assert.equal(firstJson.meta.cached, false)
    assert.equal(firstJson.meta.source, 'tmdb')
    assert.equal(hitCounts.get(`movie:${movieId}`), 1)
    assert.ok(firstJson.data.id)
    createdContentIds.add(firstJson.data.id)

    // Verify synced into Supabase content table
    const { data: dbRow, error: dbErr } = await admin
      .from('content')
      .select('id, tmdb_id, metadata')
      .eq('id', firstJson.data.id)
      .single()
    assert.ifError(dbErr)
    assert.equal(dbRow.tmdb_id, movieId)
    assert.equal(dbRow.metadata.cache.detail_level, 'full')
    assert.equal(dbRow.metadata.cache.schema_version, expectedSchemaVersion)

    // Second request hits cache without touching mock TMDB
    const second = await fetch(`${appBaseUrl}/api/v1/tmdb/movies/${movieId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    const secondJson = await second.json()
    assert.equal(second.status, 200)
    assert.equal(secondJson.meta.cached, true)
    assert.equal(secondJson.meta.source, 'cache')
    assert.equal(hitCounts.get(`movie:${movieId}`), 1)

    // Returned content UUID works seamlessly with Watchio's watchlist endpoint
    const watchRes = await fetch(`${appBaseUrl}/api/v1/watchlist`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        content_id: secondJson.data.id,
        status: 'plan_to_watch'
      })
    })
    const watchJson = await watchRes.json()
    assert.equal(watchRes.status, 200)
    assert.equal(watchJson.data.content_id, secondJson.data.id)
  })

  it('refreshes stale rows on TMDB 200 and falls back to stale cache on TMDB 503', async () => {
    const staleDate = '2020-01-01T00:00:00.000Z'
    const { error: updateErr1 } = await admin
      .from('content')
      .update({ metadata_updated_at: staleDate })
      .eq('tmdb_id', movieId)
      .eq('content_type', 'movie')
    assert.ifError(updateErr1)

    const refreshed = await fetch(`${appBaseUrl}/api/v1/tmdb/movies/${movieId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    const refreshedJson = await refreshed.json()
    assert.equal(refreshed.status, 200)
    assert.equal(refreshedJson.meta.cached, false)
    assert.equal(refreshedJson.meta.source, 'tmdb')
    assert.equal(hitCounts.get(`movie:${movieId}`), 2)

    // Make row stale again and simulate upstream 503 outage
    const { error: updateErr2 } = await admin
      .from('content')
      .update({ metadata_updated_at: staleDate })
      .eq('tmdb_id', movieId)
      .eq('content_type', 'movie')
    assert.ifError(updateErr2)

    failDetailsWith503 = true
    try {
      const staleRes = await fetch(`${appBaseUrl}/api/v1/tmdb/movies/${movieId}`, {
        headers: { Authorization: `Bearer ${accessToken}` }
      })
      const staleJson = await staleRes.json()
      assert.equal(staleRes.status, 200)
      assert.equal(staleJson.meta.cached, true)
      assert.equal(staleJson.meta.stale, true)
      assert.equal(staleJson.meta.source, 'stale-cache')
    } finally {
      failDetailsWith503 = false
    }
  })

  it('syncs TV details and seasons cleanly and serves season subroute from cache', async () => {
    const tvRes = await fetch(`${appBaseUrl}/api/v1/tmdb/tv/${tvId}`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    const tvJson = await tvRes.json()
    assert.equal(tvRes.status, 200)
    assert.equal(tvJson.meta.cached, false)
    assert.equal(tvJson.data.seasons.length, 2)
    createdContentIds.add(tvJson.data.id)

    const seasonRes = await fetch(`${appBaseUrl}/api/v1/tmdb/tv/${tvId}/seasons/1`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    const seasonJson = await seasonRes.json()
    assert.equal(seasonRes.status, 200)
    assert.equal(seasonJson.meta.cached, true)
    assert.equal(seasonJson.data.season_number, 1)
    assert.equal(hitCounts.get(`tv:${tvId}`), 1)

    const missingSeasonRes = await fetch(`${appBaseUrl}/api/v1/tmdb/tv/${tvId}/seasons/99`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    assert.equal(missingSeasonRes.status, 404)
  })

  it('returns 404 without DB writes for missing titles and anime details', async () => {
    for (const targetUrl of [
      `${appBaseUrl}/api/v1/tmdb/movies/${missingId}`,
      `${appBaseUrl}/api/v1/tmdb/movies/${animeMovieId}`,
      `${appBaseUrl}/api/v1/tmdb/tv/${animeTvId}`
    ]) {
      const res = await fetch(targetUrl, {
        headers: { Authorization: `Bearer ${accessToken}` }
      })
      assert.equal(res.status, 404)
    }

    const { data: uncachedRows, error } = await admin
      .from('content')
      .select('id')
      .in('tmdb_id', [missingId, animeMovieId, animeTvId])
    assert.ifError(error)
    assert.equal(uncachedRows.length, 0)
  })

  it('deduplicates concurrent detail requests and keeps search/trending/discover uncached', async () => {
    const concurrentResponses = await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`${appBaseUrl}/api/v1/tmdb/movies/${movieConcurrentId}`, {
          headers: { Authorization: `Bearer ${accessToken}` }
        })
      )
    )
    for (const r of concurrentResponses) {
      assert.equal(r.status, 200)
    }
    const concurrentJson = await concurrentResponses[0].json()
    createdContentIds.add(concurrentJson.data.id)
    assert.equal(hitCounts.get(`movie:${movieConcurrentId}`), 1)

    const searchRes = await fetch(`${appBaseUrl}/api/v1/tmdb/search?q=matrix&type=all&page=1`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    const searchJson = await searchRes.json()
    assert.equal(searchRes.status, 200)
    // Excluded person + anime; remaining 2 titles: cached movieId + uncachedListMovieId
    assert.equal(searchJson.data.length, 2)
    const cachedItem = searchJson.data.find((d) => d.tmdb_id === movieId)
    const uncachedItem = searchJson.data.find((d) => d.tmdb_id === uncachedListMovieId)
    assert.ok(cachedItem.content_id)
    assert.equal(uncachedItem.content_id, null)

    const discoverRes = await fetch(
      `${appBaseUrl}/api/v1/tmdb/discover?type=movie&sort_by=vote_average.desc&year=2024`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    )
    assert.equal(discoverRes.status, 200)
    const discoverReq = mockRequests.find((r) => r.path === '/discover/movie')
    assert.equal(discoverReq.query['vote_count.gte'], '200')
    assert.equal(discoverReq.query.without_keywords, '210024')

    const genresRes = await fetch(`${appBaseUrl}/api/v1/tmdb/genres?type=movie`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    assert.equal(genresRes.status, 200)

    // Uncached list titles must not have been written to Supabase content
    const { data: listRows } = await admin
      .from('content')
      .select('id')
      .eq('tmdb_id', uncachedListMovieId)
    assert.equal(listRows.length, 0)
  })

  it('supports Watchlist-by-TMDB round-trip, cross-user RLS isolation, anime 404, and unified genres/discover', async () => {
    // 401 unauthenticated checks on new Watchlist-by-TMDB endpoints
    for (const [method, endpoint] of [
      ['POST', '/api/v1/watchlist/statuses'],
      ['PUT', '/api/v1/watchlist/by-tmdb'],
      ['DELETE', `/api/v1/watchlist/by-tmdb/movie/${coldWatchlistMovieId}`]
    ]) {
      const unauth = await fetch(`${appBaseUrl}${endpoint}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(method !== 'DELETE' ? { body: JSON.stringify({}) } : {})
      })
      assert.equal(unauth.status, 401)
    }

    // 1. Cold-cache PUT /api/v1/watchlist/by-tmdb syncs content + inserts plan_to_watch row
    const addRes = await fetch(`${appBaseUrl}/api/v1/watchlist/by-tmdb`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        content_type: 'movie',
        tmdb_id: coldWatchlistMovieId,
        status: 'plan_to_watch'
      })
    })
    const addJson = await addRes.json()
    assert.equal(addRes.status, 200)
    assert.equal(addJson.ok, true)
    assert.equal(addJson.data.status, 'plan_to_watch')
    assert.equal(addJson.data.content_type, 'movie')
    assert.equal(addJson.data.tmdb_id, coldWatchlistMovieId)
    assert.ok(addJson.data.content_id)
    createdContentIds.add(addJson.data.content_id)
    assert.equal(hitCounts.get(`movie:${coldWatchlistMovieId}`), 1)

    // 2. Idempotent second PUT updates status to completed on same content_id without re-fetching TMDB
    const updateRes = await fetch(`${appBaseUrl}/api/v1/watchlist/by-tmdb`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        content_type: 'movie',
        tmdb_id: coldWatchlistMovieId,
        status: 'completed'
      })
    })
    const updateJson = await updateRes.json()
    assert.equal(updateRes.status, 200)
    assert.equal(updateJson.data.content_id, addJson.data.content_id)
    assert.equal(updateJson.data.status, 'completed')
    assert.equal(hitCounts.get(`movie:${coldWatchlistMovieId}`), 1)

    // 3. Batch POST /api/v1/watchlist/statuses respects RLS per user
    const lookupBody = JSON.stringify({
      items: [
        { content_type: 'movie', tmdb_id: coldWatchlistMovieId },
        { content_type: 'tv', tmdb_id: tvId }
      ]
    })
    const statusARes = await fetch(`${appBaseUrl}/api/v1/watchlist/statuses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: lookupBody
    })
    const statusAJson = await statusARes.json()
    assert.equal(statusARes.status, 200)
    assert.deepEqual(statusAJson.data, { [`movie:${coldWatchlistMovieId}`]: 'completed' })

    const statusBRes = await fetch(`${appBaseUrl}/api/v1/watchlist/statuses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${secondAccessToken}`,
        'Content-Type': 'application/json'
      },
      body: lookupBody
    })
    const statusBJson = await statusBRes.json()
    assert.equal(statusBRes.status, 200)
    assert.deepEqual(statusBJson.data, {})

    // 4. Cross-user DELETE returns 404 for User B; succeeds for User A and removes status
    const delBRes = await fetch(`${appBaseUrl}/api/v1/watchlist/by-tmdb/movie/${coldWatchlistMovieId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${secondAccessToken}` }
    })
    assert.equal(delBRes.status, 404)

    const delARes = await fetch(`${appBaseUrl}/api/v1/watchlist/by-tmdb/movie/${coldWatchlistMovieId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    assert.equal(delARes.status, 200)

    const afterDelStatusRes = await fetch(`${appBaseUrl}/api/v1/watchlist/statuses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: lookupBody
    })
    const afterDelStatusJson = await afterDelStatusRes.json()
    assert.deepEqual(afterDelStatusJson.data, {})

    // 5. Anime exclusion rejects 404 on PUT /api/v1/watchlist/by-tmdb without writing content
    const animeRes = await fetch(`${appBaseUrl}/api/v1/watchlist/by-tmdb`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        content_type: 'movie',
        tmdb_id: animeMovieId,
        status: 'plan_to_watch'
      })
    })
    assert.equal(animeRes.status, 404)
    const { data: animeRows } = await admin.from('content').select('id').eq('tmdb_id', animeMovieId)
    assert.equal(animeRows.length, 0)

    // 6. Unified genres (?type=all) + combined discover (?type=all&genres=action&sort=newest)
    const allGenresRes = await fetch(`${appBaseUrl}/api/v1/tmdb/genres?type=all`, {
      headers: { Authorization: `Bearer ${accessToken}` }
    })
    const allGenresJson = await allGenresRes.json()
    assert.equal(allGenresRes.status, 200)
    assert.ok(allGenresJson.data.some((g) => g.key === 'action' && g.movie === true && g.tv === false))
    assert.ok(allGenresJson.data.some((g) => g.key === 'drama' && g.movie === true && g.tv === true))

    const allDiscoverRes = await fetch(
      `${appBaseUrl}/api/v1/tmdb/discover?type=all&genres=action&sort=newest`,
      { headers: { Authorization: `Bearer ${accessToken}` } }
    )
    const allDiscoverJson = await allDiscoverRes.json()
    assert.equal(allDiscoverRes.status, 200)
    assert.ok(allDiscoverJson.data.some((d) => d.content_type === 'movie'))
  })

  it('Phase 9: recommendations cold-start, personalization, exclusions, cache isolation, validation & comparison preference', async () => {
    const api = async (token, method, reqPath, body) => {
      const res = await fetch(`${appBaseUrl}${reqPath}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {})
      })
      return { status: res.status, json: await res.json().catch(() => null) }
    }

    // (e) Unauthenticated -> 401; invalid round / unknown param -> 400
    assert.equal((await api(null, 'GET', '/api/v1/recommendations')).status, 401)
    assert.equal((await api(accessToken, 'GET', '/api/v1/recommendations?round=9')).status, 400)
    assert.equal((await api(accessToken, 'GET', '/api/v1/recommendations?user_id=other')).status, 400)

    // Clean slate for both users before starting
    await admin.from('user_watchlist').delete().in('user_id', [testUser.id, secondUser.id])
    await admin.from('user_top_picks').delete().in('user_id', [testUser.id, secondUser.id])
    await admin.from('comparisons').delete().in('user_id', [testUser.id, secondUser.id])

    try {
      // (a) User with no signals -> cold_start, slots: []
      const coldB = await api(secondAccessToken, 'GET', '/api/v1/recommendations')
      assert.equal(coldB.status, 200)
      assert.equal(coldB.json.data.mode, 'cold_start')
      assert.deepEqual(coldB.json.data.slots, [])
      assert.ok(Array.isArray(coldB.json.data.starterPicks))

      // (b) Seed User A with 3 Completed + 1 Plan to Watch + 1 Top 3
      for (const id of recSeedIds) {
        const r = await api(accessToken, 'PUT', '/api/v1/watchlist/by-tmdb', {
          content_type: 'movie',
          tmdb_id: id,
          status: 'completed'
        })
        assert.equal(r.status, 200)
      }
      assert.equal(
        (
          await api(accessToken, 'PUT', '/api/v1/watchlist/by-tmdb', {
            content_type: 'movie',
            tmdb_id: recPlanId,
            status: 'plan_to_watch'
          })
        ).status,
        200
      )
      assert.equal(
        (
          await api(accessToken, 'POST', '/api/v1/top-picks', {
            content_type: 'movie',
            tmdb_id: recTopId
          })
        ).status,
        201
      )

      const recA = await api(accessToken, 'GET', '/api/v1/recommendations')
      assert.equal(recA.status, 200)
      assert.ok(['personalized', 'light'].includes(recA.json.data.mode))
      assert.ok(recA.json.data.slots.length > 0)

      const excludedTmdb = new Set([...recSeedIds, recPlanId, recTopId])
      for (const slot of recA.json.data.slots) {
        assert.equal(
          excludedTmdb.has(slot.item.tmdb_id),
          false,
          `Excluded title ${slot.item.tmdb_id} leaked into recommendations`
        )
        assert.ok(typeof slot.explanation === 'string' && slot.explanation.length > 0)
        assert.ok(Array.isArray(slot.reasons))
      }

      // (c) User B remains completely isolated (cold_start, never sees User A's signals or deck)
      const isolatedB = await api(secondAccessToken, 'GET', '/api/v1/recommendations')
      assert.equal(isolatedB.status, 200)
      assert.equal(isolatedB.json.data.mode, 'cold_start')
      assert.equal(isolatedB.json.data.signals.completed, 0)
      assert.equal(isolatedB.json.data.signals.topPicks, 0)

      // (d) Adding a recommended title to User A's Plan to Watch forces fingerprint recompute and excludes it
      const firstRecommendedTmdbId = recA.json.data.slots[0].item.tmdb_id
      assert.equal(
        (
          await api(accessToken, 'PUT', '/api/v1/watchlist/by-tmdb', {
            content_type: 'movie',
            tmdb_id: firstRecommendedTmdbId,
            status: 'plan_to_watch'
          })
        ).status,
        200
      )
      const recAAfterPlan = await api(accessToken, 'GET', '/api/v1/recommendations')
      assert.equal(recAAfterPlan.status, 200)
      assert.equal(recAAfterPlan.json.meta.cached, false)
      assert.equal(
        recAAfterPlan.json.data.slots.some((s) => s.item.tmdb_id === firstRecommendedTmdbId),
        false
      )

      // (f) Explicit comparison choice ('a') increments signals.preferred; 'tie' does not
      const cmpRun = await api(accessToken, 'POST', '/api/v1/comparisons/run', {
        comparison_type: 'movie_vs_movie',
        first: { content_type: 'movie', tmdb_id: recSeedIds[0] },
        second: { content_type: 'movie', tmdb_id: recSeedIds[1] }
      })
      assert.ok([200, 201].includes(cmpRun.status))
      const cmpId = cmpRun.json.data.comparison.id

      assert.equal(
        (
          await api(accessToken, 'PATCH', `/api/v1/comparisons/${cmpId}/personal-choice`, {
            choice: 'tie'
          })
        ).status,
        200
      )
      const afterTie = await api(accessToken, 'GET', '/api/v1/recommendations')
      assert.equal(afterTie.json.data.signals.preferred, 0)

      assert.equal(
        (
          await api(accessToken, 'PATCH', `/api/v1/comparisons/${cmpId}/personal-choice`, {
            choice: 'a'
          })
        ).status,
        200
      )
      const afterChoice = await api(accessToken, 'GET', '/api/v1/recommendations')
      assert.equal(afterChoice.json.data.signals.preferred, 1)
    } finally {
      await admin.from('user_watchlist').delete().in('user_id', [testUser.id, secondUser.id])
      await admin.from('user_top_picks').delete().in('user_id', [testUser.id, secondUser.id])
      await admin.from('comparisons').delete().in('user_id', [testUser.id, secondUser.id])
      const allRecTmdbIds = [...recSeedIds, recPlanId, recTopId, ...recCandIds]
      const { data: rows } = await admin.from('content').select('id').in('tmdb_id', allRecTmdbIds)
      for (const row of rows || []) createdContentIds.add(row.id)
      try {
        await admin.from('keywords').delete().in('tmdb_keyword_id', recKeywordIds)
      } catch {
        // Ignore cleanup failures
      }
    }
  })
})
