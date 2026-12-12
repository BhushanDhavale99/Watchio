import { createClient } from '@supabase/supabase-js'
import { env, isSupabasePublicConfigured, isTmdbConfigured } from '../config/env.js'
import { createUserSupabaseClient } from '../config/supabase.js'
import { createTmdbClient } from '../services/tmdb/apiClient.js'
import { createRecommendationService } from '../services/recommendations.service.js'

async function main() {
  if (!isTmdbConfigured() || !isSupabasePublicConfigured()) {
    console.log('[recommendations-smoke] NOT RUN: TMDB or Supabase env vars are not configured.')
    return
  }

  const [email, password] = process.argv.slice(2)
  if (!email || !password) {
    console.log(
      '[recommendations-smoke] Usage: node server/scripts/recommendations-smoke.js <dev_email> <dev_password>'
    )
    return
  }

  const anon = createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: false, persistSession: false }
  })
  const { data: auth, error } = await anon.auth.signInWithPassword({ email, password })
  if (error || !auth?.session?.access_token) {
    console.warn(`[recommendations-smoke] Sign-in failed: ${error?.message || 'No session'}`)
    return
  }

  const userSupabase = createUserSupabaseClient(auth.session.access_token)
  const rawTmdb = createTmdbClient()
  let tmdbCalls = 0
  const countedTmdb = {
    async get(path, query) {
      tmdbCalls += 1
      return rawTmdb.get(path, query)
    }
  }

  const service = createRecommendationService({ tmdb: countedTmdb })

  try {
    const t0 = performance.now()
    const cold = await service.getRecommendations(userSupabase, auth.user.id, { round: 0 })
    const coldMs = Math.round(performance.now() - t0)
    const coldTmdbCalls = tmdbCalls

    const t1 = performance.now()
    const warm = await service.getRecommendations(userSupabase, auth.user.id, { round: 0 })
    const warmMs = Math.round(performance.now() - t1)

    console.log('[recommendations-smoke] PASS:', {
      mode: cold.data.mode,
      poolSize: cold.data.poolSize,
      coldMs,
      warmMs,
      coldCached: cold.meta.cached,
      warmCached: warm.meta.cached,
      tmdbCallsCold: coldTmdbCalls,
      tmdbCallsWarm: tmdbCalls - coldTmdbCalls,
      picks: cold.data.slots.map((s) => ({
        slot: s.slot,
        title: s.item.title,
        type: s.item.content_type,
        confidence: s.confidence,
        explanation: s.explanation
      }))
    })
  } catch (err) {
    console.warn(`[recommendations-smoke] NOT REACHABLE / FAILED: ${err?.message || err}`)
  }
}

main()
