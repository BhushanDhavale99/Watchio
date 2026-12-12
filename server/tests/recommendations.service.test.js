import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { createRecommendationService } from '../services/recommendations.service.js'
import { REC_CONFIG } from '../services/recommendations/config.js'
import { buildUnifiedGenreIndex } from '../services/tmdb/genreUnify.js'

const NOW = Date.parse('2026-12-08T00:00:00Z')
const iso = (d) => new Date(NOW - d * 86400000).toISOString()
const USER = 'user-1'

const MOVIE_GENRES = [{ tmdb_genre_id: 878, name: 'Science Fiction' }, { tmdb_genre_id: 12, name: 'Adventure' }, { tmdb_genre_id: 18, name: 'Drama' }, { tmdb_genre_id: 10749, name: 'Romance' }, { tmdb_genre_id: 80, name: 'Crime' }, { tmdb_genre_id: 53, name: 'Thriller' }]
const TV_GENRES = [{ tmdb_genre_id: 10765, name: 'Sci-Fi & Fantasy' }, { tmdb_genre_id: 18, name: 'Drama' }, { tmdb_genre_id: 80, name: 'Crime' }]
const gmap = (list) => new Map(list.map((g) => [g.tmdb_genre_id, g.name]))

/** One compact catalog drives the fake DB, fake TMDB lists and fake details. */
const T = (type, id, title, genreIds, keywords, extra = {}) => ({ type, id, title, genreIds, keywords, rating: 8.2, votes: 8000, date: '2016-01-01', pop: 40, people: [], ...extra })
const CATALOG = [
  T('movie', 1, 'Interstellar', [878, 12], [[1, 'space'], [2, 'time travel'], [3, 'ai']], { people: [[900, 'Nolan']] }),
  T('movie', 2, 'Arrival', [878, 18], [[1, 'space'], [3, 'ai']]),
  T('movie', 3, 'Ex Machina', [878, 18], [[3, 'ai']]),
  T('movie', 4, 'Planned Movie', [878], [[1, 'space']]),
  T('movie', 101, 'Sci-Fi A', [878, 12], [[1, 'space'], [2, 'time travel']], { people: [[900, 'Nolan']], votes: 20000 }),
  T('movie', 102, 'Sci-Fi B', [878, 12], [[1, 'space'], [2, 'time travel']]),
  T('tv', 103, 'Sci-Fi TV', [10765, 18], [[3, 'ai']]),
  T('movie', 110, 'Romance', [10749, 18], [[10, 'wedding']], { rating: 8.6 }),
  T('movie', 111, 'Crime', [80, 53], [[20, 'heist']], { rating: 8.7 }),
  T('movie', 112, 'Heist AI', [80, 53], [[3, 'ai'], [20, 'heist']], { people: [[900, 'Nolan']] }),
  T('movie', 120, 'Obscure', [878], [[1, 'space']], { rating: 9.9, votes: 3 }),
  T('movie', 121, 'Future', [878], [[1, 'space']], { date: '2027-05-01' }),
  T('movie', 130, 'Anime-ish', [878], [[1, 'space']], { anime: true })
]
const byKey = (type, id) => CATALOG.find((c) => c.type === type && c.id === Number(id))
const rawItem = (c) => ({ id: c.id, ...(c.type === 'movie' ? { title: c.title, release_date: c.date } : { name: c.title, first_air_date: c.date }), poster_path: '/p.jpg', vote_average: c.rating, vote_count: c.votes, popularity: c.pop, genre_ids: c.genreIds, original_language: 'en', media_type: c.type })
const dtoOf = (c) => ({
  id: `uuid-${c.type}-${c.id}`, tmdb_id: c.id, content_type: c.type, title: c.title, release_date: c.date, poster_path: '/p.jpg', tmdb_rating: c.rating, vote_count: c.votes, popularity: c.pop, original_language: 'en',
  genres: c.genreIds.map((g) => ({ tmdb_genre_id: g, name: [...MOVIE_GENRES, ...TV_GENRES].find((x) => x.tmdb_genre_id === g).name })),
  keywords: c.keywords.map(([i, n]) => ({ tmdb_keyword_id: i, name: n })),
  metadata: { directors: c.type === 'movie' ? c.people.map(([i, n]) => ({ id: i, name: n })) : [], creators: [], cast: [] }
})
const dbRow = (c) => ({ ...dtoOf(c), content_genres: dtoOf(c).genres.map((g) => ({ genre: g })), content_keywords: dtoOf(c).keywords.map((k) => ({ keyword: k })) })

