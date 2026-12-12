import { REC_CONFIG } from './config.js'
import { DEEP_KINDS, buildVector, kindOf } from './features.js'

// ---------------------------------------------------------------- vector math
const dot = (a, b) => {
  const [small, big] = a.size <= b.size ? [a, b] : [b, a]
  let s = 0
  for (const [k, v] of small) {
    const w = big.get(k)
    if (w !== undefined) s += v * w
  }
  return s
}
const norm = (a) => Math.sqrt(dot(a, a))

export function cosine(a, b) {
  const na = norm(a)
  const nb = norm(b)
  return na === 0 || nb === 0 ? 0 : dot(a, b) / (na * nb)
}

export function restrict(vec, kinds) {
  const out = new Map()
  for (const [k, v] of vec) if (kinds.includes(kindOf(k))) out.set(k, v)
  return out
}

/** Pool-local inverse document frequency: rare shared features (a director, a niche theme) matter more than "Drama". */
export function buildIdf(vectors) {
  const df = new Map()
  for (const vec of vectors) for (const dim of vec.keys()) df.set(dim, (df.get(dim) || 0) + 1)
  const n = vectors.length
  const idf = new Map()
  for (const [dim, d] of df) idf.set(dim, Math.log((n + 1) / (d + 1)) + 1)
  return idf
}

export function applyIdf(vec, idf) {
  const out = new Map()
  for (const [k, v] of vec) out.set(k, v * (idf.get(k) ?? 1))
  return out
}

/** Weighted mean of seed vectors = the user's taste profile (before IDF). */
export function buildProfile(seedVectors) {
  const profile = new Map()
  let total = 0
  for (const { weight, vec } of seedVectors) {
    if (!(weight > 0) || vec.size === 0) continue
    total += weight
    for (const [k, v] of vec) profile.set(k, (profile.get(k) || 0) + weight * v)
  }
  if (total === 0) return new Map()
  for (const [k, v] of profile) profile.set(k, v / total)
  return profile
}

// ---------------------------------------------------------------- quality + eligibility
const clamp01 = (x) => Math.max(0, Math.min(1, x))

/** Stable tie-break on `type:tmdbId`: the same numeric TMDB id exists for a movie AND a TV series. */
export const byKey = (a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)

/** Confidence-adjusted rating (same idea as the comparison engine): few votes pull toward the prior mean. */
export function adjustedRating(rating, votes, cfg = REC_CONFIG) {
  if (rating === null || rating === undefined || !Number.isFinite(Number(rating))) return null
  const { priorMean, priorVotes } = cfg.bayes
  const v = Math.max(0, Number(votes) || 0)
  return (v / (v + priorVotes)) * Number(rating) + (priorVotes / (v + priorVotes)) * priorMean
}
export const qualityScore = (adj) => (adj === null ? 0 : clamp01((adj - 5) / 4))

export function ineligibleReason(cand, ctx, level = 0, cfg = REC_CONFIG) {
  const gate = cfg.gates[Math.min(level, cfg.gates.length - 1)]
  if (ctx.excludedKeys.has(cand.key)) return 'excluded'
  if (!cand.releaseDate || cand.releaseDate > ctx.todayIso) return 'unreleased'
  if (gate.requirePoster && !cand.posterPath) return 'no_poster'
  const adj = adjustedRating(cand.rating, cand.votes, cfg)
  if (adj === null) return 'no_rating'
  if (cand.votes < gate.minVotes) return 'few_votes'
  if (adj < gate.minAdjRating) return 'low_rating'
  return null
}

// ---------------------------------------------------------------- scoring
/**
 * @param {Map} rawProfile  weighted mean of seed vectors
 * @param {Array} seedEntries [{ seed, norm (normalised content), vec }]
 * @param {Array} candidates [{ norm, vec, graph: number, graphEvidence: [{seedKey, rank, weight}] }]
 */
