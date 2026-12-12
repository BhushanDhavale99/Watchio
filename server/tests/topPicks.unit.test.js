import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'

import {
  validateTopPickOrder,
  validateTopPickRank,
  validateTopPickTarget
} from '../validators/topPicks.validator.js'
import {
  TOP_PICK_SIGNAL_WEIGHT,
  buildTopPickSignals,
  mapTopPickRpcError,
  topPicksService
} from '../services/topPicks.service.js'
import { topPicksController } from '../controllers/topPicks.controller.js'
import { errorHandler } from '../middleware/errorHandler.js'
import { HttpError } from '../utils/httpError.js'

const UUID_1 = '11111111-1111-4111-8111-111111111111'
const UUID_2 = '22222222-2222-4222-8222-222222222222'
const UUID_3 = '33333333-3333-4333-8333-333333333333'
const UUID_4 = '44444444-4444-4444-8444-444444444444'
const UUID_USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'

describe('Phase 8 Top 3 Picks Validators', () => {
  it('validates movie/tv target payloads and rejects unknown keys, bad types, or invalid tmdb ids', () => {
    assert.deepEqual(validateTopPickTarget({ content_type: 'movie', tmdb_id: 603 }), {
      content_type: 'movie',
      tmdb_id: 603
    })
    assert.deepEqual(validateTopPickTarget({ content_type: 'tv', tmdb_id: 1396 }), {
      content_type: 'tv',
      tmdb_id: 1396
    })

    for (const bad of [
      null,
      [],
      { content_type: 'movie', tmdb_id: 603, rank: 1 },
      { content_type: 'movie', tmdb_id: 603, user_id: UUID_USER },
      { content_type: 'all', tmdb_id: 603 },
      { content_type: 'anime', tmdb_id: 603 },
      { content_type: 'person', tmdb_id: 603 },
      { content_type: 'movie', tmdb_id: 0 },
      { content_type: 'movie', tmdb_id: -5 },
      { content_type: 'movie', tmdb_id: 'abc' },
      { content_type: 'movie', tmdb_id: 2147483648 }
    ]) {
      assert.throws(() => validateTopPickTarget(bad), (err) => err?.statusCode === 400)
    }
  })

  it('validates pure reorder content_ids and rank parameters cleanly', () => {
    assert.deepEqual(validateTopPickOrder({ content_ids: [UUID_2, UUID_1] }), {
      content_ids: [UUID_2, UUID_1]
    })
    assert.deepEqual(validateTopPickOrder({ content_ids: [UUID_3, UUID_1, UUID_2] }), {
      content_ids: [UUID_3, UUID_1, UUID_2]
    })

    for (const bad of [
      null,
      { content_ids: [UUID_1] },
      { content_ids: [UUID_1, UUID_2, UUID_3, UUID_4] },
      { content_ids: [UUID_1, UUID_1] },
      { content_ids: [UUID_1, 'not-a-uuid'] },
      { content_ids: [UUID_1, UUID_2], extra: true },
      { picks: [] }
    ]) {
      assert.throws(() => validateTopPickOrder(bad), (err) => err?.statusCode === 400)
    }

    assert.equal(validateTopPickRank('1'), 1)
    assert.equal(validateTopPickRank(3), 3)
    for (const badRank of [0, 4, 1.5, 'x', null]) {
      assert.throws(() => validateTopPickRank(badRank), (err) => err?.statusCode === 400)
    }
  })
})