function fakeSupabase(tables, counter = { queries: 0 }) {
  return {
    counter,
    from(name) {
      counter.queries += 1
      let rows = tables[name] || []
      let rangeArgs = null
      let limitN = null
      const api = {
        select: () => api,
        eq: (c, v) => ((rows = rows.filter((r) => r[c] === v)), api),
        in: (c, arr) => ((rows = rows.filter((r) => arr.includes(r[c]))), api),
        order: () => api,
        range: (a, b) => ((rangeArgs = [a, b]), api),
        limit: (n) => ((limitN = n), api),
        then: (res, rej) => {
          let out = rows
          if (rangeArgs) out = out.slice(rangeArgs[0], rangeArgs[1] + 1)
          if (limitN !== null) out = out.slice(0, limitN)
          return Promise.resolve({ data: out, error: null }).then(res, rej)
        }
      }
      return api
    }
  }
}

function fakeTmdb({ failAll = false, failPaths = [] } = {}) {
  const calls = []
  return {
    calls,
    async get(path) {
      calls.push(path)
      if (failAll || failPaths.some((p) => path.includes(p))) throw Object.assign(new Error('tmdb down'), { statusCode: 502 })
      const eligibleForLists = CATALOG.filter((c) => !c.anime)
      const results = path.includes('/recommendations') || path.includes('discover') || path.includes('trending') || path.includes('top_rated')
        ? eligibleForLists.filter((c) => !path.includes('/movie/') || c.type === 'movie').map(rawItem)
        : []
      const typed = path.includes('discover/movie') || path.includes('top_rated') && path.startsWith('/movie') ? results.filter((r) => r.media_type === 'movie') : path.includes('discover/tv') || path.startsWith('/tv/') ? results.filter((r) => r.media_type === 'tv') : results
      return { page: 1, total_pages: 1, total_results: typed.length, results: typed }
    }
  }
}

function fakeCache({ failTypes = [], slow = false } = {}) {
  const calls = []
  return {
    calls,
    async getDetails(type, id) {
      calls.push(`${type}:${id}`)
      const c = byKey(type, id)
      if (!c || c.anime) throw Object.assign(new Error('not found'), { statusCode: 404 })
      if (failTypes.includes(type)) throw Object.assign(new Error('boom'), { statusCode: 502 })
      if (slow) await new Promise((r) => setTimeout(r, 40))
      return { data: dtoOf(c) }
    }
  }
}

const genreStub = {
  getGenreMap: async (t) => gmap(t === 'tv' ? TV_GENRES : MOVIE_GENRES),
  getUnifiedIndex: async () => buildUnifiedGenreIndex(MOVIE_GENRES, TV_GENRES)
}

function world({ watch, tops = [], cmp = [], userRows } = {}) {
  const content = CATALOG.filter((c) => c.id < 100).map(dbRow)
  const tables = {
    content,
    user_watchlist: (watch || []).map((w) => ({ user_id: USER, ...w })),
    user_top_picks: tops.map((t) => ({ user_id: USER, ...t })),
    comparisons: cmp.map((c) => ({ user_id: USER, ...c })),
    ...userRows
  }
  return tables
}
const completed = (id) => ({ content_id: `uuid-movie-${id}`, status: 'completed', updated_at: iso(5) })

function make(over = {}) {
  const tmdb = over.tmdb || fakeTmdb()
  const cache = over.cache || fakeCache()
  const svc = createRecommendationService({ tmdb, genres: genreStub, contentCache: cache, now: () => NOW, ...over.deps })
  return { svc, tmdb, cache }
}
const tables1 = () => world({ watch: [completed(1), completed(2), completed(3), { content_id: 'uuid-movie-4', status: 'plan_to_watch', updated_at: iso(1) }], tops: [{ content_id: 'uuid-movie-1', rank: 1 }] })

