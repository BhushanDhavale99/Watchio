import test from 'node:test'
import assert from 'node:assert/strict'
import { createResponseCache } from '../services/tmdb/responseCache.js'

test('response cache reuses a fresh value until TTL expires', async () => {
  let now = 100
  let calls = 0
  const cache = createResponseCache({ ttlMs: 50, now: () => now })
  const key = cache.makeKey('discover:movie', { page: 1, sort: 'popularity' })

  const first = await cache.getOrLoad(key, async () => ({ call: ++calls }))
  const second = await cache.getOrLoad(key, async () => ({ call: ++calls }))
  assert.equal(first.call, 1)
  assert.equal(second.call, 1)
  assert.equal(calls, 1)

  now = 151
  const third = await cache.getOrLoad(key, async () => ({ call: ++calls }))
  assert.equal(third.call, 2)
  assert.equal(calls, 2)
})

test('concurrent requests for the same key share one loader', async () => {
  let calls = 0
  const cache = createResponseCache({ ttlMs: 1000 })
  const key = cache.makeKey('trending', { window: 'day', page: 1 })

  const loader = async () => {
    calls += 1
    await new Promise((resolve) => setTimeout(resolve, 10))
    return { data: ['one-result'] }
  }

  const [a, b, c] = await Promise.all([
    cache.getOrLoad(key, loader),
    cache.getOrLoad(key, loader),
    cache.getOrLoad(key, loader)
  ])

  assert.equal(calls, 1)
  assert.deepEqual(a, b)
  assert.deepEqual(b, c)
})

test('failed loaders are not cached and a later request can recover', async () => {
  const cache = createResponseCache({ ttlMs: 1000 })
  const key = cache.makeKey('popular', { type: 'tv' })
  let calls = 0

  await assert.rejects(cache.getOrLoad(key, async () => {
    calls += 1
    throw new Error('upstream unavailable')
  }), /upstream unavailable/)

  const recovered = await cache.getOrLoad(key, async () => {
    calls += 1
    return { data: ['recovered'] }
  })

  assert.equal(calls, 2)
  assert.deepEqual(recovered.data, ['recovered'])
})

test('cache keys are stable regardless of query property order', () => {
  const cache = createResponseCache()
  assert.equal(
    cache.makeKey('discover', { page: 1, sort: 'rating' }),
    cache.makeKey('discover', { sort: 'rating', page: 1 })
  )
})

test('LRU capacity is bounded and expired entries are removed', async () => {
  let now = 0
  const cache = createResponseCache({ ttlMs: 100, maxEntries: 2, now: () => now })

  await cache.getOrLoad('a', async () => 'A')
  await cache.getOrLoad('b', async () => 'B')
  await cache.getOrLoad('c', async () => 'C')
  assert.equal(cache.stats().entries, 2)

  now = 101
  assert.equal(cache.stats().entries, 0)
})
