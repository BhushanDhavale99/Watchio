import { supabase } from '@/lib/supabase'

const API_BASE = '/api/v1'

async function getAccessToken() {
  if (!supabase) return null
  const { data } = await supabase.auth.getSession()
  return data?.session?.access_token ?? null
}

/**
 * Performs an HTTP JSON request against Watchio's Express v1 API.
 * Attaches the user's Supabase JWT Bearer token when `auth` is true and refreshes once on 401.
 *
 * @param {string} endpoint
 * @param {RequestInit & { auth?: boolean }} [options]
 * @param {boolean} [_retried]
 * @returns {Promise<any>}
 */
export async function apiRequest(endpoint, options = {}, _retried = false) {
  const { headers: extraHeaders, auth = true, ...rest } = options
  const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`
  const headers = { 'Content-Type': 'application/json', ...(extraHeaders || {}) }

  if (auth) {
    const token = await getAccessToken()
    if (token) {
      headers.Authorization = `Bearer ${token}`
    }
  }

  const response = await fetch(`${API_BASE}${path}`, { ...rest, headers })

  // One refresh+retry on 401 (TMDB 401/403 are mapped to 502 server-side, so 401 here == our session).
  if (response.status === 401 && auth && !_retried && supabase) {
    const { data, error } = await supabase.auth.refreshSession()
    if (!error && data?.session) {
      return apiRequest(endpoint, options, true)
    }
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {})
  }

  const payload = await response.json().catch(() => null)
  if (!response.ok) {
    const err = new Error(payload?.message || 'Unable to communicate with Watchio API.')
    err.status = response.status
    err.payload = payload
    throw err
  }
  return payload
}

export const apiClient = {
  getHealth: () => apiRequest('/health', { auth: false })
}
