import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  watchlistService,
  shapeWatchlistRow,
  buildRecommendationSignals
} from '../services/watchlist.service.js'

const USER = '11111111-1111-4111-8111-111111111111'

/** Minimal chainable PostgREST stand-in that records filters and serves rows by range. */
function fakeSupabase(rows, { countByStatus } = {}) {
  const calls = []
  return {
    calls,
    from(table) {
      const q = { table, filters: [], range: null, head: false }
      const api = {
        select(_cols, opts) {
          q.head = Boolean(opts?.head)
          return api
        },
        eq(col, val) {
          q.filters.push([col, val])
          return api
        },
        order() {
          return api
        },
        range(from, to) {
          q.range = [from, to]
          return api
        },
        then(resolve, reject) {
          calls.push(q)
          let result
          if (q.head) {
            const status = q.filters.find(([c]) => c === 'status')?.[1]
            result = { count: countByStatus?.[status] ?? 0, error: null }
          } else {
            let data = rows
            for (const [c, v] of q.filters) data = data.filter((r) => r[c] === v)
            const [from, to] = q.range || [0, data.length]
            result = { data: data.slice(from, to + 1), error: null }
          }
          return Promise.resolve(result).then(resolve, reject)
        }
      }
      return api
    }
  }
}

function makeRow(i, status = 'plan_to_watch') {
  return {
    id: `row-${String(i).padStart(5, '0')}`,
    user_id: USER,
    content_id: `content-${i}`,
    status,
    content: {
      id: `content-${i}`,
      tmdb_id: i,
      content_type: 'movie',
      title: `Title ${i}`,
      release_date: '2020-01-01',
      poster_path: '/p.jpg',
      tmdb_rating: 7.5,
      content_genres: [
        { genre: { id: 'g2', tmdb_genre_id: 878, name: 'Science Fiction' } },
        { genre: { id: 'g1', tmdb_genre_id: 28, name: 'Action' } },
        { genre: null }
      ]
    }
  }
}

describe('Phase 6 watchlist service', () => {
  it('flattens content_genres into sorted content.genres and never leaks the raw embed', () => {
    const shaped = shapeWatchlistRow(makeRow(1))
    assert.deepEqual(
      shaped.content.genres.map((g) => g.name),
      ['Action', 'Science Fiction']
    )
    assert.equal('content_genres' in shaped.content, false)
    assert.equal(shaped.content.title, 'Title 1')
    assert.deepEqual(shapeWatchlistRow({ id: 'x', content: null }), { id: 'x', content: null })
  })

  it('lists every row across internal pages (more than one page) for the caller only and honours the status filter', async () => {
    const rows = [
      ...Array.from({ length: 450 }, (_, i) => makeRow(i + 1, i % 3 === 0 ? 'completed' : 'plan_to_watch')),
      { ...makeRow(9999), user_id: '99999999-9999-4999-8999-999999999999' }
    ]
    const supa = fakeSupabase(rows)
    const all = await watchlistService.listOwnWatchlist(supa, USER)
    assert.equal(all.length, 450)
    assert.ok(supa.calls.length >= 3, 'should page through the data')
    assert.ok(supa.calls.every((c) => c.filters.some(([k, v]) => k === 'user_id' && v === USER)))

    const completed = await watchlistService.listOwnWatchlist(fakeSupabase(rows), USER, 'completed')
    assert.equal(completed.length, 150)
    assert.ok(completed.every((r) => r.status === 'completed'))
  })

  it('propagates database errors from list and counts', async () => {
    const failing = {
      from() {
        const api = {
          select: () => api,
          eq: () => api,
          order: () => api,
          range: () => api,
          then: (resolve) => resolve({ data: null, count: null, error: new Error('db down') })
        }
        return api
      }
    }
    await assert.rejects(() => watchlistService.listOwnWatchlist(failing, USER), /db down/)
    await assert.rejects(() => watchlistService.getCounts(failing, USER), /db down/)
  })

  it('returns exact counts per status plus total (head-only count queries)', async () => {
    const supa = fakeSupabase([], { countByStatus: { completed: 7, plan_to_watch: 3 } })
    const counts = await watchlistService.getCounts(supa, USER)
    assert.deepEqual(counts, { completed: 7, plan_to_watch: 3, total: 10 })
    assert.equal(supa.calls.length, 2)
    assert.ok(supa.calls.every((c) => c.head))
    assert.ok(supa.calls.every((c) => c.filters.some(([k, v]) => k === 'user_id' && v === USER)))

    const empty = await watchlistService.getCounts(fakeSupabase([]), USER)
    assert.deepEqual(empty, { completed: 0, plan_to_watch: 0, total: 0 })
  })

  it('classifies recommendation signals: both statuses excluded, only Completed positive', async () => {
    const signals = buildRecommendationSignals([
      { content_id: 'a', status: 'completed' },
      { content_id: 'b', status: 'plan_to_watch' },
      { content_id: 'c', status: 'something_else' },
      { content_id: null, status: 'completed' }
    ])
    assert.deepEqual(signals.excludedContentIds, ['a', 'b'])
    assert.deepEqual(signals.positiveContentIds, ['a'])
    assert.deepEqual(buildRecommendationSignals(null), { excludedContentIds: [], positiveContentIds: [] })

    const viaService = await watchlistService.getRecommendationSignals(
      fakeSupabase([
        { user_id: USER, content_id: 'x', status: 'completed' },
        { user_id: USER, content_id: 'y', status: 'plan_to_watch' }
      ]),
      USER
    )
    assert.deepEqual(viaService.excludedContentIds.sort(), ['x', 'y'])
    assert.deepEqual(viaService.positiveContentIds, ['x'])
  })
})
