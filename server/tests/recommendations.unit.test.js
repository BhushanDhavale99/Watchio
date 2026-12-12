import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { REC_CONFIG } from '../services/recommendations/config.js'
import { buildVector, normalizeContent } from '../services/recommendations/features.js'
import { buildSeedSet, recencyFactor } from '../services/recommendations/seeds.js'
import { adjustedRating, cosine, describeReasons, rankStarterPicks } from '../services/recommendations/engine.js'
import { eligiblePool, prefilter, prepareSeeds, rankAndSelect } from '../services/recommendations/recommend.js'
import { buildRecommendationSignals } from '../services/watchlist.service.js'
import { buildTopPickSignals } from '../services/topPicks.service.js'
import { buildComparisonSignals } from '../services/comparison/signals.js'

const NOW = Date.parse('2026-12-08T00:00:00Z')
const TODAY = '2026-12-08'
const iso = (daysAgo) => new Date(NOW - daysAgo * 86400000).toISOString()

let nextId = 1000
function row({ type = 'movie', title, genres = [], keywords = [], people = [], lang = 'en', date = '2015-06-01', rating = 8, votes = 5000, pop = 50, poster = '/p.jpg', id, cast = [] }) {
  const tmdb = id ?? nextId++
  return {
    id: `c-${type}-${tmdb}`,
    tmdb_id: tmdb,
    content_type: type,
    title: title ?? `T${tmdb}`,
    release_date: date,
    poster_path: poster,
    tmdb_rating: rating,
    vote_count: votes,
    popularity: pop,
    original_language: lang,
    metadata: { directors: type === 'movie' ? people.map(([i, n]) => ({ id: i, name: n })) : [], creators: type === 'tv' ? people.map(([i, n]) => ({ id: i, name: n })) : [], cast: cast.map(([i, n]) => ({ id: i, name: n })) },
    content_genres: genres.map((name) => ({ genre: { name, tmdb_genre_id: 1 } })),
    content_keywords: keywords.map(([i, name]) => ({ keyword: { tmdb_keyword_id: i, name } }))
  }
}
const SCIFI = ['Science Fiction', 'Adventure']
const KW_SCIFI = [[1, 'space'], [2, 'time travel'], [3, 'artificial intelligence']]
const KW_ROM = [[10, 'wedding'], [11, 'love triangle']]
const KW_CRIME = [[20, 'heist'], [21, 'detective']]
const NOLAN = [900, 'Christopher Nolan']

const norm = (r) => normalizeContent(r)
const cand = (r, graph = 0, graphEvidence = []) => ({ norm: norm(r), graph, graphEvidence })

function setup({ seedRows, cands, watch = [], tops = [], cmp = [], excluded = [] }) {
  const seedSet = buildSeedSet({ watchlistRows: watch, topPickRows: tops, comparisonRows: cmp }, NOW)
  const contentById = new Map(seedRows.map((r) => [r.id, norm(r)]))
  const prep = prepareSeeds(seedSet, contentById)
  const excludedKeys = new Set([...excluded, ...seedRows.filter((r) => seedSet.excludedIds.has(r.id)).map((r) => `${r.content_type}:${r.tmdb_id}`)])
  const comparedKeys = new Set(seedRows.filter((r) => seedSet.seeds.get(r.id)?.comparedOnly).map((r) => `${r.content_type}:${r.tmdb_id}`))
  return { seedSet, prep, ctx: { excludedKeys, todayIso: TODAY }, comparedKeys, cands }
}

