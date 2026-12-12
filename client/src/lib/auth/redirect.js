import { ROUTES } from '../../config/constants.js'

const AUTH_PATHS = new Set([ROUTES.LOGIN, ROUTES.SIGNUP, ROUTES.FORGOT_PASSWORD, ROUTES.RESET_PASSWORD])

/** Same-origin in-app path ("/path?query#hash") or the fallback. Blocks open redirects and auth-screen loops. */
export function getSafeRedirectPath(candidate, origin = globalThis.location?.origin, fallback = ROUTES.DISCOVER) {
  if (typeof candidate !== 'string' || !origin) return fallback
  const raw = candidate.trim()
  if (!raw || raw.length > 2048) return fallback
  if (!raw.startsWith('/') || raw.startsWith('//')) return fallback
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f\\]/.test(raw)) return fallback
  let url
  try {
    url = new URL(raw, origin)
  } catch {
    return fallback
  }
  if (url.origin !== origin) return fallback
  if (url.pathname === ROUTES.ROOT || AUTH_PATHS.has(url.pathname)) return fallback
  return `${url.pathname}${url.search}${url.hash}`
}

export function locationToPath(location) {
  if (!location || typeof location.pathname !== 'string') return ''
  return `${location.pathname}${location.search || ''}${location.hash || ''}`
}
