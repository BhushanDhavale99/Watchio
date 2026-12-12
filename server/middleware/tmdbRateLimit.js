import { HttpError } from '../utils/httpError.js'

const MAX_BUCKETS = 5000

/**
 * In-memory per-user sliding window rate limiter for TMDB endpoints.
 * Defaults to 120 requests per 60 seconds keyed by authenticated user id.
 *
 * @param {{ maxRequests?: number, windowMs?: number, now?: () => number, message?: string }} [options]
 */
export function createTmdbRateLimiter(options = {}) {
  const {
    maxRequests = 120,
    windowMs = 60_000,
    now = () => Date.now(),
    message = 'Too many TMDB requests. Please wait a moment and try again.'
  } = options

  const buckets = new Map()

  function sweepExpired(current) {
    if (buckets.size < MAX_BUCKETS) return
    const cutoff = current - windowMs
    for (const [key, timestamps] of buckets.entries()) {
      const latest = timestamps[timestamps.length - 1]
      if (!latest || latest <= cutoff) {
        buckets.delete(key)
      }
    }
    while (buckets.size >= MAX_BUCKETS) {
      const oldestKey = buckets.keys().next().value
      if (oldestKey === undefined) break
      buckets.delete(oldestKey)
    }
  }

  return function tmdbRateLimit(req, _res, next) {
    const current = now()
    sweepExpired(current)

    const key = req.user?.id || req.ip || 'anonymous'
    const cutoff = current - windowMs
    const existing = buckets.get(key) || []
    const recent = existing.filter((ts) => ts > cutoff)

    if (recent.length >= maxRequests) {
      const oldestInWindow = recent[0]
      const retryAfterMs = Math.max(1000, windowMs - (current - oldestInWindow))
      const err = new HttpError(429, message, 'RateLimited')
      err.retryAfterSeconds = Math.ceil(retryAfterMs / 1000)
      buckets.set(key, recent)
      next(err)
      return
    }

    recent.push(current)
    buckets.set(key, recent)
    next()
  }
}

export const tmdbRateLimit = createTmdbRateLimiter()