describe('seed signals (Phase 9 contract)', () => {
  it('weights follow the product rules and Plan to Watch is excluded without being a signal', () => {
    const { seeds, excludedIds, stats } = buildSeedSet(
      {
        watchlistRows: [
          { content_id: 'a', status: 'completed', updated_at: iso(0) },
          { content_id: 'b', status: 'plan_to_watch', updated_at: iso(0) },
          { content_id: 'x', status: 'dropped', updated_at: iso(0) }
        ],
        topPickRows: [{ content_id: 'c', rank: 1 }],
        comparisonRows: [{ first_content_id: 'd', second_content_id: 'e', user_choice: 'a', created_at: iso(0) }]
      },
      NOW
    )
    assert.equal(seeds.get('a').weight, 1)
    assert.equal(seeds.has('b'), false)
    assert.equal(seeds.has('x'), false)
    assert.equal(seeds.get('c').weight, 5)
    assert.equal(seeds.get('d').weight, 3.5) // interest 0.5 + explicit choice 3
    assert.equal(seeds.get('e').weight, 0.5) // interest only
    assert.deepEqual([...excludedIds].sort(), ['a', 'b', 'c'])
    assert.equal(seeds.get('d').comparedOnly, true)
    assert.deepEqual(stats, { completed: 1, planToWatch: 1, topPicks: 1, comparisons: 2, preferred: 1 })
  })

  it('stays consistent with the existing Watchlist / Top 3 / Comparison signal helpers', () => {
    const watchlistRows = [
      { content_id: 'a', status: 'completed', updated_at: iso(1) },
      { content_id: 'b', status: 'plan_to_watch', updated_at: iso(1) },
      { content_id: 'c', status: 'completed', updated_at: iso(1) }
    ]
    const topPickRows = [{ content_id: 'c', rank: 1 }, { content_id: 'z', rank: 2 }]
    const comparisonRows = [
      { first_content_id: 'a', second_content_id: 'q', user_choice: 'b', created_at: iso(3) },
      { first_content_id: 'q', second_content_id: 'r', user_choice: 'tie', created_at: iso(2) },
      { first_content_id: 'r', second_content_id: 's', user_choice: null, created_at: iso(1) }
    ]
    const { seeds, excludedIds } = buildSeedSet({ watchlistRows, topPickRows, comparisonRows }, NOW)
    const w = buildRecommendationSignals(watchlistRows)
    const t = buildTopPickSignals(topPickRows)
    const c = buildComparisonSignals(comparisonRows)
    assert.deepEqual([...excludedIds].sort(), [...new Set([...w.excludedContentIds, ...t.excludedContentIds])].sort())
    for (const id of [...w.positiveContentIds, ...t.positiveContentIds, ...c.interestContentIds]) assert.ok(seeds.has(id), `${id} must be a seed`)
    for (const id of c.preferredContentIds) assert.ok(seeds.get(id).parts.preferred > 0)
    assert.equal(seeds.get('b'), undefined)
  })

  it('never uses the calculated winner, ties, or repeated comparisons to inflate a signal; season comparisons give interest only', () => {
    const rows = Array.from({ length: 5 }, (_, i) => ({ first_content_id: 'a', second_content_id: 'b', user_choice: 'a', calculated_result: 'b_wins', created_at: iso(i) }))
    const { seeds } = buildSeedSet({ comparisonRows: [...rows, { first_content_id: 's', second_content_id: 's', first_season_id: 'x', second_season_id: 'y', user_choice: 'a', created_at: iso(0) }] }, NOW)
    assert.ok(Math.abs(seeds.get('a').weight - 3.5) < 1e-9, 'preferred counted once however often it was compared')
    assert.ok(Math.abs(seeds.get('b').weight - 0.5) < 1e-9, 'calculated winner b gets no preference')
    assert.ok(Math.abs(seeds.get('s').weight - 0.5) < 1e-9)
  })

  it('caps a single title at the seed cap and fades old activity toward the floor, never below', () => {
    const { seeds } = buildSeedSet({
      watchlistRows: [{ content_id: 'a', status: 'completed', updated_at: iso(0) }],
      topPickRows: [{ content_id: 'a', rank: 1 }],
      comparisonRows: [{ first_content_id: 'a', second_content_id: 'b', user_choice: 'a', created_at: iso(0) }]
    }, NOW)
    assert.equal(seeds.get('a').weight, REC_CONFIG.seedCap)
    assert.ok(recencyFactor(iso(0), NOW) > 0.999)
    assert.ok(recencyFactor(iso(365), NOW) < recencyFactor(iso(30), NOW))
    assert.ok(recencyFactor(iso(20000), NOW) >= REC_CONFIG.recencyFloor)
    assert.equal(recencyFactor(null, NOW), 1)
  })
})

