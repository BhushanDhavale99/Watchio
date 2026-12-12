import { env } from '../../config/env.js'
import { HttpError } from '../../utils/httpError.js'

export class TmdbError extends HttpError {
  constructor(statusCode, message, code, extra = {}) {
    super(statusCode, message, code)
    this.name = 'TmdbError'
    this.upstreamStatus = extra.upstreamStatus ?? null
    this.retryAfterSeconds = extra.retryAfterSeconds ?? null
  }
}

const RETRYABLE_UPSTREAM = new Set([429, 500, 502, 503, 504])

// TMDB 401/403 mean OUR server token is invalid. Never surface 401/403 to callers,
// so the frontend does not confuse an upstream credential issue with an expired user session.
function upstreamToError(status, retryAfterSeconds) {
  const extra = { upstreamStatus: status, retryAfterSeconds }
  if (status === 404) {
    return new TmdbError(404, 'The requested content was not found.', 'ContentNotFound', extra)
  }
  if (status === 401 || status === 403) {
    return new TmdbError(
      502,
      'The metadata provider rejected the server credentials.',
      'TmdbAuthFailed',
      extra
    )
  }
  if (status === 429) {
    return new TmdbError(
      503,
      'The metadata provider is rate limiting requests. Please retry shortly.',
      'TmdbRateLimited',
      extra
    )
  }
  if (status >= 500) {
    return new TmdbError(502, 'The metadata provider is temporarily unavailable.', 'TmdbUnavailable', extra)
  }
  return new TmdbError(502, 'The metadata provider rejected the request.', 'TmdbBadRequest', extra)
}

function parseRetryAfterSeconds(res) {
  const raw = res.headers?.get?.('retry-after')
  if (raw === null || raw === undefined || raw === '') return null
  const n = Number(raw)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/**
 * Creates a centralized, rate-limited, retry-safe TMDB HTTP client.
 */
export function createTmdbClient(opts = {}) {
  const {
    token = env.TMDB_API_READ_ACCESS_TOKEN,
    baseUrl = env.TMDB_API_BASE_URL,
    timeoutMs = env.TMDB_TIMEOUT_MS,
    maxRetries = env.TMDB_MAX_RETRIES,
    baseDelayMs = 300,
    maxDelayMs = 5000,
    maxConcurrent = 8,
    fetchImpl = (...args) => globalThis.fetch(...args),
    sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    random = Math.random
  } = opts

  let active = 0
  const waiters = []

  async function acquire() {
    if (active < maxConcurrent) {
      active += 1
      return
    }
    await new Promise((resolve) => waiters.push(resolve))
  }

  function release() {
    const next = waiters.shift()
    if (next) next()
    else active -= 1
  }

  async function attempt(url) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const res = await fetchImpl(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json'
        },
        signal: controller.signal
      })

      if (!res.ok) {
        await res.arrayBuffer?.().catch(() => {})
        const retryAfterSeconds = parseRetryAfterSeconds(res)
        return {
          error: upstreamToError(res.status, retryAfterSeconds),
          retryable: RETRYABLE_UPSTREAM.has(res.status),
          retryAfterSeconds
        }
      }

      let body = null
      try {
        body = await res.json()
      } catch {
        body = null
      }

      if (body === null || typeof body !== 'object') {
        return {
          error: new TmdbError(
            502,
            'The metadata provider returned an unreadable response.',
            'TmdbMalformedResponse'
          ),
          retryable: false
        }
      }

      return { body }
    } catch (err) {
      const timedOut = err?.name === 'AbortError'
      return {
        error: timedOut
          ? new TmdbError(504, 'The metadata provider timed out.', 'TmdbTimeout')
          : new TmdbError(502, 'The metadata provider could not be reached.', 'TmdbUnavailable'),
        retryable: true
      }
    } finally {
      clearTimeout(timer)
    }
  }

  async function get(path, query = {}) {
    if (!token) {
      throw new TmdbError(503, 'TMDB integration is not configured on the server.', 'TmdbNotConfigured')
    }

    const url = new URL(`${baseUrl}${path}`)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') {
        url.searchParams.set(key, String(value))
      }
    }

    for (let n = 0; ; n += 1) {
      await acquire()
      let result
      try {
        result = await attempt(url)
      } finally {
        release()
      }

      if ('body' in result) return result.body

      const waitMs =
        result.retryAfterSeconds != null
          ? result.retryAfterSeconds * 1000
          : Math.min(maxDelayMs, baseDelayMs * 2 ** n) * (0.5 + random() / 2)

      if (!result.retryable || n >= maxRetries || waitMs > maxDelayMs) {
        throw result.error
      }

      await sleep(waitMs)
    }
  }

  return { get }
}

export const tmdbClient = createTmdbClient()