export function scoreCandidates(rawProfile, seedEntries, candidates, cfg = REC_CONFIG) {
  const idf = buildIdf([...seedEntries.map((s) => s.vec), ...candidates.map((c) => c.vec)])
  const profile = applyIdf(rawProfile, idf)
  const cheap = ['g', 'f', 'l', 'e']
  const profileCheap = restrict(profile, cheap)
  const profileGenre = restrict(profile, ['g'])
  const profileDeep = restrict(profile, DEEP_KINDS)

  const scored = candidates.map((c) => {
    const vec = applyIdf(c.vec, idf)
    const deep = c.norm.deep
    const sim = deep ? cosine(profile, vec) : cosine(profileCheap, restrict(vec, cheap))
    const adj = adjustedRating(c.norm.rating, c.norm.votes, cfg)
    return {
      ...c,
      idfVec: vec,
      deepFeatures: deep,
      sim,
      genreFamiliarity: cosine(profileGenre, restrict(vec, ['g'])),
      deepOverlap: deep ? cosine(profileDeep, restrict(vec, DEEP_KINDS)) : 0,
      adjRating: adj,
      quality: qualityScore(adj)
    }
  })

  const maxSim = Math.max(1e-9, ...scored.map((c) => c.sim))
  const maxGraph = Math.max(1e-9, ...scored.map((c) => c.graph || 0))
  const w = cfg.score
  for (const c of scored) {
    let s = w.similarity * (c.sim / maxSim) + w.graph * ((c.graph || 0) / maxGraph) + w.quality * c.quality
    if (!c.deepFeatures) s *= 0.8 // never let thin metadata outrank fully-analysed titles
    if (c.comparedOnly) s *= cfg.comparedOnlyPenalty
    c.score = s
  }
  scored.sort((a, b) => b.score - a.score || byKey(a.norm, b.norm)) // deterministic ties (type:id, never the bare TMDB id)
  return { scored, profile, idf }
}

// ---------------------------------------------------------------- slots (Perfect / Strong / Wildcard) + deck
function pickPerfect(pool) {
  return pool.length ? pool[0] : null // pool is already sorted by score
}

function pickStrong(pool, perfect, cfg) {
  if (!pool.length) return null
  if (!perfect) return pool[0]
  const top = pool[0].score || 1e-9
  let best = null
  let bestVal = -Infinity
  for (const c of pool) {
    const redundancy = cosine(c.idfVec, perfect.idfVec)
    const val = cfg.mmrLambda * (c.score / top) - (1 - cfg.mmrLambda) * redundancy
    if (val > bestVal || (val === bestVal && best && byKey(c.norm, best.norm) < 0)) {
      best = c
      bestVal = val
    }
  }
  return best
}

/** "Taste bridge": real thematic / people overlap, but outside the user's core genres, and genuinely good. */
function pickWildcard(pool, cfg) {
  const w = cfg.wildcard
  const bridge = (c) => Math.sqrt(c.deepOverlap) * (1 - c.genreFamiliarity) * c.quality
  const tiers = [
    (c) => c.deepFeatures && c.deepOverlap >= w.minDeepOverlap && c.genreFamiliarity <= w.maxGenreFamiliarity && c.adjRating >= w.minAdjRating,
    (c) => c.deepFeatures && c.deepOverlap >= w.relaxedMinDeepOverlap && c.genreFamiliarity <= w.relaxedMaxGenreFamiliarity && c.adjRating >= w.minAdjRating - 0.5
  ]
  for (const [i, ok] of tiers.entries()) {
    const eligible = pool.filter(ok)
    if (eligible.length) {
      const best = eligible.reduce((a, b) => (bridge(b) > bridge(a) || (bridge(b) === bridge(a) && byKey(b.norm, a.norm) < 0) ? b : a))
      return { cand: best, mode: i === 0 ? 'bridge' : 'bridge_relaxed' }
    }
  }
  const explorers = pool.filter((c) => c.genreFamiliarity <= 0.5 && c.quality >= 0.5)
  if (explorers.length) {
    const best = explorers.reduce((a, b) => (b.quality > a.quality || (b.quality === a.quality && byKey(b.norm, a.norm) < 0) ? b : a))
    return { cand: best, mode: 'explore' }
  }
  return pool.length ? { cand: pool[0], mode: 'fallback' } : null
}