describe('feature extraction', () => {
  it('normalises DB rows and unifies genres ("Sci-Fi & Fantasy" feeds both), skipping junk', () => {
    const n = normalizeContent({ ...row({ type: 'tv', title: 'X', genres: ['Sci-Fi & Fantasy', 'Drama'], id: 5 }), content_genres: [{ genre: { name: 'Sci-Fi & Fantasy' } }, { genre: { name: null } }, { genre: null }] })
    assert.deepEqual([...n.genres.keys()], ['sci-fi', 'fantasy'])
    assert.equal(normalizeContent({ content_type: 'anime', tmdb_id: 1, title: 'x' }), null)
    assert.equal(normalizeContent({ content_type: 'movie', tmdb_id: 0, title: 'x' }), null)
    assert.equal(normalizeContent(null), null)
  })

  it('builds block-normalised vectors: a title with many keywords cannot out-shout one with few', () => {
    const few = buildVector(norm(row({ genres: ['Drama'], keywords: [[1, 'a']] }))).vec
    const many = buildVector(norm(row({ genres: ['Drama'], keywords: Array.from({ length: 30 }, (_, i) => [100 + i, `k${i}`]) }))).vec
    const kw = (v) => Math.sqrt([...v].filter(([k]) => k[0] === 'k').reduce((a, [, x]) => a + x * x, 0))
    assert.ok(Math.abs(kw(few) - kw(many)) < 1e-9)
  })

  it('adjusts ratings by vote confidence', () => {
    assert.ok(adjustedRating(9, 2) < 6.7)
    assert.ok(adjustedRating(9, 50000) > 8.9)
    assert.equal(adjustedRating(null, 100), null)
  })
})