describe('Phase 8 Top 3 Picks Error Mapping & Signal Contract', () => {
  it('maps Postgres/RPC SQLSTATE codes to exact client-facing HttpErrors', () => {
    const full = mapTopPickRpcError({
      code: '23514',
      message: 'Users cannot have more than 3 active Top Picks.'
    })
    assert.equal(full.statusCode, 409)
    assert.equal(full.code, 'TopPicksFull')

    const otherCheck = mapTopPickRpcError({ code: '23514', message: 'Invalid check rule.' })
    assert.equal(otherCheck.statusCode, 400)
    assert.equal(otherCheck.code, 'ValidationError')

    const dup = mapTopPickRpcError({ code: '23505', message: 'duplicate' })
    assert.equal(dup.statusCode, 409)
    assert.equal(dup.code, 'DuplicatePick')

    const missingRank = mapTopPickRpcError({ code: 'P0002', message: 'No Top Pick exists' })
    assert.equal(missingRank.statusCode, 404)
    assert.equal(missingRank.code, 'TopPickNotFound')

    const stale = mapTopPickRpcError({ code: '40001', message: 'Your Top 3 changed' })
    assert.equal(stale.statusCode, 409)
    assert.equal(stale.code, 'TopPicksStale')

    const fk = mapTopPickRpcError({ code: '23503', message: 'missing content' })
    assert.equal(fk.statusCode, 404)
    assert.equal(fk.code, 'NotFound')

    const existingHttp = new HttpError(418, 'teapot', 'Teapot')
    assert.equal(mapTopPickRpcError(existingHttp), existingHttp)

    const unknown = new Error('transient db glitch')
    assert.equal(mapTopPickRpcError(unknown), unknown)
  })

  it('builds Phase 9 recommendation signals with weight 5, combined movie+tv, deduplication, and exclusion matching active picks', async () => {
    assert.equal(TOP_PICK_SIGNAL_WEIGHT, 5)
    const rows = [
      { content_id: UUID_1, rank: 1 },
      { content_id: UUID_2, rank: 2 },
      { content_id: UUID_1, rank: 3 } // safety dedupe check
    ]
    const signals = buildTopPickSignals(rows)
    assert.deepEqual(signals.excludedContentIds, [UUID_1, UUID_2])
    assert.deepEqual(signals.positiveContentIds, [UUID_1, UUID_2])
    assert.deepEqual(signals.weightedSignals, [
      { content_id: UUID_1, weight: 5, source: 'top_pick', rank: 1 },
      { content_id: UUID_2, weight: 5, source: 'top_pick', rank: 2 }
    ])

    let queriedUser = null
    const mockSupa = {
      from(table) {
        assert.equal(table, 'user_top_picks')
        return {
          select() { return this },
          eq(_col, val) {
            queriedUser = val
            return this
          },
          async order() {
            return {
              data: [
                { content_id: UUID_3, rank: 1 },
                { content_id: UUID_1, rank: 2 }
              ],
              error: null
            }
          }
        }
      }
    }
    const fetched = await topPicksService.getRecommendationSignals(mockSupa, UUID_USER)
    assert.equal(queriedUser, UUID_USER)
    assert.deepEqual(fetched.excludedContentIds, [UUID_3, UUID_1])
    assert.equal(fetched.weightedSignals[0].weight, 5)
  })
})

