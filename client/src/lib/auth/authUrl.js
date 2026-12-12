/** Parses auth params Supabase may leave in the URL (query = PKCE, hash = implicit/errors). Must run BEFORE createClient(). */
export function parseAuthUrl({ pathname = '', search = '', hash = '' } = {}) {
  const merged = new URLSearchParams(String(hash).replace(/^#/, ''))
  new URLSearchParams(String(search).replace(/^\?/, '')).forEach((v, k) => {
    if (!merged.has(k)) merged.set(k, v)
  })
  const type = merged.get('type')
  const hasCode = merged.has('code')
  const hasTokens = merged.has('access_token')
  const errorCode = merged.get('error_code') || merged.get('error')
  const description = merged.get('error_description')
  return {
    isRecoveryLink: type === 'recovery' || (pathname === '/reset-password' && (hasCode || hasTokens)),
    hasAuthPayload: hasCode || hasTokens,
    error: errorCode || description ? { code: errorCode || 'unknown', description: description || '' } : null
  }
}