describe('recommendation ranking', () => {
  const seedRows = [
    row({ id: 1, title: 'Interstellar', genres: SCIFI, keywords: KW_SCIFI, people: [NOLAN] }),
    row({ id: 2, title: 'Arrival', genres: SCIFI, keywords: [KW_SCIFI[0], KW_SCIFI[2]], people: [[901, 'Denis Villeneuve']] }),
    row({ id: 3, title: 'Ex Machina', genres: ['Science Fiction', 'Drama'], keywords: [KW_SCIFI[2]], people: [[902, 'Alex Garland']] }),
    row({ id: 4, title: 'Moon', genres: ['Science Fiction', 'Drama'], keywords: [KW_SCIFI[0]], people: [[903, 'Duncan Jones']] })
  ]
  const watch = seedRows.slice(0, 3).map((r) => ({ content_id: r.id, status: 'completed', updated_at: iso(10) }))
  const tops = [{ content_id: seedRows[0].id, rank: 1 }]

  const sciFiA = row({ id: 101, title: 'Sci-Fi A', genres: SCIFI, keywords: [KW_SCIFI[0], KW_SCIFI[1]], people: [NOLAN], rating: 8.3, votes: 20000 })
  const sciFiB = row({ id: 102, title: 'Sci-Fi B', genres: SCIFI, keywords: [KW_SCIFI[0], KW_SCIFI[1]], rating: 8.1, votes: 15000 })
  const sciFiTv = row({ id: 103, type: 'tv', title: 'Sci-Fi TV', genres: ['Sci-Fi & Fantasy', 'Drama'], keywords: [KW_SCIFI[2]], rating: 8.4, votes: 9000 })
  const romance = row({ id: 110, title: 'Romance', genres: ['Romance', 'Drama'], keywords: KW_ROM, rating: 8.6, votes: 30000 })
  const crime = row({ id: 111, title: 'Crime', genres: ['Crime', 'Thriller'], keywords: KW_CRIME, rating: 8.7, votes: 30000 })
  const bridge = row({ id: 112, title: 'Heist AI', genres: ['Crime', 'Thriller'], keywords: [KW_SCIFI[2], ...KW_CRIME], people: [NOLAN], rating: 8.2, votes: 12000 })
  const obscure = row({ id: 120, title: 'Obscure SciFi', genres: SCIFI, keywords: KW_SCIFI, rating: 9.9, votes: 3 })
  const future = row({ id: 121, title: 'Future SciFi', genres: SCIFI, keywords: KW_SCIFI, date: '2027-05-01' })
  const noPoster = row({ id: 122, title: 'No Poster', genres: SCIFI, keywords: KW_SCIFI, poster: null })
  const planned = row({ id: 123, title: 'Planned SciFi', genres: SCIFI, keywords: KW_SCIFI })
  const all = [sciFiA, sciFiB, sciFiTv, romance, crime, bridge, obscure, future, noPoster, planned]

  const run = (extra = {}) => {
    const s = setup({
      seedRows: [...seedRows, planned],
      cands: all,
      watch: [...watch, { content_id: planned.id, status: 'plan_to_watch', updated_at: iso(1) }],
      tops,
      ...extra
    })
    const { pool } = eligiblePool(all.map((r) => cand(r)), s.ctx, 3)
    return { s, pool, ...rankAndSelect(s.prep, pool, s.comparedKeys, 3) }
  }

  it('picks on-taste titles, drops ineligible ones, and fills three distinct slots', () => {
    const { deck, pool, s } = run()
    const titles = deck.flat().map((d) => d.item.title)
    assert.equal(s.prep.mode, 'personalized')
    assert.ok(['Sci-Fi A', 'Sci-Fi B', 'Sci-Fi TV'].includes(deck[0][0].item.title), `perfect match was ${deck[0][0].item.title}`)
    for (const bad of ['Obscure SciFi', 'Future SciFi', 'No Poster', 'Planned SciFi', 'Interstellar']) {
      assert.ok(!titles.includes(bad), `${bad} must never be recommended`)
      assert.ok(!pool.some((c) => c.norm.title === bad))
    }
    assert.deepEqual(deck[0].map((d) => d.slot), ['perfect_match', 'strong_match', 'wildcard'])
    assert.equal(new Set(titles).size, titles.length, 'no title repeats across rounds')
  })

  it('ranks the best taste match first and the wildcard is a themed bridge outside core genres', () => {
    const { deck } = run()
    assert.equal(deck[0][2].item.title, 'Heist AI') // shares AI theme + Nolan, but a Crime/Thriller title
    assert.equal(deck[0][2].selection, 'bridge')
    assert.equal(deck[0][2].confidence, 'exploratory')
  })

  it('explains every pick with the seed titles and shared features', () => {
    const { deck } = run()
    const perfect = deck[0][0]
    assert.ok(perfect.reasons.some((r) => r.type === 'seed'))
    assert.ok(perfect.reasons.some((r) => r.type === 'shared'))
    assert.match(perfect.explanation, /^Because you /)
    const wild = deck[0][2]
    assert.match(wild.explanation, /^A stretch pick/)
    assert.ok(wild.reasons.some((r) => r.type === 'shared' && r.kind === 'person' && r.labels.includes('Christopher Nolan')))
    assert.ok(perfect.analysed.rank >= 1 && perfect.analysed.of >= 3)
  })

  it('is fully deterministic regardless of candidate order', () => {
    const a = run()
    const shuffled = [...all].reverse()
    const s = setup({ seedRows: [...seedRows, planned], cands: shuffled, watch: [...watch, { content_id: planned.id, status: 'plan_to_watch', updated_at: iso(1) }], tops })
    const { pool } = eligiblePool(shuffled.map((r) => cand(r)), s.ctx, 3)
    const b = rankAndSelect(s.prep, pool, s.comparedKeys, 3)
    assert.deepEqual(b.deck.flat().map((d) => d.item.tmdb_id), a.deck.flat().map((d) => d.item.tmdb_id))
  })

  it('a title that TMDB viewers of a seed also watched is lifted by the co-watch graph', () => {
    const watchAll = [...watch, { content_id: planned.id, status: 'plan_to_watch', updated_at: iso(1) }]
    const s = setup({ seedRows: [...seedRows, planned], cands: all, watch: watchAll, tops })
    const rankOf = (graphBoost) => {
      const pool = eligiblePool(
        all.map((r) => (r.title === 'Sci-Fi TV' && graphBoost ? cand(r, 3, [{ seedTitle: 'Interstellar', seedContentId: seedRows[0].id, rank: 0, weight: 3 }]) : cand(r))),
        s.ctx,
        3
      ).pool
      const out = rankAndSelect(s.prep, pool, s.comparedKeys, 3)
      return out.deck.flat().find((d) => d.item.title === 'Sci-Fi TV')
    }
    const before = rankOf(false)
    const after = rankOf(true)
    assert.ok(after.analysed.rank < before.analysed.rank, `rank ${before.analysed.rank} -> ${after.analysed.rank}`)
    assert.ok(after.reasons.some((r) => r.type === 'viewers_also_liked'))
    assert.ok(!before.reasons.some((r) => r.type === 'viewers_also_liked'))
  })

  it('never fills Strong / later-round slots with weak matches, and never cites unrelated seeds', () => {
    const { deck } = run()
    for (const round of deck) {
      for (const d of round.filter((x) => x.slot === 'strong_match')) assert.ok(d.tasteOverlap >= REC_CONFIG.minSlotOverlap * 100)
    }
    for (const d of deck.slice(1).flat().filter((x) => x.slot === 'perfect_match')) assert.ok(d.tasteOverlap >= 12)
    const weakWild = deck.flat().find((d) => d.item.title === 'Romance' || d.item.title === 'Crime')
    if (weakWild && weakWild.tasteOverlap < 15) assert.ok(!weakWild.reasons.some((r) => r.type === 'seed'), 'no seed reason for an unrelated title')
    if (weakWild) assert.ok(weakWild.reasons.some((r) => r.type === 'acclaimed') || weakWild.reasons.length > 0)
  })

  it('relaxes quality gates only when the pool is too small, and never invents candidates', () => {
    const weak = [row({ id: 201, genres: SCIFI, keywords: KW_SCIFI, votes: 60, rating: 7.5 }), row({ id: 202, genres: SCIFI, keywords: KW_SCIFI, votes: 60, rating: 7.4 }), row({ id: 203, genres: SCIFI, keywords: KW_SCIFI, votes: 60, rating: 7.3 })]
    const s = setup({ seedRows, cands: weak, watch })
    const strict = eligiblePool(weak.map((r) => cand(r)), s.ctx, 3)
    assert.equal(strict.level, 1)
    assert.equal(strict.pool.length, 3)
    assert.equal(eligiblePool([], s.ctx, 3).pool.length, 0)
    assert.deepEqual(rankAndSelect(s.prep, [], s.comparedKeys, 3).deck, [])
  })

  it('degrades gracefully with tiny pools (fewer than three slots) and thin metadata', () => {
    const s = setup({ seedRows, cands: [], watch })
    const two = [cand(sciFiA), cand(sciFiB)]
    const out = rankAndSelect(s.prep, two, s.comparedKeys, 3)
    assert.equal(out.deck.length, 1)
    assert.deepEqual(out.deck[0].map((d) => d.slot), ['perfect_match', 'strong_match'])
    const thin = cand({ ...sciFiA, id: 'thin', tmdb_id: 7777, content_genres: [{ genre: { name: 'Science Fiction' } }], content_keywords: [], metadata: {} })
    const out2 = rankAndSelect(s.prep, [thin, cand(sciFiB)], s.comparedKeys, 1)
    assert.equal(out2.deck[0][0].item.title, 'Sci-Fi B', 'fully analysed titles outrank thin metadata')
  })

  it('light and cold-start modes are detected honestly', () => {
    const lightSetup = setup({ seedRows, cands: [], watch: [{ content_id: seedRows[0].id, status: 'completed', updated_at: iso(0) }] })
    assert.equal(lightSetup.prep.mode, 'light')
    const cold = setup({ seedRows, cands: [], watch: [{ content_id: 'unknown-id', status: 'completed', updated_at: iso(0) }] })
    assert.equal(cold.prep.mode, 'cold_start')
    const onlyPlan = setup({ seedRows, cands: [], watch: [{ content_id: seedRows[0].id, status: 'plan_to_watch', updated_at: iso(0) }] })
    assert.equal(onlyPlan.prep.mode, 'cold_start')
    const featureless = setup({ seedRows: [{ ...seedRows[0], content_genres: [], content_keywords: [], metadata: {} }], cands: [], watch: [{ content_id: seedRows[0].id, status: 'completed', updated_at: iso(0) }] })
    assert.equal(featureless.prep.mode, 'cold_start')
  })

  it('demotes (but does not hide) titles the user only compared', () => {
    const compared = row({ id: 130, title: 'Compared Only', genres: SCIFI, keywords: KW_SCIFI, people: [NOLAN], rating: 8.3, votes: 20000 })
    const s = setup({ seedRows: [...seedRows, compared], cands: [], watch, tops, cmp: [{ first_content_id: compared.id, second_content_id: seedRows[3].id, user_choice: null, created_at: iso(1) }] })
    assert.ok(s.comparedKeys.has('movie:130'))
    const pool = eligiblePool([cand(compared), cand(sciFiA)], { excludedKeys: new Set(), todayIso: TODAY }, 2).pool
    const out = rankAndSelect(s.prep, pool, s.comparedKeys, 1)
    assert.equal(out.deck[0].length, 2)
  })

  it('prefilter keeps both formats and respects the size limit', () => {
    const many = Array.from({ length: 60 }, (_, i) => cand(row({ id: 300 + i, type: i % 6 === 0 ? 'tv' : 'movie', genres: SCIFI, keywords: [], rating: 8, votes: 5000 })))
    const s = setup({ seedRows, cands: many, watch })
    const kept = prefilter(s.prep, many, s.comparedKeys, 12)
    assert.equal(kept.length, 12)
    assert.ok(kept.filter((c) => c.norm.contentType === 'tv').length >= 4)
  })

  it('stays fast with large histories (300 seeds, 36 candidates)', () => {
    const big = Array.from({ length: 300 }, (_, i) => row({ id: 5000 + i, genres: i % 2 ? SCIFI : ['Drama', 'Romance'], keywords: [[1 + (i % 7), 'k'], [50 + (i % 40), 'k2']], people: [[700 + (i % 60), `P${i}`]] }))
    const watchBig = big.map((r) => ({ content_id: r.id, status: 'completed', updated_at: iso(5) }))
    const cands36 = Array.from({ length: 36 }, (_, i) => cand(row({ id: 9000 + i, genres: SCIFI, keywords: [[1 + (i % 7), 'k']], rating: 8, votes: 4000 })))
    const s = setup({ seedRows: big, cands: cands36, watch: watchBig })
    const t = performance.now()
    const out = rankAndSelect(s.prep, cands36, s.comparedKeys, 5)
    assert.ok(performance.now() - t < 1500)
    assert.equal(out.deck.length, 5)
  })
})

