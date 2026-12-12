const MESSAGES = {
  invalid_credentials: 'Incorrect email or password.',
  email_not_confirmed: 'Please confirm your email address first. Check your inbox for the verification link.',
  user_already_exists: 'An account with this email already exists. Try signing in instead.',
  email_exists: 'An account with this email already exists. Try signing in instead.',
  weak_password: 'That password is too weak. Use at least 8 characters with letters and numbers.',
  same_password: 'Your new password must be different from your current password.',
  over_email_send_rate_limit: 'Too many emails were requested. Please wait a few minutes and try again.',
  over_request_rate_limit: 'Too many attempts. Please wait a moment and try again.',
  signup_disabled: 'New sign-ups are currently disabled.',
  otp_expired: 'This link has expired or was already used. Request a new one.',
  flow_state_not_found: 'This link can only be opened in the browser where you started. Request a new one or sign in.',
  bad_code_verifier: 'This link can only be opened in the browser where you started. Request a new one or sign in.',
  access_denied: 'Sign-in was cancelled or denied.',
  validation_failed: 'The request was rejected. Check your details and try again.',
  session_not_found: 'Your session has expired. Please sign in again.',
  session_expired: 'Your session has expired. Please sign in again.',
  user_banned: 'This account has been suspended.'
}
const NETWORK_MESSAGE = 'Network error. Check your connection and try again.'
const FALLBACK_MESSAGE = 'Something went wrong. Please try again.'

/** Maps a supabase-js auth error (or URL error) to a safe user-facing message. Never exposes tokens or raw server text. */
export function mapAuthError(error) {
  if (!error) return { code: 'unknown', message: FALLBACK_MESSAGE }
  const code = error.code || error.error_code || ''
  const status = Number(error.status) || 0
  const text = String(error.message || error.description || '')

  if (error.name === 'AuthRetryableFetchError' || (status === 0 && /fetch|network/i.test(text))) {
    return { code: 'network', message: NETWORK_MESSAGE }
  }
  if (code && MESSAGES[code]) return { code, message: MESSAGES[code] }
  if (/already registered/i.test(text)) return { code: 'user_already_exists', message: MESSAGES.user_already_exists }
  if (/invalid login credentials/i.test(text)) return { code: 'invalid_credentials', message: MESSAGES.invalid_credentials }
  if (/email not confirmed/i.test(text)) return { code: 'email_not_confirmed', message: MESSAGES.email_not_confirmed }
  if (/rate limit/i.test(text) || status === 429) return { code: 'over_request_rate_limit', message: MESSAGES.over_request_rate_limit }
  if (/expired|invalid.*(token|link)/i.test(text)) return { code: 'otp_expired', message: MESSAGES.otp_expired }
  return { code: code || 'unknown', message: FALLBACK_MESSAGE }
}

/** With email confirmation ON, Supabase returns an obfuscated user with EMPTY identities for an existing email (no error). */
export function isObfuscatedExistingUser(data) {
  return Boolean(data?.user && Array.isArray(data.user.identities) && data.user.identities.length === 0)
}