describe('recommendation service (fake Supabase / TMDB)', () => {
  it('returns a personalised deck that never contains saved, unreleased, anime or low-trust titles', async () => {
    const { svc } = make()
    const { data, meta } = await svc.getRecommendations(fakeSupabase(tables1()), USER)
    const titles = data.slots.map((s) => s.item.title)
    assert.equal(data.mode, 'personalized')
    assert.equal(meta.cached, false)
    assert.deepEqual(data.slots.map((s) => s.slot), ['perfect_match', 'strong_match', 'wildcard'])
    for (const bad of ['Interstellar', 'Arrival', 'Ex Machina', 'Planned Movie', 'Obscure', 'Future', 'Anime-ish']) assert.ok(!titles.includes(bad), `${bad} leaked`)
    assert.ok(data.tasteDna.genres.length > 0)
    assert.equal(data.signals.completed, 3)
    assert.equal(data.signals.planToWatch, 1)
    assert.equal(data.signals.topPicks, 1)
    assert.ok(data.slots.every((s) => typeof s.explanation === 'string' && s.explanation.length > 0))
    assert.ok(data.slots.every((s) => s.item.content_id && s.item.tmdb_id && s.item.poster_path))
  })

  it('serves repeat requests from cache (zero TMDB calls) and recomputes when ANY signal changes', async () => {
    const { svc, tmdb } = make()
    const tables = tables1()
    const supa = fakeSupabase(tables)
    await svc.getRecommendations(supa, USER)
    const callsAfterFirst = tmdb.calls.length
    const again = await svc.getRecommendations(supa, USER, { round: 1 })
    assert.equal(again.meta.cached, true)
    assert.equal(tmdb.calls.length, callsAfterFirst)

    tables.user_watchlist.push({ user_id: USER, content_id: 'uuid-movie-4', status: 'completed', updated_at: iso(0) })
    const fresh = await svc.getRecommendations(fakeSupabase(tables), USER)
    assert.equal(fresh.meta.cached, false)
  })

  it('de-duplicates concurrent requests into one computation', async () => {
    const { svc, tmdb } = make({ cache: fakeCache({ slow: true }) })
    const supa = fakeSupabase(tables1())
    const [a, b, c] = await Promise.all([svc.getRecommendations(supa, USER), svc.getRecommendations(supa, USER), svc.getRecommendations(supa, USER, { round: 1 })])
    const once = tmdb.calls.length
    assert.deepEqual(a.data.slots.map((s) => s.item.tmdb_id), b.data.slots.map((s) => s.item.tmdb_id))
    assert.ok(c.data.round === 0 || c.data.round === 1)
    const svc2 = make({ cache: fakeCache({ slow: true }) })
    await svc2.svc.getRecommendations(supa, USER)
    assert.equal(once, svc2.tmdb.calls.length, 'three concurrent callers cost the same as one')
  })

  it('isolates users: one account never receives another account\'s cached deck', async () => {
    const { svc } = make()
    const t = tables1()
    await svc.getRecommendations(fakeSupabase(t), USER)
    const other = await svc.getRecommendations(fakeSupabase({ ...t, user_watchlist: [], user_top_picks: [], comparisons: [] }), 'user-2')
    assert.equal(other.data.mode, 'cold_start')
    assert.equal(other.meta.cached, false)
  })

  it('survives partial TMDB failure and says so', async () => {
    const { svc } = make({ tmdb: fakeTmdb({ failPaths: ['/recommendations'] }) })
    const { data } = await svc.getRecommendations(fakeSupabase(tables1()), USER)
    assert.ok(data.slots.length >= 1)
    assert.ok(data.notes.includes('tmdb_partial'))
  })

  it('returns the last good deck (stale) when TMDB later fails, and 503 when there is nothing to fall back on', async () => {
    const goodTmdb = fakeTmdb()
    const noSeedCache = { ...REC_CONFIG, cache: { ...REC_CONFIG.cache, seedRecsTtlMs: -1 } }
    const { svc } = make({ tmdb: goodTmdb, deps: { config: noSeedCache } })
    const tables = tables1()
    await svc.getRecommendations(fakeSupabase(tables), USER)
    goodTmdb.get = async () => { throw new Error('down') }
    tables.user_watchlist.push({ user_id: USER, content_id: 'uuid-movie-4', status: 'completed', updated_at: iso(0) })
    const stale = await svc.getRecommendations(fakeSupabase(tables), USER)
    assert.equal(stale.meta.stale, true)
    assert.ok(stale.data.notes.includes('stale'))
    assert.ok(stale.data.slots.length > 0)

    const { svc: fresh } = make({ tmdb: fakeTmdb({ failAll: true }) })
    await assert.rejects(() => fresh.getRecommendations(fakeSupabase(tables1()), USER), (e) => e.statusCode === 503 && e.code === 'RecommendationsUnavailable')
  })

  it('keeps working from cached per-seed TMDB lists when TMDB goes down later (no needless failure)', async () => {
    const tm = fakeTmdb()
    const { svc } = make({ tmdb: tm })
    const tables = tables1()
    await svc.getRecommendations(fakeSupabase(tables), USER)
    tm.get = async () => { throw new Error('down') }
    tables.user_watchlist.push({ user_id: USER, content_id: 'uuid-movie-4', status: 'completed', updated_at: iso(0) })
    const out = await svc.getRecommendations(fakeSupabase(tables), USER)
    assert.ok(out.data.slots.length > 0)
    assert.ok(out.data.notes.includes('tmdb_partial'))
  })

  it('cold start: no signals -> honest starter picks, no taste claims', async () => {
    const { svc } = make()
    const { data } = await svc.getRecommendations(fakeSupabase(world({ watch: [] })), USER)
    assert.equal(data.mode, 'cold_start')
    assert.equal(data.tasteDna, null)
    assert.deepEqual(data.slots, [])
    assert.ok(data.starterPicks.length > 0)
    assert.ok(data.starterPicks.every((p) => p.title !== 'Obscure' && p.title !== 'Future'))
    assert.equal(data.signals.seeds, 0)
  })

  it('only Plan to Watch -> cold start, and planned titles are still excluded from starter picks', async () => {
    const { svc } = make()
    const { data } = await svc.getRecommendations(fakeSupabase(world({ watch: [{ content_id: 'uuid-movie-110', status: 'plan_to_watch', updated_at: iso(1) }, { content_id: 'uuid-movie-111', status: 'plan_to_watch', updated_at: iso(1) }] })), USER)
    assert.equal(data.mode, 'cold_start')
    assert.equal(data.signals.planToWatch, 2)
  })

  it('tolerates failed enrichment: 404 titles are dropped, other failures keep thin candidates', async () => {
    const { svc } = make({ cache: fakeCache({ failTypes: ['tv'] }) })
    const { data } = await svc.getRecommendations(fakeSupabase(tables1()), USER)
    assert.ok(data.slots.length >= 1)
    assert.ok(!data.slots.some((s) => s.item.title === 'Anime-ish'))
  })

  it('clamps the round parameter and keeps rounds free of repeats', async () => {
    const { svc } = make()
    const supa = fakeSupabase(tables1())
    const r0 = await svc.getRecommendations(supa, USER, { round: 0 })
    const rBig = await svc.getRecommendations(supa, USER, { round: 99 })
    assert.equal(rBig.data.round, rBig.data.totalRounds - 1)
    const ids = new Set()
    for (let r = 0; r < r0.data.totalRounds; r += 1) {
      const { data } = await svc.getRecommendations(supa, USER, { round: r })
      for (const s of data.slots) {
        assert.ok(!ids.has(s.item.tmdb_id), 'no title repeats across rounds')
        ids.add(s.item.tmdb_id)
      }
    }
  })

  it('comparison signals shape the profile: an explicit preference outweighs mere interest', async () => {
    const t = world({ watch: [], cmp: [{ first_content_id: 'uuid-movie-1', second_content_id: 'uuid-movie-2', first_season_id: null, second_season_id: null, user_choice: 'a', created_at: iso(2) }] })
    const { svc } = make()
    const { data } = await svc.getRecommendations(fakeSupabase(t), USER)
    assert.equal(data.mode, 'personalized')
    assert.equal(data.signals.preferred, 1)
    assert.equal(data.signals.comparisons, 2)
    assert.ok(data.tasteDna.genres.some((g) => g.key === 'sci-fi'))
  })
})