describe('deterministic ties (a movie and a TV series can share a TMDB id)', () => {
  it('cold-start picks are stable when movie:700 and tv:700 are otherwise identical, whatever order they arrive in', () => {
    const pool = [norm(row({ type: 'movie', id: 700, rating: 8, votes: 4000, pop: 20 })), norm(row({ type: 'tv', id: 700, rating: 8, votes: 4000, pop: 20 }))]
    const ctx = { excludedKeys: new Set(), todayIso: TODAY }
    assert.deepEqual(rankStarterPicks(pool, ctx).map((p) => p.key), rankStarterPicks([...pool].reverse(), ctx).map((p) => p.key))
  })
})

describe('cold-start starter picks', () => {
  it('returns quality, released, diverse, non-excluded picks and makes no personalisation claim', () => {
    const pool = [
      ...Array.from({ length: 8 }, (_, i) => norm(row({ id: 400 + i, genres: i % 2 ? ['Action'] : ['Comedy'], rating: 7.5 + i / 20, votes: 4000, pop: 10 + i }))),
      norm(row({ id: 450, rating: 9.5, votes: 2 })),
      norm(row({ id: 451, date: '2030-01-01' }))
    ]
    const picks = rankStarterPicks(pool, { excludedKeys: new Set(['movie:407']), todayIso: TODAY })
    assert.ok(picks.length > 0 && picks.length <= REC_CONFIG.limits.starterPicks)
    assert.ok(!picks.some((p) => [407, 450, 451].includes(p.tmdbId)))
    assert.equal(rankStarterPicks([], { excludedKeys: new Set(), todayIso: TODAY }).length, 0)
  })
})

