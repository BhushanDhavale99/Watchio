import { createClient } from '@supabase/supabase-js'
import { env, isSupabasePublicConfigured, isSupabaseAdminConfigured } from './env.js'
import { serviceUnavailable } from '../utils/httpError.js'

let cachedAnonClient = null
let cachedAdminClient = null

const BASE_AUTH_OPTIONS = {
  autoRefreshToken: false,
  persistSession: false,
  detectSessionInUrl: false
}

/**
 * Public Supabase client using anon key for token verification (supabase.auth.getUser).
 */
export function getSupabaseAnonClient() {
  if (!isSupabasePublicConfigured()) {
    throw serviceUnavailable('Supabase URL and anon key are not configured in server environment.')
  }

  if (!cachedAnonClient) {
    cachedAnonClient = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
      auth: BASE_AUTH_OPTIONS
    })
  }
  return cachedAnonClient
}

/**
 * Creates a user-scoped Supabase client binding the caller's verified JWT token
 * so PostgreSQL enforces Row Level Security (auth.uid()) on every query.
 *
 * @param {string} accessToken
 */
export function createUserSupabaseClient(accessToken) {
  if (!isSupabasePublicConfigured()) {
    throw serviceUnavailable('Supabase URL and anon key are not configured in server environment.')
  }

  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: BASE_AUTH_OPTIONS,
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`
      }
    }
  })
}

/**
 * Returns the privileged service-role Supabase client strictly for server-side
 * trusted operations such as shared TMDB metadata synchronization.
 */
export function getSupabaseAdminClient() {
  if (!isSupabaseAdminConfigured()) {
    throw serviceUnavailable('Supabase service role credentials are not configured on the server.')
  }

  if (!cachedAdminClient) {
    cachedAdminClient = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, {
      auth: BASE_AUTH_OPTIONS
    })
  }
  return cachedAdminClient
}
