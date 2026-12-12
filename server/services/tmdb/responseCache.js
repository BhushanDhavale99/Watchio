/**
 * Small in-memory TTL cache with in-flight request deduplication.
 *
 * Intended for public TMDB catalog/list responses (trending, popular,
 * top-rated, recent, discover). Do not use for user-specific/private data.
 *
 * The cache is process-local. It improves repeat requests on one server
 * instance; use a shared cache only if deployment topology requires it.
 */
export function createResponseCache(options = {}) {
  const {
    ttlMs = 60_000,
    maxEntries = 250,
    now = () => Date.now()
  } = options

  if (!Number.isFinite(ttlMs) || ttlMs < 0) {
    throw new TypeError('ttlMs must be a non-negative finite number')
  }
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new TypeError('maxEntries must be a positive integer')
  }

  const entries = new Map()
  const inflight = new Map()

  function makeKey(namespace, params = {}) {
    const sorted = Object.keys(params)
      .sort()
      .reduce((result, key) => {
        const value = params[key]
        if (value !== undefined && value !== null && value !== '') {
          result[key] = value
        }
        return result
      }, {})
    return `${namespace}:${JSON.stringify(sorted)}`
  }

  function pruneExpired() {
    const current = now()
    for (const [key, entry] of entries) {
      if (entry.expiresAt <= current) entries.delete(key)
    }
  }

  function set(key, value) {
    if (ttlMs === 0) return
    pruneExpired()
    // Refresh insertion order so the Map can act as a small LRU.
    entries.delete(key)
    entries.set(key, { value, expiresAt: now() + ttlMs })
    while (entries.size > maxEntries) {
      const oldestKey = entries.keys().next().value
      entries.delete(oldestKey)
    }
  }

  async function getOrLoad(key, loader) {
    if (typeof loader !== 'function') {
      throw new TypeError('loader must be a function')
    }

    const cached = entries.get(key)
    if (cached && cached.expiresAt > now()) {
      // Touch the entry for LRU ordering.
      entries.delete(key)
      entries.set(key, cached)
      return cached.value
    }
    if (cached) entries.delete(key)

    if (inflight.has(key)) return inflight.get(key)

    const pending = Promise.resolve()
      .then(loader)
      .then((value) => {
        set(key, value)
        return value
      })
      .finally(() => {
        inflight.delete(key)
      })

    inflight.set(key, pending)
    return pending
  }

  function clear() {
    entries.clear()
    // Do not cancel active requests. Their callers still receive results;
    // clearing only prevents previously cached values from being reused.
  }

  function stats() {
    pruneExpired()
    return { entries: entries.size, inflight: inflight.size }
  }

  return { makeKey, getOrLoad, clear, stats }
}
