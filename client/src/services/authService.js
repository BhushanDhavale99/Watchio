import { supabase } from '@/lib/supabase'
import { mapAuthError, isObfuscatedExistingUser } from '@/lib/auth/authErrors'
import { normalizeEmail } from '@/lib/auth/validation'
import { AUTH_STORAGE_KEY, ROUTES } from '@/config/constants'

const NOT_CONFIGURED = {
  ok: false,
  error: { code: 'not_configured', message: 'Authentication is not configured.' }
}
const fail = (error) => ({ ok: false, error: mapAuthError(error) })
const origin = () => window.location.origin

function wipeLocalAuthStorage() {
  try {
    for (const store of [window.localStorage, window.sessionStorage]) {
      Object.keys(store)
        .filter(
          (k) =>
            k.startsWith(AUTH_STORAGE_KEY) || k.startsWith('watchio:') || k.startsWith('sb-')
        )
        .forEach((k) => store.removeItem(k))
    }
  } catch {
    // Storage may be unavailable in restricted contexts
  }
}

export const authService = {
  async signUpWithEmail({ email, password, username }) {
    if (!supabase) return NOT_CONFIGURED
    try {
      const { data, error } = await supabase.auth.signUp({
        email: normalizeEmail(email),
        password,
        options: {
          data: { username: username.trim() },
          emailRedirectTo: `${origin()}${ROUTES.LOGIN}`
        }
      })
      if (error) return fail(error)
      if (isObfuscatedExistingUser(data)) return fail({ code: 'user_already_exists' })
      return { ok: true, data: { needsEmailConfirmation: !data.session } }
    } catch (err) {
      return fail(err)
    }
  },

  async signInWithPassword({ email, password }) {
    if (!supabase) return NOT_CONFIGURED
    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: normalizeEmail(email),
        password
      })
      return error ? fail(error) : { ok: true }
    } catch (err) {
      return fail(err)
    }
  },

  async requestPasswordReset(email) {
    if (!supabase) return NOT_CONFIGURED
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(normalizeEmail(email), {
        redirectTo: `${origin()}${ROUTES.RESET_PASSWORD}`
      })
      return error ? fail(error) : { ok: true }
    } catch (err) {
      return fail(err)
    }
  },

  async updatePassword(password) {
    if (!supabase) return NOT_CONFIGURED
    try {
      const { error } = await supabase.auth.updateUser({ password })
      return error ? fail(error) : { ok: true }
    } catch (err) {
      return fail(err)
    }
  },

  /** Local-scope sign out; even if remote revocation fails we wipe local keys and return ok. */
  async signOut() {
    if (!supabase) {
      wipeLocalAuthStorage()
      return { ok: true }
    }
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      if (error) {
        wipeLocalAuthStorage()
        return { ok: true, data: { remoteRevoked: false } }
      }
      wipeLocalAuthStorage()
      return { ok: true, data: { remoteRevoked: true } }
    } catch {
      wipeLocalAuthStorage()
      return { ok: true, data: { remoteRevoked: false } }
    }
  }
}
