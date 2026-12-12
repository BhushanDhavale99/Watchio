import { createHash } from 'node:crypto'
import { TMDB_DEFAULT_LANGUAGE } from '../config/tmdb.js'
import { HttpError } from '../utils/httpError.js'
import { ANIME_KEYWORD_IDS } from './tmdb/animeFilter.js'
import { tmdbClient } from './tmdb/apiClient.js'
import { contentCacheService } from './tmdb/contentCache.service.js'
import { genreService } from './tmdb/genreService.js'
import { resolveGenreIds } from './tmdb/genreUnify.js'
import { normalizePagedListResponse } from './tmdb/metadataNormalizer.js'
import { REC_CONFIG, REC_MODEL_VERSION } from './recommendations/config.js'
import { normalizeContent } from './recommendations/features.js'
import { buildSeedSet } from './recommendations/seeds.js'
import { byKey, rankStarterPicks } from './recommendations/engine.js'
import { eligiblePool, prefilter, prepareSeeds, rankAndSelect, tasteDnaOf, toPublicItem } from './recommendations/recommend.js'

const HEAVY_SELECT =
  'id, tmdb_id, content_type, title, release_date, poster_path, tmdb_rating, vote_count, popularity, original_language, metadata, content_genres ( genre:genres ( name ) ), content_keywords ( keyword:keywords ( tmdb_keyword_id, name ) )'
const LIGHT_SELECT = 'id, tmdb_id, content_type'
const PAGE = 500
const CHUNK = 100

const todayOf = (ms) => new Date(ms).toISOString().slice(0, 10)

/** Small TTL + LRU map. */
function createTtlCache(max, ttlMs, now) {
  const map = new Map()
  return {
    get(key) {
      const hit = map.get(key)
      if (!hit) return null
      if (now() - hit.at > ttlMs) {
        map.delete(key)
        return null
      }
      map.delete(key)
      map.set(key, hit)
      return hit.value
    },
    peek: (key) => map.get(key)?.value ?? null, // ignores TTL: used for stale-on-error
    set(key, value) {
      if (map.size >= max && !map.has(key)) map.delete(map.keys().next().value)
      map.set(key, { value, at: now() })
    },
    clear: () => map.clear()
  }
}

