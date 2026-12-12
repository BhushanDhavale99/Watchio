import { createClient } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY } from '../config/constants.js'
import { parseAuthUrl } from './auth/authUrl.js'

// Captured synchronously BEFORE createClient() starts consuming/cleaning the URL.
export const INITIAL_AUTH_URL =
  typeof window === 'undefined' ? parseAuthUrl() : parseAuthUrl(window.location)

export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').trim()
export const SUPABASE_ANON_KEY = (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
export const isSupabaseConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY)

export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        flowType: 'pkce',
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        storageKey: AUTH_STORAGE_KEY
      }
    })
  : null