describe('math sanity', () => {
  it('cosine handles empty vectors and identical vectors', () => {
    assert.equal(cosine(new Map(), new Map([['a', 1]])), 0)
    assert.ok(Math.abs(cosine(new Map([['a', 2]]), new Map([['a', 5]])) - 1) < 1e-12)
  })

  it('explanations group seeds by source instead of repeating the verb', () => {
    const reasons = [
      { type: 'seed', source: 'top_pick', title: 'Alpha' },
      { type: 'seed', source: 'top_pick', title: 'Beta' },
      { type: 'seed', source: 'completed', title: 'Gamma' }
    ]
    assert.equal(describeReasons('perfect_match', reasons), 'Because you put Alpha and Beta in your Top 3 and completed Gamma')
    assert.equal(describeReasons('strong_match', reasons.slice(0, 1)), 'Because you put Alpha in your Top 3')
  })

  it('only a bridge/explore wildcard is called a stretch pick; a fallback wildcard is not', () => {
    const reasons = [{ type: 'seed', source: 'completed', title: 'Gamma' }]
    assert.match(describeReasons('wildcard', reasons, 'bridge'), /^A stretch pick — /)
    assert.match(describeReasons('wildcard', reasons, 'explore'), /^A stretch pick — /)
    assert.doesNotMatch(describeReasons('wildcard', reasons, 'fallback'), /stretch/i)
  })
})
