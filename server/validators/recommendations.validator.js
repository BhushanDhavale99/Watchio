import { badRequest } from '../utils/httpError.js'
import { REC_CONFIG } from '../services/recommendations/config.js'

/** Query string for GET /recommendations. `round` selects which trio of the cached deck is shown (0-based). */
export function validateRecommendationQuery(query = {}) {
  const allowed = new Set(['round'])
  for (const key of Object.keys(query || {})) {
    if (!allowed.has(key)) throw badRequest(`Unknown query parameter "${key}".`)
  }
  if (query.round === undefined) return { round: 0 }
  const raw = Array.isArray(query.round) ? null : String(query.round).trim()
  const n = raw !== null && /^\d{1,2}$/.test(raw) ? Number(raw) : NaN
  if (!Number.isInteger(n) || n < 0 || n >= REC_CONFIG.limits.maxRounds) {
    throw badRequest(`round must be an integer between 0 and ${REC_CONFIG.limits.maxRounds - 1}.`)
  }
  return { round: n }
}
