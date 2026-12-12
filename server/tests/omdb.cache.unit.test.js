import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createOmdbClient } from '../services/omdb/omdbClient.js'

const GOOD = { Response: 'True', imdbRating: '8.8', imdbVotes: '1,000,000', Metascore: '70', Ratings: [] }
const respond = (json) => ({ ok: true, json: async () => json })

describe('OMDb client: failures are not cached for the full TTL', () => {
  it('a network error is retried after the short failure window, then the good answer is cached for the full TTL', async () => {
    let t = 1_000_000
    let calls = 0
    const client = createOmdbClient({
      apiKey: 'k',
      now: () => t,
      async fetchImpl() {
        calls += 1
        if (calls === 1) throw new Error('network blip')
        return respond(GOOD)
      }
    })
    assert.equal((await client.getByImdbId('tt0000001')).imdb, null)
    assert.equal(calls, 1)
    t += 10_000 // still inside the 60 s failure window: no hammering
    assert.equal((await client.getByImdbId('tt0000001')).imdb, null)
    assert.equal(calls, 1)
    t += 60_000 // failure window over: retry
    const ok = await client.getByImdbId('tt0000001')
    assert.equal(ok.imdb.rating, 8.8)
    assert.equal(calls, 2)
    t += 23 * 60 * 60 * 1000 // success is cached for the long TTL
    await client.getByImdbId('tt0000001')
    assert.equal(calls, 2)
  })

  it('HTTP 429/500, unreadable bodies and quota errors are transient; "not found" is a real answer and stays cached', async () => {
    let t = 5_000_000
    const bodies = [
      { ok: false, status: 429 },
      respond(null),
      respond({ Response: 'False', Error: 'Request limit reached!' }),
      respond({ Response: 'False', Error: 'Incorrect IMDb ID.' })
    ]
    let i = 0
    const client = createOmdbClient({ apiKey: 'k', now: () => t, async fetchImpl() { return bodies[Math.min(i++, bodies.length - 1)] } })
    for (const id of ['tt0000002', 'tt0000003', 'tt0000004']) {
      i = ['tt0000002', 'tt0000003', 'tt0000004'].indexOf(id)
      await client.getByImdbId(id)
      const before = i
      t += 61_000
      await client.getByImdbId(id) // retried because the first answer was transient
      assert.ok(i > before, `${id} should be retried after the failure window`)
    }
    i = 3
    await client.getByImdbId('tt0000005')
    const callsAfterFirst = i
    t += 61_000
    await client.getByImdbId('tt0000005') // "not found" cached: no new request
    assert.equal(i, callsAfterFirst)
  })

  it('never logs the key or the URL', async () => {
    const warnings = []
    const orig = console.warn
    console.warn = (...a) => warnings.push(a.join(' '))
    try {
      const secret = 'super-secret-omdb-token-987'
      const client = createOmdbClient({ apiKey: secret, async fetchImpl() { const e = new Error(`GET https://x/?apikey=${secret}`); e.name = 'AbortError'; throw e } })
      await client.getByImdbId('tt0000009')
      assert.ok(warnings.length > 0)
      for (const w of warnings) assert.ok(!w.includes(secret) && !w.includes('apikey='))
    } finally { console.warn = orig }
  })
})
