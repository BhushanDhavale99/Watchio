import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { watchlistService } from '@/services/watchlistService'

const isCount = (n) => Number.isInteger(n) && n >= 0

/**
 * Exact per-status watchlist counts for the signed-in user (one cheap COUNT request, no metadata).
 * status: idle | loading | ready | error. `data` is only ever set from a successful response, so a
 * zero means "the database confirmed zero", never "the request failed".
 * Re-checks silently when the tab regains focus so the numbers never go stale; a failed silent
 * refresh keeps the last good numbers.
 */
export function useWatchlistCounts() {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const [state, setState] = useState({ status: 'idle', data: null, error: null })
  const requestRef = useRef(0)
  const lastRefreshRef = useRef(0)

  const load = useCallback(
    async ({ silent = false } = {}) => {
      if (!userId) return
      const id = (requestRef.current += 1)
      if (!silent) setState({ status: 'loading', data: null, error: null })
      try {
        const raw = await watchlistService.counts()
        if (id !== requestRef.current) return
        if (!isCount(raw?.completed) || !isCount(raw?.plan_to_watch)) {
          throw new Error('Unexpected watchlist response.')
        }
        setState({
          status: 'ready',
          error: null,
          data: { completed: raw.completed, planToWatch: raw.plan_to_watch, total: raw.completed + raw.plan_to_watch }
        })
      } catch (error) {
        if (id !== requestRef.current || silent) return
        setState({ status: 'error', data: null, error })
      }
    },
    [userId]
  )

  useEffect(() => {
    if (!userId) {
      requestRef.current += 1
      setState({ status: 'idle', data: null, error: null })
      return undefined
    }
    load()
    return () => {
      requestRef.current += 1 // invalidates any in-flight response (unmount or user change)
    }
  }, [userId, load])

  useEffect(() => {
    if (!userId) return undefined
    const refresh = () => {
      if (document.visibilityState === 'hidden') return
      const now = Date.now()
      if (now - lastRefreshRef.current < 2000) return
      lastRefreshRef.current = now
      load({ silent: true })
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    return () => {
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
    }
  }, [userId, load])

  const reload = useCallback(() => {
    void load()
  }, [load])
  return { ...state, reload }
}
