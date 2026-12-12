import { env } from '../../config/env.js'
import { parseOmdbRatings } from '../comparison/ratingsSource.js'

const EMPTY_RATINGS = Object.freeze({ imdb: null, metascore: null, rtCritics: null, awardsText: null })
const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000 // successful lookups (including "title not found")
const DEFAULT_FAILURE_TTL_MS = 60 * 1000 // transient failures: short pause, then retry
const DEFAULT_MAX_ENTRIES = 500
// OMDb reports quota / key problems as a normal-looking "Response: False" body.
const TRANSIENT_ERROR_TEXT = /limit|invalid api key|no api key|exceeded|too many/i

export function createOmdbClient(opts = {}) {
  const {
    apiKey = env.OMDB_API_KEY,
    baseUrl = env.OMDB_BASE_URL,
    timeoutMs = env.OMDB_TIMEOUT_MS,
    ttlMs = DEFAULT_TTL_MS,
    failureTtlMs = DEFAULT_FAILURE_TTL_MS,
    maxEntries = DEFAULT_MAX_ENTRIES,
    now = () => Date.now(),
    fetchImpl = (...args) => globalThis.fetch(...args)
  } = opts

  const cache = new Map()
  const inflight = new Map()

  function getCached(imdbId) {
    const entry = cache.get(imdbId)
    if (!entry) return null
    if (now() - entry.at >= entry.ttl) {
      cache.delete(imdbId)
      return null
    }
    cache.delete(imdbId)
    cache.set(imdbId, entry)
    return entry.value
  }

  function setCached(imdbId, value, ttl) {
    if (cache.size >= maxEntries && !cache.has(imdbId)) {
      const oldestKey = cache.keys().next().value
      if (oldestKey !== undefined) cache.delete(oldestKey)
    }
    cache.set(imdbId, { value, at: now(), ttl })
  }

  /** Returns { value, ok }. ok=false means "could not get an answer": never cached for the full TTL. */
  async function fetchRatings(imdbId) {
    const cleanBase = String(baseUrl || 'https://www.omdbapi.com').replace(/\/+$/, '')
    const url = `${cleanBase}/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(apiKey)}`
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)

    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal
      })
      if (!res?.ok) {
        console.warn(`[Watchio OMDb] Lookup failed with status ${res?.status ?? 'unknown'}.`)
        return { value: EMPTY_RATINGS, ok: false }
      }
      const json = await res.json()
      if (!json || typeof json !== 'object') {
        console.warn('[Watchio OMDb] Lookup returned an unreadable response.')
        return { value: EMPTY_RATINGS, ok: false }
      }
      if (json.Response === 'False') {
        const transient = TRANSIENT_ERROR_TEXT.test(String(json.Error || ''))
        console.warn(
          transient
            ? '[Watchio OMDb] Lookup refused (quota or key problem).'
            : '[Watchio OMDb] Lookup returned no title ratings.'
        )
        return { value: parseOmdbRatings(json), ok: !transient } // "not found" is a real, cacheable answer
      }
      return { value: parseOmdbRatings(json), ok: true }
    } catch (err) {
      console.warn(`[Watchio OMDb] Lookup unavailable (${err?.name || 'Error'}).`)
      return { value: EMPTY_RATINGS, ok: false }
    } finally {
      clearTimeout(timer)
    }
  }

  async function getByImdbId(rawImdbId) {
    const cleanKey = typeof apiKey === 'string' ? apiKey.trim() : ''
    const imdbId = typeof rawImdbId === 'string' ? rawImdbId.trim() : ''
    if (!cleanKey || !/^tt\d+$/i.test(imdbId)) {
      return EMPTY_RATINGS
    }

    const cached = getCached(imdbId)
    if (cached) return cached

    if (inflight.has(imdbId)) {
      return inflight.get(imdbId)
    }

    const pending = fetchRatings(imdbId)
      .then(({ value, ok }) => {
        setCached(imdbId, value, ok ? ttlMs : failureTtlMs)
        return value
      })
      .finally(() => {
        inflight.delete(imdbId)
      })

    inflight.set(imdbId, pending)
    return pending
  }

  return {
    getByImdbId,
    clearCache() {
      cache.clear()
      inflight.clear()
    }
  }
}

export const omdbClient = createOmdbClient()