/** Builds up to `rounds` rounds of [perfect, strong, wildcard]; titles never repeat across rounds. */
export function buildDeck(scored, rounds, cfg = REC_CONFIG) {
  let pool = [...scored]
  const deck = []
  const floor = cfg.minSlotOverlap
  for (let r = 0; r < rounds && pool.length > 0; r += 1) {
    // Round 1 always has a Perfect Match (best available, honestly labelled by confidence); later rounds need real overlap.
    const perfect = r === 0 ? pickPerfect(pool) : pool.find((c) => c.sim >= floor) || null
    if (!perfect) break
    const round = [{ slot: 'perfect_match', cand: perfect, mode: 'top' }]
    pool = pool.filter((c) => c !== perfect)

    const strong = pickStrong(pool.filter((c) => c.sim >= floor), perfect, cfg)
    if (strong) {
      round.push({ slot: 'strong_match', cand: strong, mode: 'diverse' })
      pool = pool.filter((c) => c !== strong)
    }
    const wild = pickWildcard(pool, cfg)
    if (wild) {
      round.push({ slot: 'wildcard', cand: wild.cand, mode: wild.mode })
      pool = pool.filter((c) => c !== wild.cand)
    }
    deck.push(round)
  }
  return deck
}

// ---------------------------------------------------------------- explanations
function topShared(profile, vec, labels, kinds, limit) {
  const rows = []
  for (const [dim, v] of vec) {
    if (!kinds.includes(kindOf(dim))) continue
    const p = profile.get(dim)
    if (p) rows.push({ dim, strength: p * v, label: labels.get(dim) })
  }
  rows.sort((a, b) => b.strength - a.strength || a.dim.localeCompare(b.dim))
  return rows.filter((r) => r.label).slice(0, limit).map((r) => r.label)
}

export function explainCandidate({ profile, seedEntries, cand, labels }, cfg = REC_CONFIG) {
  const reasons = []
  const bySeed = seedEntries
    .map((s) => ({ s, sim: cosine(s.idfVec, cand.idfVec) }))
    .filter((x) => x.sim >= cfg.minSeedCosine)
    .map((x) => ({ ...x, affinity: x.s.seed.weight * x.sim }))
    .sort((a, b) => b.affinity - a.affinity || byKey(a.s.norm, b.s.norm))
    .slice(0, 2)
  for (const { s } of bySeed) {
    reasons.push({
      type: 'seed',
      title: s.norm.title,
      contentId: s.seed.contentId,
      source: s.seed.sources.includes('top_pick') ? 'top_pick' : s.seed.sources.includes('completed') ? 'completed' : s.seed.sources.includes('comparison_choice') ? 'comparison_choice' : 'comparison'
    })
  }
  const graph = [...(cand.graphEvidence || [])].sort((a, b) => b.weight - a.weight || a.rank - b.rank)[0]
  if (graph) reasons.push({ type: 'viewers_also_liked', title: graph.seedTitle, contentId: graph.seedContentId })

  const kinds = [['genre', ['g']], ['theme', ['k']], ['person', ['p']]]
  for (const [kind, k] of kinds) {
    const labelsFound = topShared(profile, cand.idfVec, labels, k, kind === 'genre' ? 3 : kind === 'theme' ? 3 : 2)
    if (labelsFound.length) reasons.push({ type: 'shared', kind, labels: labelsFound })
  }
  if (cand.adjRating !== null && cand.adjRating !== undefined && cand.quality >= 0.5 && !reasons.some((r) => r.type === 'seed')) {
    reasons.push({ type: 'acclaimed', rating: Math.round(cand.adjRating * 10) / 10, votes: cand.norm.votes })
  }
  return reasons
}