export function createRecommendationService(deps = {}) {
  const cfg = deps.config || REC_CONFIG
  const tmdb = deps.tmdb || tmdbClient
  const genres = deps.genres || genreService
  const cache = deps.contentCache || contentCacheService
  const now = deps.now || (() => Date.now())

  const results = createTtlCache(cfg.cache.maxResults, cfg.cache.resultTtlMs, now)
  const seedRecs = createTtlCache(2000, cfg.cache.seedRecsTtlMs, now)
  const inflight = new Map()

  // ------------------------------------------------------------------ DB reads (user-scoped client => RLS stays active)
  async function pagedRows(build) {
    const rows = []
    for (let from = 0; from < cfg.limits.watchlistRows; from += PAGE) {
      const { data, error } = await build().range(from, from + PAGE - 1)
      if (error) throw error
      rows.push(...(data || []))
      if (!data || data.length < PAGE) break
    }
    return rows
  }

  async function loadSignals(supabase, userId) {
    const [watchlistRows, topRes, cmpRes] = await Promise.all([
      pagedRows(() =>
        supabase.from('user_watchlist').select('content_id, status, updated_at').eq('user_id', userId).order('updated_at', { ascending: false }).order('id', { ascending: false })
      ),
      supabase.from('user_top_picks').select('content_id, rank').eq('user_id', userId).order('rank', { ascending: true }),
      supabase
        .from('comparisons')
        .select('first_content_id, second_content_id, first_season_id, second_season_id, user_choice, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(cfg.limits.comparisonRows)
    ])
    if (topRes.error) throw topRes.error
    if (cmpRes.error) throw cmpRes.error
    return { watchlistRows, topPickRows: topRes.data || [], comparisonRows: cmpRes.data || [] }
  }

  async function loadContent(supabase, ids, select) {
    const out = []
    for (let i = 0; i < ids.length; i += CHUNK) {
      const { data, error } = await supabase.from('content').select(select).in('id', ids.slice(i, i + CHUNK))
      if (error) throw error
      out.push(...(data || []))
    }
    return out
  }

  // ------------------------------------------------------------------ TMDB candidate generation
  async function listItems(path, params, contentType) {
    const raw = await tmdb.get(path, { language: TMDB_DEFAULT_LANGUAGE, ...params })
    const maps =
      contentType === 'multi'
        ? { movie: await genres.getGenreMap('movie'), tv: await genres.getGenreMap('tv') }
        : { [contentType]: await genres.getGenreMap(contentType) }
    return normalizePagedListResponse(raw, contentType, maps).items.map((i) => normalizeContent(i, cfg)).filter(Boolean)
  }

  async function seedRecommendations(norm) {
    const key = norm.key
    const hit = seedRecs.get(key)
    if (hit) return hit
    const items = (await listItems(`/${norm.contentType}/${norm.tmdbId}/recommendations`, { page: 1 }, norm.contentType)).slice(0, cfg.limits.maxGraphRank)
    seedRecs.set(key, items)
    return items
  }

  async function discoverQueries(prep, tasteDna) {
    const queries = []
    const index = await genres.getUnifiedIndex()
    const topGenres = (tasteDna?.genres || []).slice(0, 2).map((g) => g.key)
    const topKeywords = [...prep.rawProfile].filter(([d]) => d[0] === 'k').sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3).map(([d]) => d.slice(2))
    for (const type of ['movie', 'tv']) {
      const common = { include_adult: false, without_keywords: ANIME_KEYWORD_IDS.join(','), page: 1 }
      const ids = topGenres.length ? resolveGenreIds(index, topGenres, type) : null
      if (ids && ids.length) {
        queries.push({ type, path: `/discover/${type}`, params: { ...common, with_genres: ids.join('|'), sort_by: 'vote_average.desc', 'vote_count.gte': type === 'movie' ? 1000 : 300 } })
      }
      if (topKeywords.length) {
        queries.push({ type, path: `/discover/${type}`, params: { ...common, with_keywords: topKeywords.join('|'), sort_by: 'popularity.desc', 'vote_count.gte': 200 } })
      }
    }
    return queries.slice(0, cfg.limits.discoverQueries)
  }

  async function gatherCandidates(prep, tasteDna) {
    const notes = new Set()
    const candidatesByKey = new Map()
    const addCandidate = (norm, graphWeight = 0, evidence = null) => {
      if (!norm) return
      const cur = candidatesByKey.get(norm.key) || { norm, graph: 0, graphEvidence: [] }
      cur.graph += graphWeight
      if (evidence) cur.graphEvidence.push(evidence)
      candidatesByKey.set(norm.key, cur)
    }

    const graphSeeds = [...prep.entries].sort((a, b) => b.seed.weight - a.seed.weight || byKey(a.norm, b.norm)).slice(0, cfg.limits.seedsForGraph)
    let queries = []
    try {
      queries = await discoverQueries(prep, tasteDna)
    } catch {
      notes.add('tmdb_partial')
    }
    const tasks = [
      ...graphSeeds.map((e) => ({ kind: 'graph', e, run: () => seedRecommendations(e.norm) })),
      ...queries.map((q) => ({ kind: 'discover', run: () => listItems(q.path, q.params, q.type) }))
    ]
    const settled = await Promise.allSettled(tasks.map((t) => t.run()))
    let succeeded = 0
    settled.forEach((res, i) => {
      if (res.status !== 'fulfilled') {
        notes.add('tmdb_partial')
        return
      }
      succeeded += 1
      const t = tasks[i]
      res.value.forEach((norm, rank) => {
        if (t.kind === 'graph') {
          const weight = t.e.seed.weight / (1 + cfg.graphRankDecay * rank)
          addCandidate(norm, weight, { seedTitle: t.e.norm.title, seedContentId: t.e.seed.contentId, rank, weight })
        } else {
          addCandidate(norm)
        }
      })
    })

    if (candidatesByKey.size < 15) {
      try {
        const trending = await listItems('/trending/all/week', { page: 1 }, 'multi')
        trending.forEach((n) => addCandidate(n))
        succeeded += 1
      } catch {
        notes.add('tmdb_partial')
      }
    }
    return { candidates: [...candidatesByKey.values()], notes, succeeded }
  }

  /** Cache-first details for the shortlisted candidates, bounded by concurrency and a wall-clock budget. */
  async function enrich(pool) {
    const out = new Map()
    let cursor = 0
    const deadline = now() + cfg.limits.enrichBudgetMs
    const worker = async () => {
      while (cursor < pool.length && now() < deadline) {
        const c = pool[cursor]
        cursor += 1
        try {
          const res = await cache.getDetails(c.norm.contentType, c.norm.tmdbId)
          const norm = normalizeContent(res?.data, cfg)
          if (norm) out.set(c.norm.key, { ...c, norm })
        } catch (err) {
          if (err?.statusCode === 404 || err?.status === 404) out.set(c.norm.key, null) // anime / removed: drop for good
        }
      }
    }
    let timer
    const budget = new Promise((resolve) => {
      timer = setTimeout(resolve, cfg.limits.enrichBudgetMs)
    })
    await Promise.race([Promise.all(Array.from({ length: cfg.limits.enrichConcurrency }, worker)), budget])
    clearTimeout(timer)
    return pool
      .map((c) => (out.has(c.norm.key) ? out.get(c.norm.key) : c)) // un-enriched candidates stay (thin metadata is penalised in scoring)
      .filter(Boolean)
  }

  // ------------------------------------------------------------------ pipeline
  async function compute(supabase, userId, signals, nowMs) {
    const seedSet = buildSeedSet(signals, nowMs, cfg)
    const ctxBase = { todayIso: todayOf(nowMs) }
    const strongest = [...seedSet.seeds.values()].sort((a, b) => b.weight - a.weight || String(a.contentId).localeCompare(String(b.contentId))).slice(0, cfg.limits.maxProfileSeeds)
    const heavyIds = strongest.map((s) => s.contentId)
    const heavySet = new Set(heavyIds)
    const lightIds = [...new Set([...seedSet.excludedIds, ...seedSet.seeds.keys()])].filter((id) => !heavySet.has(id))

    const [heavyRows, lightRows] = await Promise.all([loadContent(supabase, heavyIds, HEAVY_SELECT), loadContent(supabase, lightIds, LIGHT_SELECT)])
    const contentById = new Map()
    const keyById = new Map()
    for (const r of heavyRows) {
      const n = normalizeContent(r, cfg)
      if (n) {
        contentById.set(r.id, n)
        keyById.set(r.id, n.key)
      }
    }
    for (const r of lightRows) keyById.set(r.id, `${r.content_type}:${r.tmdb_id}`)

    const excludedKeys = new Set([...seedSet.excludedIds].map((id) => keyById.get(id)).filter(Boolean))
    const comparedKeys = new Set([...seedSet.seeds.values()].filter((s) => s.comparedOnly).map((s) => keyById.get(s.contentId)).filter(Boolean))
    const ctx = { ...ctxBase, excludedKeys }
    const prep = prepareSeeds(seedSet, contentById, cfg)
    const signalSummary = { ...seedSet.stats, seeds: prep.entries.length, seedWeight: Math.round(prep.totalWeight * 10) / 10 }
    const base = { modelVersion: REC_MODEL_VERSION, generatedAt: new Date(nowMs).toISOString(), signals: signalSummary }

    // ----- cold start: never pretend to personalise
    if (prep.mode === 'cold_start') {
      const notes = []
      const lists = await Promise.allSettled([
        listItems('/trending/all/week', { page: 1 }, 'multi'),
        listItems('/movie/top_rated', { page: 1 }, 'movie'),
        listItems('/tv/top_rated', { page: 1 }, 'tv')
      ])
      const pool = lists.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
      if (lists.some((r) => r.status === 'rejected')) notes.push('tmdb_partial')
      if (pool.length === 0 && lists.every((r) => r.status === 'rejected')) {
        throw new HttpError(503, 'Recommendations are temporarily unavailable. Please try again shortly.', 'RecommendationsUnavailable')
      }
      const picks = rankStarterPicks([...new Map(pool.map((n) => [n.key, n])).values()], ctx, cfg)
      return { ...base, mode: 'cold_start', tasteDna: null, poolSize: pool.length, totalRounds: 0, rounds: [], starterPicks: picks.map(toPublicItem), notes }
    }

    const gathered = await gatherCandidates(prep, tasteDnaOf(prep))
    if (gathered.succeeded === 0 && gathered.candidates.length === 0) {
      throw new HttpError(503, 'Recommendations are temporarily unavailable. Please try again shortly.', 'RecommendationsUnavailable')
    }
    const wanted = cfg.limits.maxRounds * 3
    const first = eligiblePool(gathered.candidates, ctx, Math.min(wanted, 12), cfg)
    const shortlist = prefilter(prep, first.pool, comparedKeys, cfg.limits.prefilter, cfg)
    const enriched = await enrich(shortlist)
    const second = eligiblePool(enriched, ctx, Math.min(wanted, 9), cfg)
    const level = Math.max(first.level, second.level)

    const ranked = rankAndSelect(prep, second.pool, comparedKeys, cfg.limits.maxRounds, cfg)
    const notes = [...gathered.notes]
    if (level > 0) notes.push('quality_relaxed')
    if (prep.mode === 'light') notes.push('light_signal')
    if (ranked.deck.length === 0) notes.push('no_candidates')
    else if (ranked.deck[0].length < 3) notes.push('small_pool')

    return { ...base, mode: prep.mode, tasteDna: ranked.tasteDna, poolSize: ranked.poolSize, totalRounds: ranked.deck.length, rounds: ranked.deck, starterPicks: [], notes }
  }

  function fingerprint(signals, nowMs) {
    const h = createHash('sha1')
    h.update(JSON.stringify([REC_MODEL_VERSION, todayOf(nowMs), signals.watchlistRows.map((r) => [r.content_id, r.status]).sort(), signals.topPickRows.map((r) => [r.content_id, r.rank]).sort(), signals.comparisonRows.map((r) => [r.first_content_id, r.second_content_id, r.first_season_id, r.second_season_id, r.user_choice]).sort()]))
    return h.digest('hex')
  }

  function present(deck, round, meta) {
    const total = deck.totalRounds
    const r = Math.max(0, Math.min(round, Math.max(0, total - 1)))
    const { rounds, ...rest } = deck
    return { data: { ...rest, round: r, slots: rounds[r] || [] }, meta }
  }

  return {
    async getRecommendations(supabase, userId, { round = 0 } = {}) {
      const nowMs = now()
      const signals = await loadSignals(supabase, userId)
      const fp = fingerprint(signals, nowMs)
      const cacheKey = `${userId}`
      const cached = results.get(cacheKey)
      if (cached && cached.fp === fp) return present(cached.deck, round, { cached: true, stale: false })

      const flightKey = `${userId}:${fp}`
      if (!inflight.has(flightKey)) {
        const pending = compute(supabase, userId, signals, nowMs)
          .then((deck) => {
            results.set(cacheKey, { fp, deck })
            return deck
          })
          .finally(() => inflight.delete(flightKey))
        inflight.set(flightKey, pending)
      }
      try {
        const deck = await inflight.get(flightKey)
        return present(deck, round, { cached: false, stale: false })
      } catch (err) {
        const previous = results.peek(cacheKey)
        if (previous) {
          return present({ ...previous.deck, notes: [...new Set([...previous.deck.notes, 'stale'])] }, round, { cached: true, stale: true })
        }
        throw err
      }
    },
    clearCaches() {
      results.clear()
      seedRecs.clear()
      inflight.clear()
    }
  }
}

export const recommendationService = createRecommendationService()
