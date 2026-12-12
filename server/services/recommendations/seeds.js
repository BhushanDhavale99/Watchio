import { REC_CONFIG } from './config.js'

const DAY_MS = 86400000

/** Older activity fades toward (but never below) recencyFloor. */
export function recencyFactor(isoDate, nowMs, cfg = REC_CONFIG) {
  const t = isoDate ? Date.parse(isoDate) : NaN
  if (!Number.isFinite(t)) return 1
  const ageDays = Math.max(0, (nowMs - t) / DAY_MS)
  return cfg.recencyFloor + (1 - cfg.recencyFloor) * Math.pow(0.5, ageDays / cfg.recencyHalfLifeDays)
}

/**
 * Turns raw rows from the three signal tables into weighted seeds + the exclusion set.
 *
 *  Watchlist  completed     -> excluded, positive seed (weight 1, recency-faded)
 *  Watchlist  plan_to_watch -> excluded, NO seed
 *  Top 3 pick               -> excluded, seed weight 5 (not faded: curated on purpose)
 *  Comparison interest      -> seed weight 0.5 for BOTH titles (counted once per title), NOT excluded
 *  Comparison preference    -> +3 only for the explicitly chosen title (a|b); tie / null / season comparisons add nothing
 *  The calculated Watchio winner is never used.
 */
export function buildSeedSet({ watchlistRows = [], topPickRows = [], comparisonRows = [] } = {}, nowMs = Date.now(), cfg = REC_CONFIG) {
  const seeds = new Map()
  const excludedIds = new Set()
  const stats = { completed: 0, planToWatch: 0, topPicks: 0, comparisons: 0, preferred: 0 }

  const seedOf = (contentId) => {
    if (!seeds.has(contentId)) seeds.set(contentId, { contentId, weight: 0, parts: {}, sources: new Set(), comparedOnly: false })
    return seeds.get(contentId)
  }
  const add = (contentId, part, amount, source) => {
    const s = seedOf(contentId)
    s.parts[part] = Math.max(s.parts[part] || 0, amount) // a part counts once per title
    s.sources.add(source)
  }

  const seenWatch = new Set()
  for (const row of watchlistRows || []) {
    if (!row?.content_id || seenWatch.has(row.content_id)) continue
    if (row.status === 'completed') {
      seenWatch.add(row.content_id)
      excludedIds.add(row.content_id)
      stats.completed += 1
      add(row.content_id, 'completed', cfg.seedWeights.completed * recencyFactor(row.updated_at, nowMs, cfg), 'completed')
    } else if (row.status === 'plan_to_watch') {
      seenWatch.add(row.content_id)
      excludedIds.add(row.content_id)
      stats.planToWatch += 1
    }
  }

  const seenTop = new Set()
  for (const row of topPickRows || []) {
    if (!row?.content_id || seenTop.has(row.content_id)) continue
    seenTop.add(row.content_id)
    excludedIds.add(row.content_id)
    stats.topPicks += 1
    add(row.content_id, 'topPick', cfg.seedWeights.topPick, 'top_pick')
  }

  const rows = [...(comparisonRows || [])]
    .filter(Boolean)
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    .slice(0, cfg.limits.comparisonRows)
  const compared = new Set()
  const preferred = new Set()
  for (const row of rows) {
    const decay = recencyFactor(row.created_at, nowMs, cfg)
    for (const id of [row.first_content_id, row.second_content_id]) {
      if (!id || compared.has(id)) continue // rows are newest-first, so the first sighting carries the freshest decay
      compared.add(id)
      add(id, 'interest', cfg.seedWeights.comparisonInterest * decay, 'comparison')
    }
    const isSeason = Boolean(row.first_season_id || row.second_season_id)
    const chosen = row.user_choice === 'a' ? row.first_content_id : row.user_choice === 'b' ? row.second_content_id : null
    if (chosen && !isSeason && !preferred.has(chosen)) {
      preferred.add(chosen)
      add(chosen, 'preferred', cfg.seedWeights.comparisonPreferred * decay, 'comparison_choice')
    }
  }
  stats.comparisons = compared.size
  stats.preferred = preferred.size

  for (const s of seeds.values()) {
    const total = Object.values(s.parts).reduce((a, b) => a + b, 0)
    s.weight = Math.min(cfg.seedCap, total)
    s.comparedOnly = !excludedIds.has(s.contentId)
    s.sources = [...s.sources].sort()
  }
  return { seeds, excludedIds, stats }
}
