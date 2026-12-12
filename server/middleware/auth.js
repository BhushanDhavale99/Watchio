import crypto from 'node:crypto'
import { env } from '../config/env.js'
import { getSupabaseAnonClient, createUserSupabaseClient } from '../config/supabase.js'
import { unauthorized, forbidden } from '../utils/httpError.js'

/**
 * Extracts and verifies a Supabase JWT Bearer token via Supabase Auth (`getUser`).
 * Never trusts client-supplied user IDs in request bodies or parameters.
 *
 * @param {object} [options]
 * @param {(token: string) => Promise<{ user: object|null, error: any }>} [options.verifyToken]
 */
export function createAuthMiddleware(options = {}) {
  const verifyToken =
    options.verifyToken ||
    (async (token) => {
      const supabase = getSupabaseAnonClient()
      const { data, error } = await supabase.auth.getUser(token)
      return { user: data?.user || null, error }
    })

  return async function requireAuth(req, _res, next) {
    try {
      const authHeader = req.headers.authorization
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return next(unauthorized('Missing or malformed Authorization Bearer token.'))
      }

      const token = authHeader.slice(7).trim()
      if (!token) {
        return next(unauthorized('Access token cannot be empty.'))
      }

      const { user, error } = await verifyToken(token)
      if (error || !user || !user.id) {
        return next(unauthorized('Invalid or expired authentication token.'))
      }

      req.user = user
      req.accessToken = token
      req.supabase = options.createUserClient
        ? options.createUserClient(token)
        : createUserSupabaseClient(token)

      return next()
    } catch (err) {
      return next(err)
    }
  }
}

export const requireAuth = createAuthMiddleware()

/**
 * Authorizes privileged shared metadata synchronization routes.
 * Requires either an internal trusted server secret OR an authenticated user
 * with explicit `app_metadata.role === 'admin'`.
 */
export function requireTrustedMetadataSync(req, _res, next) {
  const syncSecretHeader = String(req.headers['x-watchio-sync-secret'] || '')

  if (env.INTERNAL_SYNC_SECRET && syncSecretHeader) {
    const expected = Buffer.from(env.INTERNAL_SYNC_SECRET, 'utf8')
    const provided = Buffer.from(syncSecretHeader, 'utf8')
    if (
      expected.length === provided.length &&
      crypto.timingSafeEqual(expected, provided)
    ) {
      return next()
    }
    return next(forbidden('Invalid metadata synchronization credentials.'))
  }

  if (req.user?.app_metadata?.role === 'admin') {
    return next()
  }

  return next(
    forbidden('Only trusted backend services may modify shared content metadata.')
  )
}
