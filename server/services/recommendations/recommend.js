import { REC_CONFIG } from './config.js'
import { buildVector } from './features.js'
import {
  buildDeck,
  buildProfile,
  confidenceOf,
  describeReasons,
  explainCandidate,
  ineligibleReason,
  scoreCandidates,
  tasteDna
} from './engine.js'

/** Seeds -> vectors, raw taste profile, labels and the recommendation mode. Seeds without real features are ignored. */
export function prepareSeeds(seedSet, contentById, cfg = REC_CONFIG) {
  const entries = []
  const labels = new Map()
  const strongest = [...seedSet.seeds.values()]
    .sort((a, b) => b.weight - a.weight || String(a.contentId).localeCompare(String(b.contentId)))
    .slice(0, cfg.limits.maxProfileSeeds)
  for (const seed of strongest) {
    const norm = contentById.get(seed.contentId)
    if (!norm || !(seed.weight > 0)) continue
    if (norm.genres.size === 0 && !norm.deep) continue // nothing to learn from
    const { vec, labels: l } = buildVector(norm, cfg)
    for (const [k, v] of l) labels.set(k, v)
    entries.push({ seed, norm, vec })
  }
  const rawProfile = buildProfile(entries.map((e) => ({ weight: e.seed.weight, vec: e.vec })))
  const totalWeight = entries.reduce((a, e) => a + e.seed.weight, 0)
  const mode = entries.length === 0 ? 'cold_start' : totalWeight < cfg.lightSeedWeight ? 'light' : 'personalized'
  return { entries, rawProfile, labels, totalWeight, mode }
}

/** Taste DNA for a prepared profile (real numbers derived from the user's own signals). */
export const tasteDnaOf = (prep) => tasteDna(prep.rawProfile, prep.entries, prep.labels)

/** Relaxes the quality gate one step at a time, but only while the pool is too small. */
export function eligiblePool(cands, ctx, minCount, cfg = REC_CONFIG) {
  const seen = new Set()
  const unique = cands.filter((c) => {
    if (!c?.norm || seen.has(c.norm.key)) return false
    seen.add(c.norm.key)
    return true
  })
  let pool = []
  let level = 0
  for (; level < cfg.gates.length; level += 1) {
    pool = unique.filter((c) => !ineligibleReason(c.norm, ctx, level, cfg))
    if (pool.length >= minCount) break
  }
  return { pool, level: Math.min(level, cfg.gates.length - 1) }
}

function withVectors(pool, prep, comparedKeys, cfg) {
  return pool.map((c) => {
    const { vec, labels } = buildVector(c.norm, cfg)
    for (const [k, v] of labels) if (!prep.labels.has(k)) prep.labels.set(k, v)
    return { ...c, vec, comparedOnly: comparedKeys.has(c.norm.key), graph: c.graph || 0 }
  })
}

/** Stage 1 (cheap features only): keep the best `k` candidates for full enrichment, reserving room for both formats. */
export function prefilter(prep, pool, comparedKeys, k, cfg = REC_CONFIG) {
  if (pool.length <= k) return pool
  const { scored } = scoreCandidates(prep.rawProfile, prep.entries, withVectors(pool, prep, comparedKeys, cfg), cfg)
  const reserve = Math.floor(k / 3)
  const picked = new Set()
  for (const type of ['movie', 'tv']) {
    scored.filter((c) => c.norm.contentType === type).slice(0, reserve).forEach((c) => picked.add(c.norm.key))
  }
  for (const c of scored) {
    if (picked.size >= k) break
    picked.add(c.norm.key)
  }
  return pool.filter((c) => picked.has(c.norm.key))
}

export const toPublicItem = (n) => ({
  content_id: n.contentId ?? null,
  tmdb_id: n.tmdbId,
  content_type: n.contentType,
  title: n.title,
  release_date: n.releaseDate,
  poster_path: n.posterPath,
  tmdb_rating: n.rating,
  genres: [...n.genres.values()].map((name) => ({ name }))
})

/** Stage 2: full-feature scoring, diversity-aware slot selection, explanations. Pure and deterministic. */
export function rankAndSelect(prep, pool, comparedKeys, rounds, cfg = REC_CONFIG) {
  const candidates = withVectors(pool, prep, comparedKeys, cfg)
  const seedsWithVec = prep.entries
  const { scored, profile, idf } = scoreCandidates(prep.rawProfile, seedsWithVec, candidates, cfg)

  // Seeds need IDF-weighted vectors for explanation affinities.
  const idfSeeds = seedsWithVec.map((e) => ({ ...e, idfVec: new Map([...e.vec].map(([k, v]) => [k, v * (idf.get(k) ?? 1)])) }))
  const deck = buildDeck(scored, rounds, cfg).map((round) =>
    round.map(({ slot, cand, mode }) => {
      const reasons = explainCandidate({ profile, seedEntries: idfSeeds, cand, labels: prep.labels })
      const overlap = Math.round(cand.sim * 100)
      return {
        slot,
        selection: mode,
        item: toPublicItem(cand.norm),
        tasteOverlap: overlap,
        confidence: slot === 'wildcard' && mode !== 'fallback' ? 'exploratory' : confidenceOf(cand.sim, prep.totalWeight, cfg),
        reasons,
        explanation: describeReasons(slot, reasons, mode),
        analysed: { rank: scored.indexOf(cand) + 1, of: scored.length },
        deepFeatures: cand.deepFeatures
      }
    })
  )
  return { deck, poolSize: scored.length, tasteDna: tasteDna(prep.rawProfile, prep.entries, prep.labels) }
}
