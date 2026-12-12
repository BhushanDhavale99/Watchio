import { env } from '../config/env.js'
import { HttpError } from '../utils/httpError.js'

const PG_ERROR_MAP = {
  '23505': { status: 409, error: 'Conflict', message: 'A duplicate record already exists.' },
  '23503': { status: 400, error: 'ForeignKeyViolation', message: 'Referenced content or season record does not exist.' },
  '23514': { status: 400, error: 'ValidationError', message: 'Request violates a database integrity rule.' },
  '42501': { status: 403, error: 'PermissionDenied', message: 'Row-level security or privilege policy rejected this operation.' },
  '22P02': { status: 400, error: 'InvalidIdentifier', message: 'Malformed UUID or parameter format.' }
}

/**
 * Centralized JSON error handler middleware.
 * Maps PostgreSQL/Supabase error codes cleanly and strips stack traces in production.
 */
export function errorHandler(err, _req, res, _next) {
  const mappedPg = err?.code && PG_ERROR_MAP[err.code]
  const statusCode = Number(err?.statusCode || err?.status) || mappedPg?.status || 500
  const errorName = err?.code && !mappedPg ? err.code : mappedPg?.error || err?.name || 'ServerError'

  const constraintContext = [err?.constraint, err?.message, err?.details].filter(Boolean).join(' ')
  let conflictMessage = null
  if (err?.code === '23505') {
    if (
      /uq_profiles_username_lower/i.test(constraintContext) ||
      /uq_profiles_username\b/i.test(constraintContext) ||
      /lower\(username\)/i.test(constraintContext)
    ) {
      conflictMessage = 'Username is already taken.'
    } else if (/uq_user_top_picks_user_rank/i.test(constraintContext)) {
      conflictMessage = 'Top Pick rank is already assigned.'
    } else if (/uq_user_top_picks_user_content/i.test(constraintContext)) {
      conflictMessage = 'This title is already assigned to a Top Pick slot.'
    }
  }

  let message = conflictMessage || mappedPg?.message || err?.message || 'Internal Server Error'

  if (!conflictMessage && mappedPg && err?.message && !env.IS_PROD && statusCode < 500) {
    message = err.message
  }
  if (statusCode >= 500 && env.IS_PROD) {
    message = 'An unexpected internal server error occurred.'
  }

  if (statusCode >= 500) {
    const isTmdbHttpError =
      err instanceof HttpError && typeof err.code === 'string' && err.code.startsWith('Tmdb')
    if (env.IS_PROD) {
      console.error(`[Watchio Server Error] ${statusCode} ${errorName}`)
    } else if (isTmdbHttpError) {
      console.error(`[Watchio Server Error] ${err.code}: ${message}`)
    } else {
      console.error('[Watchio Server Error]', err)
    }
  }

  if (err?.retryAfterSeconds) {
    res.setHeader('Retry-After', String(Math.ceil(err.retryAfterSeconds)))
  }

  res.status(statusCode).json({
    ok: false,
    error: errorName,
    message,
    ...(err?.details && !env.IS_PROD ? { details: err.details } : {}),
    ...(!env.IS_PROD && err?.stack && statusCode >= 500 ? { stack: err.stack } : {})
  })
}
