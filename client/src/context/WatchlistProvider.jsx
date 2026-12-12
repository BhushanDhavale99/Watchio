import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { WatchlistContext } from '@/context/watchContext'
import { useAuth } from '@/hooks/useAuth'
import { watchlistService } from '@/services/watchlistService'
import { createStatusStore } from '@/lib/watchlistStore'
import { describeApiError } from '@/lib/apiErrors'

const STATUS_LABEL = { completed: 'Completed', plan_to_watch: 'Plan to Watch' }

export function WatchlistProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const userIdRef = useRef(userId)
  const [version, setVersion] = useState(0)
  const [busy, setBusy] = useState(() => new Set())
  const busyRef = useRef(new Set()) // synchronous in-flight guard (state alone is too slow for rapid clicks)
  const setStatusRef = useRef(null)
  const [store] = useState(() =>
    createStatusStore({
      fetchStatuses: (items) => watchlistService.statuses(items),
      onChange: () => setVersion((v) => v + 1)
    })
  )

  // Fresh, empty cache for every user (and on logout): layout effect runs before child useEffect ensure() calls.
  useLayoutEffect(() => {
    if (userIdRef.current !== userId) {
      userIdRef.current = userId
      busyRef.current = new Set()
      setBusy(new Set())
      store.reset()
    }
  }, [userId, store])

  useEffect(() => () => store.reset(), [store])

  const getStatus = useCallback(
    (uid) => {
      void version
      return store.get(uid) ?? null
    },
    [store, version]
  )

  const ensure = useCallback(
    (items) => {
      if (userId) store.ensure(items)
    },
    [store, userId]
  )

  /** Seeds the shared cache from an authoritative list read. Skips titles with a write in flight. */
  const hydrate = useCallback(
    (entries) => {
      if (!userId || !Array.isArray(entries)) return
      const pairs = entries
        .filter((e) => e?.uid && !busyRef.current.has(e.uid))
        .map((e) => [e.uid, e.status ?? null])
      if (pairs.length) store.setMany(pairs)
    },
    [store, userId]
  )

  const announce = useCallback((item, prev, next) => {
    const id = `watchlist:${item.uid}`
    if (next === null) {
      toast.success('Removed from Watchlist', {
        id,
        description: item.title,
        action: prev
          ? { label: 'Undo', onClick: () => setStatusRef.current?.(item, prev) }
          : undefined
      })
    } else if (prev === null) {
      toast.success(`Added to ${STATUS_LABEL[next]}`, { id, description: item.title })
    } else {
      toast.success(`Moved to ${STATUS_LABEL[next]}`, { id, description: item.title })
    }
  }, [])

  const setStatus = useCallback(
    async (item, next) => {
      const ownerId = userIdRef.current
      if (!ownerId || !item?.uid) return false
      if (next !== null && next !== 'completed' && next !== 'plan_to_watch') return false
      const prev = store.get(item.uid) ?? null
      if (prev === next) return true
      if (busyRef.current.has(item.uid)) return false

      busyRef.current.add(item.uid)
      setBusy(new Set(busyRef.current))
      store.set(item.uid, next) // optimistic; rolled back below if the write fails
      try {
        if (next === null) await watchlistService.remove(item.apiType, item.tmdbId)
        else await watchlistService.upsert(item.apiType, item.tmdbId, next)
        if (userIdRef.current === ownerId) announce(item, prev, next)
        return true
      } catch (err) {
        if (userIdRef.current !== ownerId) return false // another account is active now: never touch its cache
        if (next === null && err?.status === 404) return true // already gone server-side
        store.set(item.uid, prev)
        toast.error('Watchlist update failed', { description: describeApiError(err) })
        return false
      } finally {
        if (userIdRef.current === ownerId) {
          busyRef.current.delete(item.uid)
          setBusy(new Set(busyRef.current))
        }
      }
    },
    [store, announce]
  )

  useEffect(() => {
    setStatusRef.current = setStatus
  }, [setStatus])

  const value = useMemo(
    () => ({ getStatus, ensure, hydrate, setStatus, busy, version }),
    [getStatus, ensure, hydrate, setStatus, busy, version]
  )

  return <WatchlistContext.Provider value={value}>{children}</WatchlistContext.Provider>
}
