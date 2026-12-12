import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const currentFilePath = fileURLToPath(import.meta.url)
const rootEnvPath = path.resolve(path.dirname(currentFilePath), '../../.env')
dotenv.config({ path: rootEnvPath })

function toPositiveNumber(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

function toNonNegativeInt(raw, fallback) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return fallback
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 ? n : fallback
}

function parseClientOrigins(raw) {
  const parts = String(raw || 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  return parts.length > 0 ? Array.from(new Set(parts)) : ['http://localhost:5173']
}

const CLIENT_ORIGINS = parseClientOrigins(process.env.CLIENT_URL)

/**
 * Centralized server environment loader.
 * Keeps secret Supabase service role keys and TMDB Bearer tokens strictly inside server runtime.
 */
export const env = {
  PORT: Number(process.env.PORT) || 5000,
  NODE_ENV: process.env.NODE_ENV || 'development',
  CLIENT_URL: CLIENT_ORIGINS[0],
  CLIENT_ORIGINS,
  IS_PROD: process.env.NODE_ENV === 'production',
  SUPABASE_URL: (process.env.SUPABASE_URL || '').trim(),
  SUPABASE_ANON_KEY: (process.env.SUPABASE_ANON_KEY || '').trim(),
  SUPABASE_SERVICE_ROLE_KEY: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  INTERNAL_SYNC_SECRET: (process.env.WATCHIO_INTERNAL_SYNC_SECRET || '').trim(),
  // Support TMDB_API_READ_ACCESS_TOKEN (canonical) with graceful fallback to earlier TMDB_READ_ACCESS_TOKEN
  TMDB_API_READ_ACCESS_TOKEN: (
    process.env.TMDB_API_READ_ACCESS_TOKEN ||
    process.env.TMDB_READ_ACCESS_TOKEN ||
    ''
  ).trim(),
  TMDB_API_BASE_URL: (
    process.env.TMDB_API_BASE_URL ||
    process.env.TMDB_BASE_URL ||
    'https://api.themoviedb.org/3'
  )
    .trim()
    .replace(/\/+$/, ''),
  TMDB_IMAGE_BASE_URL: (process.env.TMDB_IMAGE_BASE_URL || 'https://image.tmdb.org/t/p')
    .trim()
    .replace(/\/+$/, ''),
  TMDB_TIMEOUT_MS: toPositiveNumber(process.env.TMDB_TIMEOUT_MS, 8000),
  TMDB_MAX_RETRIES: toNonNegativeInt(process.env.TMDB_MAX_RETRIES, 3),
  TMDB_CACHE_TTL_MOVIE_HOURS: toPositiveNumber(process.env.TMDB_CACHE_TTL_MOVIE_HOURS, 168),
  TMDB_CACHE_TTL_TV_AIRING_HOURS: toPositiveNumber(process.env.TMDB_CACHE_TTL_TV_AIRING_HOURS, 24),
  TMDB_CACHE_TTL_TV_ENDED_HOURS: toPositiveNumber(process.env.TMDB_CACHE_TTL_TV_ENDED_HOURS, 336),
  // Optional OMDb API configuration (server-only)
  OMDB_API_KEY: (process.env.OMDB_API_KEY || '').trim(),
  OMDB_BASE_URL: (process.env.OMDB_BASE_URL || 'https://www.omdbapi.com/')
    .trim()
    .replace(/\/+$/, ''),
  OMDB_TIMEOUT_MS: toPositiveNumber(process.env.OMDB_TIMEOUT_MS, 5000)
}

export function isSupabasePublicConfigured() {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY)
}

export function isSupabaseAdminConfigured() {
  return Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY)
}

export function isTmdbConfigured() {
  return Boolean(env.TMDB_API_READ_ACCESS_TOKEN)
}