export function describeReasons(slot, reasons, mode = null) {
  const seeds = reasons.filter((r) => r.type === 'seed')
  const joinTitles = (titles) => (titles.length <= 1 ? titles.join('') : `${titles.slice(0, -1).join(', ')} and ${titles[titles.length - 1]}`)
  const phrase = {
    top_pick: (t) => `put ${joinTitles(t)} in your Top 3`,
    comparison_choice: (t) => `preferred ${joinTitles(t)}`,
    completed: (t) => `completed ${joinTitles(t)}`,
    comparison: (t) => `compared ${joinTitles(t)}`
  }
  const parts = []
  if (seeds.length) {
    // One clause per source, e.g. "put A and B in your Top 3" (no repeated verbs).
    const clauses = Object.keys(phrase)
      .map((source) => ({ source, titles: seeds.filter((r) => r.source === source).map((r) => r.title) }))
      .filter((g) => g.titles.length)
      .map((g) => phrase[g.source](g.titles))
    parts.push(`Because you ${clauses.join(' and ')}`)
  } else {
    const g = reasons.find((r) => r.type === 'viewers_also_liked')
    if (g) parts.push(`Viewers of ${g.title} also liked it`)
  }
  const themes = reasons.find((r) => r.type === 'shared' && r.kind === 'theme')
  const genres = reasons.find((r) => r.type === 'shared' && r.kind === 'genre')
  const people = reasons.find((r) => r.type === 'shared' && r.kind === 'person')
  const shared = [themes && `themes like ${themes.labels.slice(0, 2).join(', ')}`, people && `${people.labels[0]}`, genres && genres.labels.slice(0, 2).join(' / ')].filter(Boolean)
  if (shared.length) parts.push(`shared: ${shared.join(' · ')}`)
  const acclaimed = reasons.find((r) => r.type === 'acclaimed')
  if (acclaimed && !parts.length) parts.push(`Highly rated (${acclaimed.rating}/10 from ${acclaimed.votes.toLocaleString('en-US')} votes)`)
  // Only a real taste-bridge / explore pick is called a stretch; a fallback wildcard is just the best remaining title.
  if (slot === 'wildcard' && mode !== 'fallback') parts.unshift('A stretch pick')
  return parts.join(' — ') || 'A broad match for the shape of your taste.'
}

export function confidenceOf(overlap, seedWeight, cfg = REC_CONFIG) {
  const c = cfg.confidence
  if (overlap >= c.highOverlap && seedWeight >= c.highSeedWeight) return 'high'
  if (overlap >= c.mediumOverlap) return 'medium'
  return 'low'
}

// ---------------------------------------------------------------- Taste DNA (real numbers only)
export function tasteDna(rawProfile, seedEntries, labels) {
  if (rawProfile.size === 0) return null
  const top = (kind, limit) => {
    const rows = [...rawProfile].filter(([d]) => kindOf(d) === kind).map(([dim, v]) => ({ dim, v, label: labels.get(dim) })).filter((r) => r.label)
    const total = rows.reduce((a, r) => a + r.v, 0) || 1
    return rows.sort((a, b) => b.v - a.v || a.dim.localeCompare(b.dim)).slice(0, limit).map((r) => ({ key: r.dim.slice(2), name: r.label, share: Math.round((r.v / total) * 100) }))
  }
  const eras = [...rawProfile].filter(([d]) => kindOf(d) === 'e').sort((a, b) => b[1] - a[1])
  let movie = 0
  let tv = 0
  for (const e of seedEntries) {
    if (e.norm.contentType === 'tv') tv += e.seed.weight
    else movie += e.seed.weight
  }
  const total = movie + tv || 1
  return {
    genres: top('g', 6),
    themes: top('k', 6),
    people: top('p', 3),
    favoriteDecade: eras.length ? Number(eras[0][0].slice(2)) : null,
    format: { movie: Math.round((movie / total) * 100), tv: Math.round((tv / total) * 100) }
  }
}

// ---------------------------------------------------------------- cold start (no personalisation is claimed)
export function rankStarterPicks(cands, ctx, cfg = REC_CONFIG) {
  let eligible = []
  for (let level = 0; level < cfg.gates.length && eligible.length < 3; level += 1) {
    eligible = cands.filter((c) => !ineligibleReason(c, ctx, level, cfg))
  }
  if (!eligible.length) return []
  const maxPop = Math.max(1, ...eligible.map((c) => Math.log1p(c.popularity)))
  const scored = eligible
    .map((c) => ({ c, vec: buildVector(c, cfg).vec, s: 0.7 * qualityScore(adjustedRating(c.rating, c.votes, cfg)) + 0.3 * (Math.log1p(c.popularity) / maxPop) }))
    .sort((a, b) => b.s - a.s || byKey(a.c, b.c))
  const picked = []
  const rest = [...scored]
  while (picked.length < cfg.limits.starterPicks && rest.length) {
    let bestI = 0
    let bestV = -Infinity
    for (const [i, x] of rest.entries()) {
      const red = picked.length ? Math.max(...picked.map((p) => cosine(restrict(x.vec, ['g']), restrict(p.vec, ['g'])))) : 0
      const v = 0.75 * (x.s / (scored[0].s || 1)) - 0.25 * red
      if (v > bestV) { bestV = v; bestI = i }
    }
    picked.push(rest.splice(bestI, 1)[0])
  }
  return picked.map((x) => x.c)
}
