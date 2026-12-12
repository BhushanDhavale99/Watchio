/**
 * Live Supabase PostgreSQL & Row Level Security (RLS) Integration Test Suite.
 * Executes real auth registration, cross-user RLS verification, trigger validation,
 * and concurrent max-3 Top Picks checks against a configured Supabase project.
 *
 * Never falls back to mocks — explicitly fails if SUPABASE_URL, SUPABASE_ANON_KEY,
 * or SUPABASE_SERVICE_ROLE_KEY are missing from the environment.
 */
import { describe, it, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'

import {
  env,
  isSupabaseAdminConfigured,
  isSupabasePublicConfigured
} from '../config/env.js'
import { createUserSupabaseClient } from '../config/supabase.js'
import { TMDB_CACHE_SCHEMA_VERSION } from '../config/tmdb.js'
import { contentService } from '../services/content.service.js'
import { watchlistService } from '../services/watchlist.service.js'
import { topPicksService } from '../services/topPicks.service.js'
import { validateContentSyncPayload } from '../validators/content.validator.js'
import app from '../app.js'

const hasCredentials = isSupabasePublicConfigured() && isSupabaseAdminConfigured()

describe('Supabase PostgreSQL Schema, Triggers & RLS Integration Tests', () => {
  if (!hasCredentials) {
    it('requires live Supabase credentials (SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY)', () => {
      assert.fail(
        'Missing SUPABASE_URL, SUPABASE_ANON_KEY, or SUPABASE_SERVICE_ROLE_KEY in .env. ' +
          'Configure a safe Supabase dev project and apply supabase/migrations/* before running test:integration.'
      )
    })
    return
  }

  const admin = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  })

  const runSuffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`
  let userA = null
  let userB = null
  let userC = null
  const extraUserIds = []
  let tokenA = ''
  let tokenB = ''
  let clientA = null
  let clientB = null
  const usernameA = `watchio_a_${runSuffix}`
  const usernameB = `watchio_b_${runSuffix}`

  let movieA = null
  let movieB = null
  let tvA = null
  let tvB = null
  const extraContentIds = []
  let server = null
  let baseUrl = ''

  before(async () => {
    // 1. Start Express app for live HTTP + Auth token verification tests
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        baseUrl = `http://127.0.0.1:${server.address().port}`
        resolve()
      })
    })

    // 2. Register two isolated test users via Supabase Auth admin & sign in
    const emailA = `watchio_test_a_${runSuffix}@example.com`
    const emailB = `watchio_test_b_${runSuffix}@example.com`
    const password = 'TestPassword!2026'

    const resA = await admin.auth.admin.createUser({
      email: emailA,
      password,
      email_confirm: true,
      user_metadata: { username: usernameA }
    })
    assert.ifError(resA.error)
    userA = resA.data.user

    const resB = await admin.auth.admin.createUser({
      email: emailB,
      password,
      email_confirm: true,
      user_metadata: { username: usernameB }
    })
    assert.ifError(resB.error)
    userB = resB.data.user

    const signA = await anon.auth.signInWithPassword({ email: emailA, password })
    assert.ifError(signA.error)
    tokenA = signA.data.session.access_token
    clientA = createUserSupabaseClient(tokenA)

    const signB = await anon.auth.signInWithPassword({ email: emailB, password })
    assert.ifError(signB.error)
    tokenB = signB.data.session.access_token
    clientB = createUserSupabaseClient(tokenB)

    // 3. Seed isolated shared TMDB test records using trusted service_role sync
    const baseTmdb = Math.floor(Math.random() * 1000000) + 9000000
    movieA = await contentService.syncSharedContentMetadata({
      tmdb_id: baseTmdb + 1,
      content_type: 'movie',
      title: `Integration Movie A ${runSuffix}`,
      overview: 'Original integration overview',
      poster_path: '/movieA.jpg',
      tmdb_rating: 8.4,
      vote_count: 1200,
      popularity: 99.5,
      genres: [{ tmdb_genre_id: 878, name: 'Science Fiction' }],
      keywords: [{ tmdb_keyword_id: baseTmdb + 101, name: 'orbital', source: 'tmdb' }],
      metadata: { director: 'Test Director A' }
    })
    movieB = await contentService.syncSharedContentMetadata({
      tmdb_id: baseTmdb + 2,
      content_type: 'movie',
      title: `Integration Movie B ${runSuffix}`,
      genres: [{ tmdb_genre_id: 18, name: 'Drama' }]
    })
    tvA = await contentService.syncSharedContentMetadata({
      tmdb_id: baseTmdb + 3,
      content_type: 'tv',
      title: `Integration Series A ${runSuffix}`,
      genres: [{ tmdb_genre_id: 10765, name: 'Sci-Fi & Fantasy' }],
      seasons: [
        { season_number: 1, name: 'Season 1', episode_count: 8, tmdb_rating: 8.4 },
        { season_number: 2, name: 'Season 2', episode_count: 10, tmdb_rating: 9.0 }
      ]
    })
    tvB = await contentService.syncSharedContentMetadata({
      tmdb_id: baseTmdb + 4,
      content_type: 'tv',
      title: `Integration Series B ${runSuffix}`,
      seasons: [{ season_number: 1, name: 'Season 1', episode_count: 6, tmdb_rating: 8.1 }]
    })
  })

  after(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve))
    }
    if (userA?.id) await admin.auth.admin.deleteUser(userA.id).catch(() => {})
    if (userB?.id) await admin.auth.admin.deleteUser(userB.id).catch(() => {})
    if (userC?.id) await admin.auth.admin.deleteUser(userC.id).catch(() => {})
    for (const extraId of extraUserIds) {
      await admin.auth.admin.deleteUser(extraId).catch(() => {})
    }
    const contentIds = [movieA?.id, movieB?.id, tvA?.id, tvB?.id, ...extraContentIds].filter(Boolean)
    if (contentIds.length > 0) {
      await admin.from('content').delete().in('id', contentIds)
    }
  })

  it('auto-created distinct profiles on auth registration and enforces owner-only RLS', async () => {
    const { data: ownA, error: errA } = await clientA
      .from('profiles')
      .select('*')
      .eq('id', userA.id)
      .single()
    assert.ifError(errA)
    assert.equal(ownA.id, userA.id)

    // User A cannot read User B's profile
    const { data: crossRead } = await clientA.from('profiles').select('*').eq('id', userB.id)
    assert.equal(crossRead.length, 0)

    // User A cannot modify User B's profile
    const { data: crossUpdate } = await clientA
      .from('profiles')
      .update({ username: 'hacked_b' })
      .eq('id', userB.id)
      .select('*')
    assert.equal(crossUpdate.length, 0)

    // Unauthenticated anon client cannot read private profiles
    const { data: anonRead } = await anon.from('profiles').select('*').eq('id', userA.id)
    assert.equal(anonRead.length, 0)
  })

  it('allows authenticated read of shared metadata and blocks direct client writes', async () => {
    const { data: sharedRead, error: readErr } = await clientA
      .from('content')
      .select('id, title')
      .eq('id', movieA.id)
      .single()
    assert.ifError(readErr)
    assert.equal(sharedRead.id, movieA.id)

    const { error: insertErr } = await clientA.from('content').insert({
      tmdb_id: 99999991,
      content_type: 'movie',
      title: 'Unauthorized Spoof'
    })
    assert.ok(insertErr, 'Authenticated user must be blocked from writing shared content')

    // Reject season attached to movie even at DB level
    const { error: movieSeasonErr } = await admin.from('seasons').insert({
      content_id: movieA.id,
      season_number: 1,
      name: 'Invalid Movie Season'
    })
    assert.ok(movieSeasonErr, 'Movie content must reject child season rows')
  })

  it('enforces Watchlist two-status check, uniqueness, and RLS isolation', async () => {
    const { error: badStatus } = await clientA.from('user_watchlist').insert({
      user_id: userA.id,
      content_id: movieA.id,
      status: 'dropped'
    })
    assert.ok(badStatus)

    const { error: okInsert } = await clientA.from('user_watchlist').insert({
      user_id: userA.id,
      content_id: movieA.id,
      status: 'plan_to_watch'
    })
    assert.ifError(okInsert)

    // Duplicate user+content rejected
    const { error: dupErr } = await clientA.from('user_watchlist').insert({
      user_id: userA.id,
      content_id: movieA.id,
      status: 'completed'
    })
    assert.ok(dupErr)

    // User B cannot read or mutate User A's watchlist
    const { data: crossWatchlist } = await clientB
      .from('user_watchlist')
      .select('*')
      .eq('user_id', userA.id)
    assert.equal(crossWatchlist.length, 0)
  })

  it('enforces max 3 Top Picks including concurrent parallel inserts and RLS', async () => {
    await clientA.from('user_top_picks').insert([
      { user_id: userA.id, content_id: movieA.id, rank: 1 },
      { user_id: userA.id, content_id: movieB.id, rank: 2 }
    ])

    // Concurrent race test trying to add 2 more picks when 2 already exist (cap = 3)
    const results = await Promise.all([
      clientA
        .from('user_top_picks')
        .insert({ user_id: userA.id, content_id: tvA.id, rank: 3 }),
      clientA
        .from('user_top_picks')
        .insert({ user_id: userA.id, content_id: tvB.id, rank: 3 })
    ])

    const successes = results.filter((r) => !r.error)
    const failures = results.filter((r) => r.error)
    assert.equal(successes.length, 1)
    assert.equal(failures.length, 1)

    const { data: picksAfter } = await clientA
      .from('user_top_picks')
      .select('*')
      .eq('user_id', userA.id)
    assert.equal(picksAfter.length, 3)

    // User B cannot see User A's top picks
    const { data: crossPicks } = await clientB
      .from('user_top_picks')
      .select('*')
      .eq('user_id', userA.id)
    assert.equal(crossPicks.length, 0)
  })

  it('enforces comparison mode triggers (rejects movie vs tv and cross-series seasons)', async () => {
    // Direct client comparisons INSERT is revoked (defense in depth; writes go through Express service_role)
    const directInsert = await clientA.from('comparisons').insert({
      user_id: userA.id,
      comparison_type: 'movie_vs_movie',
      content_type: 'movie',
      first_content_id: movieA.id,
      second_content_id: movieB.id,
      user_choice: 'a'
    })
    assert.ok(directInsert.error, 'Direct authenticated comparisons INSERT must be rejected')

    // Valid Movie vs Movie via trusted service_role verifies DB trigger allows valid comparison
    const mv = await admin.from('comparisons').insert({
      user_id: userA.id,
      comparison_type: 'movie_vs_movie',
      content_type: 'movie',
      first_content_id: movieA.id,
      second_content_id: movieB.id,
      user_choice: 'a'
    })
    assert.ifError(mv.error)

    // Valid Same-Series Season vs Season
    const svs = await admin.from('comparisons').insert({
      user_id: userA.id,
      comparison_type: 'season_vs_season',
      content_type: 'tv',
      first_content_id: tvA.id,
      second_content_id: tvA.id,
      first_season_id: tvA.seasons[0].id,
      second_season_id: tvA.seasons[1].id,
      user_choice: 'b'
    })
    assert.ifError(svs.error)

    // Reject Movie vs TV even when attempting to pass content_type='movie'
    const invalidMixed = await admin.from('comparisons').insert({
      user_id: userA.id,
      comparison_type: 'movie_vs_movie',
      content_type: 'movie',
      first_content_id: movieA.id,
      second_content_id: tvA.id
    })
    assert.ok(invalidMixed.error)

    // Reject seasons from two different TV series
    const invalidCrossSeasons = await admin.from('comparisons').insert({
      user_id: userA.id,
      comparison_type: 'season_vs_season',
      content_type: 'tv',
      first_content_id: tvA.id,
      second_content_id: tvA.id,
      first_season_id: tvA.seasons[0].id,
      second_season_id: tvB.seasons[0].id
    })
    assert.ok(invalidCrossSeasons.error)

    // Express API endpoint test with real JWT A & User A profile
    const profileRes = await fetch(`${baseUrl}/api/v1/profile`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    })
    assert.equal(profileRes.status, 200)
    const profileJson = await profileRes.json()
    assert.equal(profileJson.data.id, userA.id)

    // Express endpoint rejects bogus JWT
    const badRes = await fetch(`${baseUrl}/api/v1/profile`, {
      headers: { Authorization: 'Bearer not.a.valid.jwt' }
    })
    assert.equal(badRes.status, 401)
  })

  it('hardening: sync_content_metadata merges partial metadata without wiping scalars and defaults empty season names', async () => {
    // 1. Partial sync omitting optional scalars & metadata leaves director/overview/poster/rating intact
    const partialNoMeta = await contentService.syncSharedContentMetadata({
      tmdb_id: movieA.tmdb_id,
      content_type: 'movie',
      title: `${movieA.title} (Partial No Meta)`
    })
    assert.equal(partialNoMeta.metadata.director, 'Test Director A')
    assert.equal(partialNoMeta.overview, 'Original integration overview')
    assert.equal(partialNoMeta.poster_path, '/movieA.jpg')
    assert.equal(Number(partialNoMeta.tmdb_rating), 8.4)
    assert.equal(partialNoMeta.vote_count, 1200)
    assert.equal(partialNoMeta.genres.length, 1)

    // 2. Partial sync with additional metadata key merges cleanly into existing object
    const partialWithMeta = await contentService.syncSharedContentMetadata({
      tmdb_id: movieA.tmdb_id,
      content_type: 'movie',
      title: movieA.title,
      metadata: { popularity_rank: 5 }
    })
    assert.equal(partialWithMeta.metadata.director, 'Test Director A')
    assert.equal(partialWithMeta.metadata.popularity_rank, 5)

    // 3. Seed tvB Season 1 with rich fields, then test partial update preservation + blank season name default
    await contentService.syncSharedContentMetadata({
      tmdb_id: tvB.tmdb_id,
      content_type: 'tv',
      title: tvB.title,
      seasons: [
        {
          season_number: 1,
          name: 'Pilot Season',
          overview: 'Original season 1 overview',
          poster_path: '/tvB_s1.jpg',
          air_date: '2020-01-15',
          episode_count: 6,
          tmdb_rating: 8.1
        }
      ]
    })

    const partialSeasonPayload = validateContentSyncPayload({
      tmdb_id: tvB.tmdb_id,
      content_type: 'tv',
      title: tvB.title,
      seasons: [
        { season_number: 1, name: '', episode_count: null },
        { season_number: 2, name: '', episode_count: 8 }
      ]
    })
    const tvSynced = await contentService.syncSharedContentMetadata(partialSeasonPayload)
    const season1 = tvSynced.seasons.find((s) => s.season_number === 1)
    const season2 = tvSynced.seasons.find((s) => s.season_number === 2)
    assert.ok(season1)
    assert.equal(season1.name, 'Pilot Season')
    assert.equal(season1.overview, 'Original season 1 overview')
    assert.equal(season1.poster_path, '/tvB_s1.jpg')
    assert.equal(season1.air_date, '2020-01-15')
    assert.equal(season1.episode_count, 6)
    assert.ok(season2)
    assert.equal(season2.name, 'Season 2')
  })

  it('hardening: enforces case-insensitive username uniqueness (409) and safe signup collision handling', async () => {
    const conflictRes = await fetch(`${baseUrl}/api/v1/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ username: usernameA.toUpperCase() })
    })
    const conflictJson = await conflictRes.json()
    assert.equal(conflictRes.status, 409)
    assert.equal(conflictJson.message, 'Username is already taken.')

    // Registering a third user colliding case-insensitively must still succeed without blocking signup
    const emailC = `watchio_test_c_${runSuffix}@example.com`
    const resC = await admin.auth.admin.createUser({
      email: emailC,
      password: 'TestPassword!2026',
      email_confirm: true,
      user_metadata: { username: usernameA.toUpperCase() }
    })
    assert.ifError(resC.error)
    userC = resC.data.user

    const { data: profileC, error: profCErr } = await admin
      .from('profiles')
      .select('username')
      .eq('id', userC.id)
      .single()
    assert.ifError(profCErr)
    assert.notEqual(profileC.username.toLowerCase(), usernameA.toLowerCase())
  })

  it('hardening: swaps Top Picks atomically via PUT /api/v1/top-picks and enforces cap under 10+ parallel requests', async () => {
    // User A already holds 3 picks from earlier test (or ensure clean 3 picks first)
    const swapRes = await fetch(`${baseUrl}/api/v1/top-picks`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        picks: [
          { content_id: movieB.id, rank: 1 },
          { content_id: movieA.id, rank: 2 },
          { content_id: tvA.id, rank: 3 }
        ]
      })
    })
    const swapJson = await swapRes.json()
    assert.equal(swapRes.status, 200)
    assert.equal(swapJson.data.find((p) => p.rank === 1).content_id, movieB.id)
    assert.equal(swapJson.data[0].content_id, movieB.id)
    assert.equal(swapJson.data[1].content_id, movieA.id)

    // Failing reorder with missing content UUID must preserve all 3 existing picks cleanly
    const failedSwapRes = await fetch(`${baseUrl}/api/v1/top-picks`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        picks: [
          { content_id: '00000000-0000-4000-8000-000000000999', rank: 1 },
          { content_id: movieA.id, rank: 2 }
        ]
      })
    })
    assert.equal(failedSwapRes.status, 400)

    const { data: intactAfterFail } = await clientA
      .from('user_top_picks')
      .select('*')
      .eq('user_id', userA.id)
    assert.equal(intactAfterFail.length, 3)

    // 10+ parallel inserts race check on fresh userB slot list
    await clientB.from('user_top_picks').delete().eq('user_id', userB.id)
    const candidates = [movieA.id, movieB.id, tvA.id, tvB.id]
    const burst = Array.from({ length: 12 }, (_, idx) =>
      clientB.from('user_top_picks').insert({
        user_id: userB.id,
        content_id: candidates[idx % candidates.length],
        rank: (idx % 3) + 1
      })
    )
    await Promise.all(burst)

    const { data: userBPicks, error: bErr } = await clientB
      .from('user_top_picks')
      .select('*')
      .eq('user_id', userB.id)
    assert.ifError(bErr)
    assert.ok(userBPicks.length <= 3, `Expected at most 3 Top Picks, got ${userBPicks.length}`)

    // Deferred unique constraint (uq_user_top_picks_user_rank) must fire 23505 when under the 3-pick limit
    await clientB.from('user_top_picks').delete().eq('user_id', userB.id)
    const { error: seedPickErr } = await clientB
      .from('user_top_picks')
      .insert({ user_id: userB.id, content_id: movieA.id, rank: 1 })
    assert.ifError(seedPickErr)

    const { error: deferRankErr } = await clientB.from('user_top_picks').insert({
      user_id: userB.id,
      content_id: movieB.id,
      rank: 1
    })
    assert.ok(deferRankErr)
    assert.equal(deferRankErr.code, '23505')

    // Single-slot atomic assignment via PUT /api/v1/top-picks (reorder_top_picks p_replace_all := false)
    const singlePutRes = await fetch(`${baseUrl}/api/v1/top-picks`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ content_id: tvB.id, rank: 1 })
    })
    const singlePutJson = await singlePutRes.json()
    assert.equal(singlePutRes.status, 200)
    assert.equal(singlePutJson.data.content_id, tvB.id)
    assert.equal(singlePutJson.data.rank, 1)

    // Concurrent single-slot PUTs targeting the same empty slot serialize cleanly without failing
    const concurrentSingles = await Promise.all([
      fetch(`${baseUrl}/api/v1/top-picks`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${tokenB}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ content_id: movieA.id, rank: 2 })
      }),
      fetch(`${baseUrl}/api/v1/top-picks`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${tokenB}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ content_id: movieB.id, rank: 2 })
      })
    ])
    for (const r of concurrentSingles) {
      assert.equal(r.status, 200)
    }
  })

  it('hardening: blocks client INSERT and score updates on comparisons while permitting user_choice and backend scoring', async () => {
    // Direct client INSERT on comparisons must be rejected under migration 0006
    const { error: directInsertErr } = await clientA.from('comparisons').insert({
      user_id: userA.id,
      comparison_type: 'movie_vs_movie',
      content_type: 'movie',
      first_content_id: movieA.id,
      second_content_id: movieB.id
    })
    assert.ok(directInsertErr, 'Direct client comparisons INSERT must be blocked')

    // Trusted backend route discards forged client scores/weights/user_choice and runs server scorer
    const createdRes = await fetch(`${baseUrl}/api/v1/comparisons`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        comparison_type: 'movie_vs_movie',
        content_type: 'movie',
        first_content_id: movieA.id,
        second_content_id: movieB.id,
        first_score: 91.5,
        second_score: 84.0,
        factor_breakdown: { rating: 9.1 },
        scoring_weights: { rating: 0.5 },
        user_choice: 'a'
      })
    })
    const createdJson = await createdRes.json()
    assert.equal(createdRes.status, 201)
    const createdCmp = createdJson.data.comparison
    assert.ok(createdCmp?.id)
    assert.equal(createdCmp.scoring_profile_version, 'movie_v1')
    // Test fixture movies have no vote/OMDb scores -> insufficient_data with NULL scores
    assert.equal(createdCmp.calculated_result, 'insufficient_data')
    assert.equal(createdCmp.first_score, null)
    assert.equal(createdCmp.second_score, null)
    assert.equal(createdCmp.user_choice, null)
    assert.ok(Array.isArray(createdCmp.factor_breakdown?.factors))
    assert.equal(createdCmp.scoring_weights?.profile_version, 'movie_v1')

    // Direct client score/calculated_result update MUST be rejected by Postgres column privilege
    const { error: forgedScoreErr } = await clientA
      .from('comparisons')
      .update({ first_score: 999 })
      .eq('id', createdCmp.id)
    assert.ok(forgedScoreErr, 'Direct client update of comparison first_score must fail')

    const { error: forgedResultErr } = await clientA
      .from('comparisons')
      .update({ calculated_result: 'a_wins' })
      .eq('id', createdCmp.id)
    assert.ok(forgedResultErr, 'Direct client update of calculated_result must fail')

    // User B cannot update User A's personal choice via PATCH /personal-choice (404)
    const userBChoiceRes = await fetch(`${baseUrl}/api/v1/comparisons/${createdCmp.id}/personal-choice`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ choice: 'b' })
    })
    assert.equal(userBChoiceRes.status, 404)

    // Invalid personal choice returns 400
    const badChoiceRes = await fetch(`${baseUrl}/api/v1/comparisons/${createdCmp.id}/personal-choice`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ choice: 'invalid' })
    })
    assert.equal(badChoiceRes.status, 400)

    // Owner updates personal choice via PATCH /personal-choice
    const ownerPatchRes = await fetch(`${baseUrl}/api/v1/comparisons/${createdCmp.id}/personal-choice`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ choice: 'a' })
    })
    const ownerPatchJson = await ownerPatchRes.json()
    assert.equal(ownerPatchRes.status, 200)
    assert.equal(ownerPatchJson.data.user_choice, 'a')

    // Direct client update of user_choice ONLY succeeds
    const { data: choiceUpdated, error: choiceErr } = await clientA
      .from('comparisons')
      .update({ user_choice: 'tie' })
      .eq('id', createdCmp.id)
      .select('user_choice')
      .single()
    assert.ifError(choiceErr)
    assert.equal(choiceUpdated.user_choice, 'tie')

    // User B cannot read User A's comparison row under RLS
    const { data: leakedRows } = await clientB.from('comparisons').select('id').eq('id', createdCmp.id)
    assert.equal(leakedRows?.length || 0, 0)

    // Shared table write checks across genres/seasons as authenticated user remain blocked
    const { error: genreWriteErr } = await clientA.from('genres').insert({
      tmdb_genre_id: 999999,
      content_type: 'movie',
      name: 'Blocked Client Genre'
    })
    assert.ok(genreWriteErr)
  })

  it('hardening (Phase 4): enforces OAuth/sanitized handle_new_user defaults and /api/v1/profile security', async () => {
    const createProfileCase = async (emailPrefix, userMetadata) => {
      const res = await admin.auth.admin.createUser({
        email: `${emailPrefix}_${runSuffix}@example.com`,
        password: 'TestPassword!2026',
        email_confirm: true,
        user_metadata: userMetadata
      })
      assert.ifError(res.error)
      extraUserIds.push(res.data.user.id)
      const { data: row, error } = await admin
        .from('profiles')
        .select('*')
        .eq('id', res.data.user.id)
        .single()
      assert.ifError(error)
      return row
    }

    // (a) full_name -> sanitized spaces & preserved valid chars
    const pFullName = await createProfileCase('p4_fullname', { full_name: 'Test User' })
    assert.match(pFullName.username, /^Test_User($|_[a-f0-9]{6}$)/)

    // (b) username with disallowed chars -> stripped to [A-Za-z0-9_.-]
    const pSanitized = await createProfileCase('p4_sanitize', { username: 'ab cd!' })
    assert.match(pSanitized.username, /^ab_cd($|_[a-f0-9]{6}$)/)

    // (c) invalid avatar protocol -> stored NULL
    const pBadAvatar = await createProfileCase('p4_badav', {
      username: `safe_av_${runSuffix}`,
      avatar_url: 'javascript:alert(1)'
    })
    assert.equal(pBadAvatar.avatar_url, null)

    // (d) Google `picture` metadata -> stored in avatar_url when https://
    const picUrl = 'https://lh3.googleusercontent.com/test-avatar.png'
    const pGooglePic = await createProfileCase('p4_pic', {
      username: `pic_usr_${runSuffix}`,
      picture: picUrl
    })
    assert.equal(pGooglePic.avatar_url, picUrl)

    // (e) no metadata -> email local part fallback (truncated to 32 chars max by trigger)
    const pLocalPart = await createProfileCase('p4lp', {})
    assert.equal(pLocalPart.username, `p4lp_${runSuffix}`)

    // Express /api/v1/profile HTTP boundary verification
    const getOwnRes = await fetch(`${baseUrl}/api/v1/profile`, {
      headers: { Authorization: `Bearer ${tokenA}` }
    })
    const getOwnJson = await getOwnRes.json()
    assert.equal(getOwnRes.status, 200)
    assert.equal(getOwnJson.data.id, userA.id)

    // Unauthenticated & malformed Bearer token -> 401 Unauthorized
    const unauthRes = await fetch(`${baseUrl}/api/v1/profile`)
    const unauthJson = await unauthRes.json()
    assert.equal(unauthRes.status, 401)
    assert.equal(unauthJson.error, 'Unauthorized')

    const forgedRes = await fetch(`${baseUrl}/api/v1/profile`, {
      headers: { Authorization: 'Bearer not-a-real-jwt' }
    })
    const forgedJson = await forgedRes.json()
    assert.equal(forgedRes.status, 401)
    assert.equal(forgedJson.error, 'Unauthorized')

    // PATCH ignores supplied body.id and updates only req.user.id
    const renamed = `updated_a_${runSuffix}`
    const patchRes = await fetch(`${baseUrl}/api/v1/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ id: userB.id, username: renamed })
    })
    const patchJson = await patchRes.json()
    assert.equal(patchRes.status, 200)
    assert.equal(patchJson.data.id, userA.id)
    assert.equal(patchJson.data.username, renamed)

    // Username collision -> 409 Conflict "Username is already taken."
    const dupRes = await fetch(`${baseUrl}/api/v1/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ username: usernameB })
    })
    const dupJson = await dupRes.json()
    assert.equal(dupRes.status, 409)
    assert.equal(dupJson.message, 'Username is already taken.')

    // http:// avatar_url rejected -> 400 BadRequest
    const httpAvatarRes = await fetch(`${baseUrl}/api/v1/profile`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ avatar_url: 'http://example.com/pic.png' })
    })
    assert.equal(httpAvatarRes.status, 400)
  })

  it('enforces Watchlist-by-TMDB RLS isolation and statuses batching across live users (Phase 5)', async () => {
    const freshTmdbId = Math.floor(Math.random() * 1000000) + 9500000
    const cachedMovie = await contentService.syncSharedContentMetadata({
      tmdb_id: freshTmdbId,
      content_type: 'movie',
      title: `Fresh Cached Watchlist Movie ${runSuffix}`,
      genres: [{ tmdb_genre_id: 28, name: 'Action' }],
      metadata: {
        cache: {
          schema_version: TMDB_CACHE_SCHEMA_VERSION,
          detail_level: 'full',
          fetched_at: new Date().toISOString()
        }
      }
    })
    extraContentIds.push(cachedMovie.id)

    const addRes = await fetch(`${baseUrl}/api/v1/watchlist/by-tmdb`, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ content_type: 'movie', tmdb_id: freshTmdbId, status: 'plan_to_watch' })
    })
    const addJson = await addRes.json()
    assert.equal(addRes.status, 200)
    assert.equal(addJson.data.content_id, cachedMovie.id)
    assert.equal(addJson.data.status, 'plan_to_watch')

    const statusesARes = await fetch(`${baseUrl}/api/v1/watchlist/statuses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ items: [{ content_type: 'movie', tmdb_id: freshTmdbId }] })
    })
    const statusesAJson = await statusesARes.json()
    assert.equal(statusesARes.status, 200)
    assert.deepEqual(statusesAJson.data, { [`movie:${freshTmdbId}`]: 'plan_to_watch' })

    const statusesBRes = await fetch(`${baseUrl}/api/v1/watchlist/statuses`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ items: [{ content_type: 'movie', tmdb_id: freshTmdbId }] })
    })
    const statusesBJson = await statusesBRes.json()
    assert.equal(statusesBRes.status, 200)
    assert.deepEqual(statusesBJson.data, {})

    const delBRes = await fetch(`${baseUrl}/api/v1/watchlist/by-tmdb/movie/${freshTmdbId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` }
    })
    assert.equal(delBRes.status, 404)

    const delARes = await fetch(`${baseUrl}/api/v1/watchlist/by-tmdb/movie/${freshTmdbId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` }
    })
    assert.equal(delARes.status, 200)
  })

  it('Phase 6: genres in list, exact counts, same-row status change, concurrent duplicate adds, re-add, recommendation signals and cross-user RLS (live)', async () => {
    const tmdbId = Math.floor(Math.random() * 1000000) + 9600000
    const cached = await contentService.syncSharedContentMetadata({
      tmdb_id: tmdbId,
      content_type: 'movie',
      title: `Phase6 Watchlist Movie ${runSuffix}`,
      release_date: '2021-06-01',
      tmdb_rating: 7.7,
      genres: [
        { tmdb_genre_id: 878, name: 'Science Fiction' },
        { tmdb_genre_id: 28, name: 'Action' }
      ],
      metadata: {
        cache: {
          schema_version: TMDB_CACHE_SCHEMA_VERSION,
          detail_level: 'full',
          fetched_at: new Date().toISOString()
        }
      }
    })
    extraContentIds.push(cached.id)

    const call = async (token, method, route, body) => {
      const res = await fetch(`${baseUrl}/api/v1/watchlist${route}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body)
      })
      return { status: res.status, json: await res.json() }
    }
    const rowOf = async () => {
      const { data, error } = await admin
        .from('user_watchlist')
        .select('id, status, created_at, updated_at')
        .eq('user_id', userA.id)
        .eq('content_id', cached.id)
      assert.ifError(error)
      return data
    }
    const addBody = (status) => ({ content_type: 'movie', tmdb_id: tmdbId, status })

    const baseA = (await call(tokenA, 'GET', '/counts')).json.data
    const baseB = (await call(tokenB, 'GET', '/counts')).json.data

    // Concurrent duplicate adds -> exactly ONE row, every request succeeds with the same row id.
    const adds = await Promise.all(
      Array.from({ length: 6 }, () => call(tokenA, 'PUT', '/by-tmdb', addBody('plan_to_watch')))
    )
    assert.ok(adds.every((r) => r.status === 200))
    assert.equal(new Set(adds.map((r) => r.json.data.id)).size, 1)
    const afterAdd = await rowOf()
    assert.equal(afterAdd.length, 1)

    // Counts are exact and come from the database.
    const c1 = (await call(tokenA, 'GET', '/counts')).json.data
    assert.equal(c1.plan_to_watch, baseA.plan_to_watch + 1)
    assert.equal(c1.completed, baseA.completed)
    assert.equal(c1.total, c1.completed + c1.plan_to_watch)

    // List includes genre names (sorted) and honours the status filter.
    const listAll = (await call(tokenA, 'GET', '')).json.data
    const mine = listAll.find((r) => r.content_id === cached.id)
    assert.ok(mine, 'added title is listed')
    assert.deepEqual(mine.content.genres.map((g) => g.name), ['Action', 'Science Fiction'])
    assert.equal(mine.content.title, `Phase6 Watchlist Movie ${runSuffix}`)
    assert.equal('content_genres' in mine.content, false)
    const listPlan = (await call(tokenA, 'GET', '?status=plan_to_watch')).json.data
    const listDone = (await call(tokenA, 'GET', '?status=completed')).json.data
    assert.ok(listPlan.some((r) => r.content_id === cached.id))
    assert.ok(!listDone.some((r) => r.content_id === cached.id))
    assert.equal((await call(tokenA, 'GET', '?status=dropped')).status, 400)

    // Recommendation compatibility: Plan to Watch is excluded but NOT a positive signal.
    const sigPlan = await watchlistService.getRecommendationSignals(clientA, userA.id)
    assert.ok(sigPlan.excludedContentIds.includes(cached.id))
    assert.ok(!sigPlan.positiveContentIds.includes(cached.id))

    // Status change UPDATES the same row (same id + created_at), never delete/recreate.
    const change = await call(tokenA, 'PUT', '/by-tmdb', addBody('completed'))
    assert.equal(change.status, 200)
    const afterChange = await rowOf()
    assert.equal(afterChange.length, 1)
    assert.equal(afterChange[0].id, afterAdd[0].id)
    assert.equal(afterChange[0].created_at, afterAdd[0].created_at)
    assert.equal(afterChange[0].status, 'completed')
    assert.ok(new Date(afterChange[0].updated_at) >= new Date(afterAdd[0].updated_at))
    const c2 = (await call(tokenA, 'GET', '/counts')).json.data
    assert.equal(c2.completed, baseA.completed + 1)
    assert.equal(c2.plan_to_watch, baseA.plan_to_watch)
    const sigDone = await watchlistService.getRecommendationSignals(clientA, userA.id)
    assert.ok(sigDone.excludedContentIds.includes(cached.id))
    assert.ok(sigDone.positiveContentIds.includes(cached.id))

    // Invalid statuses are rejected by the API and by the database CHECK constraint.
    assert.equal((await call(tokenA, 'PUT', '/by-tmdb', addBody('dropped'))).status, 400)
    const { error: checkErr } = await clientA
      .from('user_watchlist')
      .update({ status: 'dropped' })
      .eq('id', afterAdd[0].id)
    assert.ok(checkErr, 'DB CHECK constraint rejects unknown statuses')

    // Cross-user isolation (API + direct PostgREST with User B's JWT).
    const bList = (await call(tokenB, 'GET', '')).json.data
    assert.ok(!bList.some((r) => r.content_id === cached.id))
    assert.deepEqual((await call(tokenB, 'GET', '/counts')).json.data, baseB)
    const { data: bSees } = await clientB.from('user_watchlist').select('id').eq('id', afterAdd[0].id)
    assert.equal(bSees.length, 0)
    const { data: bUpdated } = await clientB
      .from('user_watchlist')
      .update({ status: 'plan_to_watch' })
      .eq('id', afterAdd[0].id)
      .select()
    assert.equal((bUpdated || []).length, 0)
    const { error: bInsertErr } = await clientB
      .from('user_watchlist')
      .insert({ user_id: userA.id, content_id: cached.id, status: 'completed' })
    assert.ok(bInsertErr, "User B cannot insert rows for User A")
    const { data: bDeleted } = await clientB
      .from('user_watchlist')
      .delete()
      .eq('id', afterAdd[0].id)
      .select()
    assert.equal((bDeleted || []).length, 0)
    assert.equal((await rowOf())[0].status, 'completed', "User A's row is untouched")

    // Remove, double-remove (404), then re-add creates a fresh single row.
    assert.equal((await call(tokenA, 'DELETE', `/by-tmdb/movie/${tmdbId}`)).status, 200)
    assert.equal((await rowOf()).length, 0)
    assert.equal((await call(tokenA, 'DELETE', `/by-tmdb/movie/${tmdbId}`)).status, 404)
    const readd = await call(tokenA, 'PUT', '/by-tmdb', addBody('plan_to_watch'))
    assert.equal(readd.status, 200)
    assert.equal((await rowOf()).length, 1)
    assert.deepEqual((await call(tokenA, 'GET', '/counts')).json.data.plan_to_watch, baseA.plan_to_watch + 1)
    assert.equal((await call(tokenA, 'DELETE', `/by-tmdb/movie/${tmdbId}`)).status, 200)
    assert.deepEqual((await call(tokenA, 'GET', '/counts')).json.data, baseA)
  })

  it('Phase 8: race-free Top 3 Picks add, replace, remove/compact, reorder, parallel locks, signals & RLS (live)', async () => {
    const freshCache = {
      schema_version: TMDB_CACHE_SCHEMA_VERSION,
      detail_level: 'full',
      fetched_at: new Date().toISOString()
    }
    const seedCached = async (offset, contentType, title) => {
      const row = await contentService.syncSharedContentMetadata({
        tmdb_id: 9500000 + offset + Math.floor(Math.random() * 100000),
        content_type: contentType,
        title: `${title} ${runSuffix}`,
        poster_path: `/p8_${offset}.jpg`,
        tmdb_rating: 8.5,
        metadata: { cache: freshCache }
      })
      extraContentIds.push(row.id)
      return row
    }

    const [m1, m2, t1, t2, m3] = await Promise.all([
      seedCached(1, 'movie', 'Phase8 Movie 1'),
      seedCached(2, 'movie', 'Phase8 Movie 2'),
      seedCached(3, 'tv', 'Phase8 Series 1'),
      seedCached(4, 'tv', 'Phase8 Series 2'),
      seedCached(5, 'movie', 'Phase8 Movie 3')
    ])

    // Clear userA and userB picks before clean verification
    await clientA.from('user_top_picks').delete().eq('user_id', userA.id)
    await clientB.from('user_top_picks').delete().eq('user_id', userB.id)

    // Fail with clear actionable message if migration 202612080010 is not applied on hosted Supabase yet
    const probe = await clientA.rpc('add_top_pick', { p_content_id: m1.id })
    if (probe.error && probe.error.code === 'PGRST202') {
      assert.fail(
        'Missing PostgreSQL function public.add_top_pick (PGRST202). Apply supabase/migrations/202612080010_phase8_top_picks_ops.sql in Supabase Dashboard -> SQL Editor first.'
      )
    }
    await clientA.from('user_top_picks').delete().eq('user_id', userA.id)

    const api = async (token, method, sub, body) => {
      const res = await fetch(`${baseUrl}/api/v1/top-picks${sub}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      })
      return { status: res.status, json: await res.json() }
    }
    const targetOf = (row) => ({ content_type: row.content_type, tmdb_id: row.tmdb_id })

    // Unauthenticated rejected with 401
    assert.equal((await api(null, 'POST', '', targetOf(m1))).status, 401)
    assert.equal((await api(null, 'PUT', '/reorder', { content_ids: [m1.id, m2.id] })).status, 401)

    // Add 1, 2, 3 mixed Movie + TV -> ranks 1, 2, 3
    const add1 = await api(tokenA, 'POST', '', targetOf(m1))
    assert.equal(add1.status, 201)
    assert.deepEqual(add1.json.data.map((r) => r.rank), [1])

    const add2 = await api(tokenA, 'POST', '', targetOf(t1))
    assert.equal(add2.status, 201)
    assert.deepEqual(add2.json.data.map((r) => [r.rank, r.content_id]), [
      [1, m1.id],
      [2, t1.id]
    ])

    const add3 = await api(tokenA, 'POST', '', targetOf(m2))
    assert.equal(add3.status, 201)
    assert.deepEqual(add3.json.data.map((r) => [r.rank, r.content_id]), [
      [1, m1.id],
      [2, t1.id],
      [3, m2.id]
    ])

    // 4th pick -> 409 TopPicksFull; duplicate -> 409 DuplicatePick
    const fourth = await api(tokenA, 'POST', '', targetOf(t2))
    assert.equal(fourth.status, 409)
    assert.equal(fourth.json.error, 'TopPicksFull')

    const dupAdd = await api(tokenA, 'POST', '', targetOf(m1))
    assert.equal(dupAdd.status, 409)
    assert.equal(dupAdd.json.error, 'DuplicatePick')

    // Replace rank 2 -> keeps #1 & #3; replacing with existing title at #1 -> 409 DuplicatePick
    const rep2 = await api(tokenA, 'PATCH', '/2', targetOf(t2))
    assert.equal(rep2.status, 200)
    assert.deepEqual(rep2.json.data.map((r) => [r.rank, r.content_id]), [
      [1, m1.id],
      [2, t2.id],
      [3, m2.id]
    ])
    const repDup = await api(tokenA, 'PATCH', '/2', targetOf(m1))
    assert.equal(repDup.status, 409)
    assert.equal(repDup.json.error, 'DuplicatePick')

    // Remove rank 2 -> contiguous [1, 2]; then add m3 reuses rank 3
    const del2 = await api(tokenA, 'DELETE', '/2')
    assert.equal(del2.status, 200)
    assert.deepEqual(del2.json.data.map((r) => [r.rank, r.content_id]), [
      [1, m1.id],
      [2, m2.id]
    ])
    const reAdd3 = await api(tokenA, 'POST', '', targetOf(m3))
    assert.equal(reAdd3.status, 201)
    assert.deepEqual(reAdd3.json.data.map((r) => [r.rank, r.content_id]), [
      [1, m1.id],
      [2, m2.id],
      [3, m3.id]
    ])

    // Valid reorder & stale-set rejection (409 TopPicksStale)
    const reordered = await api(tokenA, 'PUT', '/reorder', { content_ids: [m3.id, m1.id, m2.id] })
    assert.equal(reordered.status, 200)
    assert.deepEqual(reordered.json.data.map((r) => [r.rank, r.content_id]), [
      [1, m3.id],
      [2, m1.id],
      [3, m2.id]
    ])
    const staleReorder = await api(tokenA, 'PUT', '/reorder', { content_ids: [m3.id, m1.id, t1.id] })
    assert.equal(staleReorder.status, 409)
    assert.equal(staleReorder.json.error, 'TopPicksStale')

    // Recommendation signals live-derived from current picks with weight 5 and exclusion set
    const signals = await topPicksService.getRecommendationSignals(clientA, userA.id)
    assert.deepEqual(signals.excludedContentIds, [m3.id, m1.id, m2.id])
    assert.ok(signals.weightedSignals.every((s) => s.weight === 5))

    // User B cannot see User A's picks and has independent capacity
    const bListBefore = await api(tokenB, 'GET', '')
    assert.equal(bListBefore.json.data.length, 0)

    // Two-of-three filled on User B -> 8 parallel adds race for the single remaining slot: 1 success, 3 total rows
    await api(tokenB, 'POST', '', targetOf(m1))
    await api(tokenB, 'POST', '', targetOf(m2))
    const raceCandidates = [t1, t2, m3]
    const burstOneSlot = await Promise.all(
      Array.from({ length: 8 }, (_, idx) => api(tokenB, 'POST', '', targetOf(raceCandidates[idx % raceCandidates.length])))
    )
    assert.equal(burstOneSlot.filter((r) => r.status === 201).length, 1)
    const bAfterOne = await api(tokenB, 'GET', '')
    assert.equal(bAfterOne.json.data.length, 3)

    // Full list -> 8 parallel adds: 0 successes, still 3 rows
    const burstFull = await Promise.all(
      Array.from({ length: 8 }, (_, idx) => api(tokenB, 'POST', '', targetOf(raceCandidates[idx % raceCandidates.length])))
    )
    assert.equal(burstFull.filter((r) => r.status === 201).length, 0)
    const bCurrentIds = (await api(tokenB, 'GET', '')).json.data.map((r) => r.content_id)

    // Parallel opposite reorders serialize cleanly with final ranks {1, 2, 3}
    const reversedIds = [...bCurrentIds].reverse()
    const oppReorders = await Promise.all([
      api(tokenB, 'PUT', '/reorder', { content_ids: bCurrentIds }),
      api(tokenB, 'PUT', '/reorder', { content_ids: reversedIds }),
      api(tokenB, 'PUT', '/reorder', { content_ids: bCurrentIds }),
      api(tokenB, 'PUT', '/reorder', { content_ids: reversedIds })
    ])
    assert.ok(oppReorders.every((r) => r.status === 200))
    const bFinal = (await api(tokenB, 'GET', '')).json.data
    assert.deepEqual(bFinal.map((r) => r.rank), [1, 2, 3])
    assert.equal(new Set(bFinal.map((r) => r.content_id)).size, 3)

    await clientA.from('user_watchlist').delete().in('user_id', [userA.id, userB.id])
    await clientA.from('user_top_picks').delete().eq('user_id', userA.id)
    await clientB.from('user_top_picks').delete().eq('user_id', userB.id)
  })

  it('Phase 10: profile updates, 33-char/case-collision validation, protected-field stripping, watchlist counts RLS & conditional avatar storage', async () => {
    const reqJson = async (token, method, path, body) => {
      const res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {})
        },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {})
      })
      return { status: res.status, json: await res.json().catch(() => null) }
    }

    const { data: beforeA } = await admin.from('profiles').select('*').eq('id', userA.id).single()
    const { data: beforeB } = await admin.from('profiles').select('*').eq('id', userB.id).single()
    const { data: authBeforeA } = await admin.auth.admin.getUserById(userA.id)
    const cleanWatchlistIds = [movieA.id, tvA.id]
    const storageCleanup = []

    try {
      // Unauthenticated -> 401
      assert.equal((await reqJson(null, 'GET', '/api/v1/profile')).status, 401)
      assert.equal((await reqJson(null, 'PATCH', '/api/v1/profile', { username: 'anon_try' })).status, 401)

      // A updates avatar_url -> PATCH 200 and GET returns it
      const testAvatarUrl = `https://cdn.watchio.test/avatar_${runSuffix}.webp`
      const avatarPatch = await reqJson(tokenA, 'PATCH', '/api/v1/profile', { avatar_url: testAvatarUrl })
      assert.equal(avatarPatch.status, 200)
      assert.equal(avatarPatch.json.data.avatar_url, testAvatarUrl)

      const afterGet = await reqJson(tokenA, 'GET', '/api/v1/profile')
      assert.equal(afterGet.status, 200)
      assert.equal(afterGet.json.data.avatar_url, testAvatarUrl)

      // Protected/forged fields only -> rejected cleanly (400), nothing changed
      const onlyProtected = await reqJson(tokenA, 'PATCH', '/api/v1/profile', {
        id: userB.id,
        user_id: userB.id,
        role: 'service_role',
        created_at: '2000-01-01T00:00:00.000Z',
        email: 'forged@watchio.test'
      })
      assert.equal(onlyProtected.status, 400)

      // Protected fields alongside valid username -> only username changes
      const safeRename = `p10_${runSuffix}`.slice(0, 32)
      const mixedPatch = await reqJson(tokenA, 'PATCH', '/api/v1/profile', {
        id: userB.id,
        user_id: userB.id,
        role: 'service_role',
        created_at: '2000-01-01T00:00:00.000Z',
        email: 'forged@watchio.test',
        username: safeRename
      })
      assert.equal(mixedPatch.status, 200)
      assert.equal(mixedPatch.json.data.username, safeRename)

      const { data: adminAfterA } = await admin.from('profiles').select('*').eq('id', userA.id).single()
      const { data: authAfterA } = await admin.auth.admin.getUserById(userA.id)
      const { data: adminAfterB } = await admin.from('profiles').select('*').eq('id', userB.id).single()
      assert.equal(adminAfterA.id, userA.id)
      assert.equal(adminAfterA.created_at, beforeA.created_at)
      assert.equal(authAfterA.user.email, authBeforeA.user.email)
      assert.equal(authAfterA.user.role, authBeforeA.user.role)
      assert.equal('user_id' in adminAfterA, false)
      assert.equal('role' in adminAfterA, false)
      assert.equal('email' in adminAfterA, false)
      assert.equal(adminAfterB.username, beforeB.username)
      assert.equal(adminAfterB.avatar_url, beforeB.avatar_url)

      // 33-character username -> 400 BadRequest (never truncated) & stored username unchanged
      const overLong = await reqJson(tokenA, 'PATCH', '/api/v1/profile', { username: 'u'.repeat(33) })
      assert.equal(overLong.status, 400)
      const { data: afterLongDb } = await admin.from('profiles').select('username').eq('id', userA.id).single()
      assert.equal(afterLongDb.username, safeRename)

      // Case-insensitive duplicate username -> 409 Conflict & stored username unchanged
      const dupCase = await reqJson(tokenA, 'PATCH', '/api/v1/profile', {
        username: beforeB.username.toUpperCase()
      })
      assert.equal(dupCase.status, 409)
      const { data: afterDupDb } = await admin.from('profiles').select('username').eq('id', userA.id).single()
      assert.equal(afterDupDb.username, safeRename)

      // Watchlist counts: B never reflects A's rows, and total = completed + plan_to_watch
      await admin
        .from('user_watchlist')
        .delete()
        .eq('user_id', userA.id)
        .in('content_id', cleanWatchlistIds)

      const baseCountsA = (await reqJson(tokenA, 'GET', '/api/v1/watchlist/counts')).json.data
      const baseCountsB = (await reqJson(tokenB, 'GET', '/api/v1/watchlist/counts')).json.data
      assert.equal(baseCountsB.total, baseCountsB.completed + baseCountsB.plan_to_watch)

      assert.equal(
        (await reqJson(tokenA, 'PUT', '/api/v1/watchlist', { content_id: movieA.id, status: 'completed' })).status,
        200
      )
      assert.equal(
        (await reqJson(tokenA, 'PUT', '/api/v1/watchlist', { content_id: tvA.id, status: 'plan_to_watch' })).status,
        200
      )

      const countsA = (await reqJson(tokenA, 'GET', '/api/v1/watchlist/counts')).json.data
      const countsB = (await reqJson(tokenB, 'GET', '/api/v1/watchlist/counts')).json.data
      assert.equal(countsA.completed, baseCountsA.completed + 1)
      assert.equal(countsA.plan_to_watch, baseCountsA.plan_to_watch + 1)
      assert.equal(countsA.total, countsA.completed + countsA.plan_to_watch)
      assert.deepEqual(countsB, baseCountsB)

      // Conditional Storage checks (only run if 202612090011_phase10_avatar_storage.sql was applied)
      const { data: avatarsBucket, error: bucketErr } = await admin.storage.getBucket('avatars')
      if (!avatarsBucket || bucketErr) {
        console.log('[Phase 10 Storage Integration] NOT RUN — migration 202612090011 not applied')
      } else {
        const tinyWebp = Buffer.from(
          'UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoBAAEAAwA0JaQAA3AA/vuUAAA=',
          'base64'
        )
        const ownPath = `${userA.id}/t_${runSuffix}.webp`
        const bKeepPath = `${userB.id}/keep_${runSuffix}.webp`

        const upOwn = await clientA.storage
          .from('avatars')
          .upload(ownPath, tinyWebp, { contentType: 'image/webp', upsert: false })
        assert.ifError(upOwn.error)
        storageCleanup.push(ownPath)

        const { data: pubData } = clientA.storage.from('avatars').getPublicUrl(ownPath)
        const pubRes = await fetch(pubData.publicUrl)
        assert.equal(pubRes.status, 200)

        const upCross = await clientA.storage
          .from('avatars')
          .upload(`${userB.id}/x_${runSuffix}.webp`, tinyWebp, { contentType: 'image/webp' })
        assert.ok(upCross.error, 'Cross-folder upload must be denied')

        const upAnon = await anon.storage
          .from('avatars')
          .upload(`${userA.id}/anon_${runSuffix}.webp`, tinyWebp, { contentType: 'image/webp' })
        assert.ok(upAnon.error, 'Anon upload must be denied')

        const upMime = await clientA.storage
          .from('avatars')
          .upload(`${userA.id}/bad_${runSuffix}.txt`, Buffer.from('plain text'), { contentType: 'text/plain' })
        assert.ok(upMime.error, 'text/plain must be rejected by avatars bucket')

        const upHuge = await clientA.storage
          .from('avatars')
          .upload(`${userA.id}/huge_${runSuffix}.webp`, Buffer.alloc(524289, 1), { contentType: 'image/webp' })
        assert.ok(upHuge.error, '>512 KB upload must be rejected by avatars bucket')

        const upBKeep = await clientB.storage
          .from('avatars')
          .upload(bKeepPath, tinyWebp, { contentType: 'image/webp' })
        assert.ifError(upBKeep.error)
        storageCleanup.push(bKeepPath)

        await clientA.storage.from('avatars').remove([bKeepPath])
        const { data: bList } = await admin.storage.from('avatars').list(userB.id)
        assert.ok(bList.some((o) => o.name === `keep_${runSuffix}.webp`), 'Cross-user remove must not delete B object')

        const rmOwn = await clientA.storage.from('avatars').remove([ownPath])
        assert.ifError(rmOwn.error)
        const { data: aList } = await admin.storage.from('avatars').list(userA.id)
        assert.equal(aList.some((o) => o.name === `t_${runSuffix}.webp`), false)
      }
    } finally {
      await admin
        .from('user_watchlist')
        .delete()
        .eq('user_id', userA.id)
        .in('content_id', cleanWatchlistIds)
      await admin
        .from('profiles')
        .update({ username: beforeA.username, avatar_url: beforeA.avatar_url })
        .eq('id', userA.id)
      if (storageCleanup.length > 0) {
        try {
          await admin.storage.from('avatars').remove(storageCleanup)
        } catch {
          // Ignore storage cleanup errors
        }
      }
    }
  })
})
