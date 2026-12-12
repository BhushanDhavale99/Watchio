import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import express from 'express'
import { recommendationsController } from '../controllers/recommendations.controller.js'
import { validateRecommendationQuery } from '../validators/recommendations.validator.js'
import { errorHandler } from '../middleware/errorHandler.js'
import { createTmdbRateLimiter } from '../middleware/tmdbRateLimit.js'
import recommendationsRouter from '../routes/recommendations.routes.js'
import { recommendationService } from '../services/recommendations.service.js'

describe('GET /recommendations validation + controller', () => {
  it('accepts no params or a round 0..4 and rejects everything else', () => {
    assert.deepEqual(validateRecommendationQuery({}), { round: 0 })
    assert.deepEqual(validateRecommendationQuery({ round: '3' }), { round: 3 })
    for (const bad of [{ round: '5' }, { round: '-1' }, { round: 'abc' }, { round: '1.5' }, { round: ['1', '2'] }, { round: '' }, { user_id: 'x' }, { round: '1', extra: '1' }]) {
      assert.throws(() => validateRecommendationQuery(bad), (e) => e?.statusCode === 400, JSON.stringify(bad))
    }
  })

  it('derives the user from the verified session, passes the round, and never lets the client choose the user', async () => {
    const calls = []
    const original = recommendationService.getRecommendations
    recommendationService.getRecommendations = async (supabase, userId, opts) => {
      calls.push({ supabase, userId, opts })
      return { data: { mode: 'personalized', slots: [] }, meta: { cached: false, stale: false } }
    }
    const app = express()
    app.get('/recommendations', (req, _res, next) => { req.user = { id: 'verified-user' }; req.supabase = { tag: 'user-scoped' }; next() }, recommendationsController.get)
    app.use(errorHandler)
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)) })
    try {
      const base = `http://127.0.0.1:${srv.address().port}`
      const ok = await fetch(`${base}/recommendations?round=2`)
      const body = await ok.json()
      assert.equal(ok.status, 200)
      assert.equal(ok.headers.get('cache-control'), 'private, no-store')
      assert.deepEqual(body, { ok: true, data: { mode: 'personalized', slots: [] }, meta: { cached: false, stale: false } })
      assert.deepEqual(calls[0], { supabase: { tag: 'user-scoped' }, userId: 'verified-user', opts: { round: 2 } })

      const bad = await fetch(`${base}/recommendations?user_id=someone-else`)
      assert.equal(bad.status, 400)
      assert.equal((await bad.json()).ok, false)
      assert.equal(calls.length, 1)

      recommendationService.getRecommendations = async () => { throw Object.assign(new Error('x'), { statusCode: 503, code: 'RecommendationsUnavailable' }) }
      const down = await fetch(`${base}/recommendations`)
      assert.equal(down.status, 503)
    } finally {
      recommendationService.getRecommendations = original
      await new Promise((resolve) => srv.close(resolve))
    }
  })

  it('is rate limited per user with its own message, and the real router applies a limiter after auth', async () => {
    const layerNames = recommendationsRouter.stack.map((l) => l.handle?.name)
    assert.ok(layerNames.includes('tmdbRateLimit'), `router layers: ${layerNames.join(', ')}`)
    assert.ok(layerNames.indexOf('tmdbRateLimit') > layerNames.indexOf('requireAuth'), 'limiter must run after requireAuth so it keys on the user id')

    const app = express()
    let calls = 0
    app.use((req, _res, next) => { req.user = { id: 'limited-user' }; next() })
    app.use(createTmdbRateLimiter({ maxRequests: 2, windowMs: 60_000, message: 'Too many recommendation requests. Please wait a moment and try again.' }))
    app.get('/r', (_req, res) => { calls += 1; res.json({ ok: true }) })
    app.use(errorHandler)
    const srv = await new Promise((resolve) => { const s = app.listen(0, () => resolve(s)) })
    try {
      const base = `http://127.0.0.1:${srv.address().port}`
      assert.equal((await fetch(`${base}/r`)).status, 200)
      assert.equal((await fetch(`${base}/r`)).status, 200)
      const limited = await fetch(`${base}/r`)
      assert.equal(limited.status, 429)
      assert.ok(Number(limited.headers.get('retry-after')) >= 1)
      const body = await limited.json()
      assert.equal(body.error, 'RateLimited')
      assert.match(body.message, /recommendation requests/)
      assert.equal(calls, 2)
    } finally {
      await new Promise((resolve) => srv.close(resolve))
    }
  })
})