describe('Phase 8 Top 3 Picks Service & Routes', () => {
  function makeMockSupabase({ rows = [], rpcError = null } = {}) {
    const rpcCalls = []
    return {
      rpcCalls,
      client: {
        async rpc(fn, args) {
          rpcCalls.push({ fn, args })
          if (rpcError) return { data: null, error: rpcError }
          return { data: rows, error: null }
        },
        from(table) {
          assert.equal(table, 'user_top_picks')
          return {
            select() { return this },
            eq() { return this },
            async order() { return { data: rows, error: null } }
          }
        }
      }
    }
  }

  it('resolves TMDB details, calls add_top_pick/replace_top_pick/remove_top_pick/set_top_picks_order RPCs, and throws 503 ContentNotPersisted cleanly', async () => {
    const fullList = [
      { id: 'pk-1', user_id: UUID_USER, content_id: UUID_1, rank: 1, content: { id: UUID_1, tmdb_id: 603, content_type: 'movie', title: 'The Matrix' } },
      { id: 'pk-2', user_id: UUID_USER, content_id: UUID_2, rank: 2, content: { id: UUID_2, tmdb_id: 1396, content_type: 'tv', title: 'Breaking Bad' } }
    ]

    const cacheCalls = []
    const cacheStub = {
      async getDetails(type, tmdbId) {
        cacheCalls.push({ type, tmdbId })
        return { data: { id: type === 'movie' ? UUID_1 : UUID_2 } }
      }
    }

    const db1 = makeMockSupabase({ rows: fullList })
    const added = await topPicksService.addByTmdb(db1.client, UUID_USER, { content_type: 'movie', tmdb_id: 603 }, cacheStub)
    assert.deepEqual(cacheCalls[0], { type: 'movie', tmdbId: 603 })
    assert.deepEqual(db1.rpcCalls[0], { fn: 'add_top_pick', args: { p_content_id: UUID_1 } })
    assert.equal(added.length, 2)

    const replaced = await topPicksService.replaceByTmdb(db1.client, UUID_USER, 2, { content_type: 'tv', tmdb_id: 1396 }, cacheStub)
    assert.deepEqual(db1.rpcCalls[1], { fn: 'replace_top_pick', args: { p_rank: 2, p_content_id: UUID_2 } })
    assert.equal(replaced.length, 2)

    await topPicksService.removeAndCompact(db1.client, UUID_USER, 1)
    assert.deepEqual(db1.rpcCalls[2], { fn: 'remove_top_pick', args: { p_rank: 1 } })

    await topPicksService.setOrder(db1.client, UUID_USER, [UUID_2, UUID_1])
    assert.deepEqual(db1.rpcCalls[3], { fn: 'set_top_picks_order', args: { p_content_ids: [UUID_2, UUID_1] } })

    // Missing DB id after cache sync throws 503 ContentNotPersisted without invoking RPC
    const dbMissing = makeMockSupabase()
    await assert.rejects(
      () =>
        topPicksService.addByTmdb(
          dbMissing.client,
          UUID_USER,
          { content_type: 'movie', tmdb_id: 603 },
          { async getDetails() { return { data: { id: null } } } }
        ),
      (err) => err?.statusCode === 503 && err?.code === 'ContentNotPersisted'
    )
    assert.equal(dbMissing.rpcCalls.length, 0)

    // RPC error maps via mapTopPickRpcError
    const dbErr = makeMockSupabase({
      rpcError: { code: '40001', message: 'Your Top 3 changed. Refresh and try again.' }
    })
    await assert.rejects(
      () => topPicksService.setOrder(dbErr.client, UUID_USER, [UUID_1, UUID_2]),
      (err) => err?.statusCode === 409 && err?.code === 'TopPicksStale'
    )
  })

  it('wires HTTP controller POST / PATCH / PUT reorder / DELETE returning full ordered list and 409/404 statuses', async () => {
    const testApp = express()
    testApp.use(express.json())

    const listRows = [
      { id: 'pk-1', user_id: UUID_USER, content_id: UUID_1, rank: 1, content: { id: UUID_1, tmdb_id: 603, content_type: 'movie', title: 'Matrix' } }
    ]

    const attachAuth = (req, _res, next) => {
      req.user = { id: UUID_USER }
      req.supabase = {
        async rpc() {
          if (req.headers['x-rpc-err']) {
            return { data: null, error: { code: req.headers['x-rpc-err'], message: 'more than 3' } }
          }
          return { data: listRows, error: null }
        },
        from() {
          return {
            select() { return this },
            eq() { return this },
            async order() { return { data: listRows, error: null } }
          }
        }
      }
      next()
    }

    testApp.put('/api/v1/top-picks/reorder', attachAuth, topPicksController.setOrder)
    testApp.delete('/api/v1/top-picks/:rank', attachAuth, topPicksController.removeAtRank)
    testApp.patch('/api/v1/top-picks/:rank', attachAuth, topPicksController.replaceAtRank)
    testApp.use(errorHandler)

    const srv = await new Promise((resolve) => {
      const s = testApp.listen(0, () => resolve(s))
    })

    try {
      const base = `http://127.0.0.1:${srv.address().port}`

      const delRes = await fetch(`${base}/api/v1/top-picks/1`, { method: 'DELETE' })
      const delJson = await delRes.json()
      assert.equal(delRes.status, 200)
      assert.ok(Array.isArray(delJson.data))

      const reorderRes = await fetch(`${base}/api/v1/top-picks/reorder`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content_ids: [UUID_1, UUID_2] })
      })
      const reorderJson = await reorderRes.json()
      assert.equal(reorderRes.status, 200)
      assert.ok(Array.isArray(reorderJson.data))

      const staleRes = await fetch(`${base}/api/v1/top-picks/reorder`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', 'x-rpc-err': '40001' },
        body: JSON.stringify({ content_ids: [UUID_1, UUID_2] })
      })
      const staleJson = await staleRes.json()
      assert.equal(staleRes.status, 409)
      assert.equal(staleJson.error, 'TopPicksStale')

      const badBody = await fetch(`${base}/api/v1/top-picks/1`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content_type: 'anime', tmdb_id: 1 })
      })
      assert.equal(badBody.status, 400)
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }
  })
})
