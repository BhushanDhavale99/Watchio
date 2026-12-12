import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { TopPicksContext } from '@/context/topPicksContext'
import { useAuth } from '@/hooks/useAuth'
import { topPicksService } from '@/services/topPicksService'
import { mapApiItemToMedia } from '@/lib/mediaMapper'
import { describeApiError } from '@/lib/apiErrors'

function mapTopPickRow(row) {
  const mapped = mapApiItemToMedia({ ...(row?.content || {}), content_id: row?.content_id })
  return {
    ...mapped,
    rank: Number(row.rank),
    pickId: row.id
  }
}

function normalizeTopPicksList(rows) {
  return (Array.isArray(rows) ? rows : [])
    .filter((row) => row?.content && row?.content_id)
    .map(mapTopPickRow)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 3)
}

function describeTopPickError(err) {
  const code = err?.code || err?.payload?.error || ''
  switch (code) {
    case 'DuplicatePick':
      return 'This title is already in your Top 3.'
    case 'TopPicksFull':
      return 'Your Top 3 is full. Replace or remove a pick first.'
    case 'TopPicksStale':
      return 'Your Top 3 changed elsewhere. Refresh and try again.'
    case 'TopPickNotFound':
      return 'No Top Pick exists at that position.'
    default:
      return describeApiError(err)
  }
}

/**
 * Shared single-source-of-truth provider for the signed-in user's combined Top 3 Picks.
 */
export function TopPicksProvider({ children }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const userIdRef = useRef(userId)

  const [picks, setPicks] = useState([])
  const [status, setStatus] = useState('idle') // 'idle' | 'loading' | 'ready' | 'error'
  const [error, setError] = useState('')
  const [mutationError, setMutationError] = useState('')
  const [pendingKey, setPendingKey] = useState(null)

  const picksRef = useRef(picks)
  const statusRef = useRef(status)
  const busyRef = useRef(false)
  const epochRef = useRef(0)
  const abortRef = useRef(null)

  picksRef.current = picks
  statusRef.current = status

  // Clear state synchronously when switching users or signing out.
  useLayoutEffect(() => {
    if (userIdRef.current !== userId) {
      userIdRef.current = userId
      epochRef.current += 1
      abortRef.current?.abort()
      abortRef.current = null
      busyRef.current = false
      picksRef.current = []
      statusRef.current = 'idle'
      setPicks([])
      setStatus('idle')
      setError('')
      setMutationError('')
      setPendingKey(null)
    }
  }, [userId])

  useEffect(() => () => abortRef.current?.abort(), [])

  const fetchPicks = useCallback(async ({ force = false } = {}) => {
    const ownerId = userIdRef.current
    if (!ownerId) return
    if (!force && statusRef.current === 'ready') return

    abortRef.current?.abort()
    const controller = new AbortController()
    abortRef.current = controller
    const reqEpoch = epochRef.current

    // Background refresh of an already-loaded list keeps showing the list (no skeleton flash).
    if (!(force && statusRef.current === 'ready')) {
      statusRef.current = 'loading'
      setStatus('loading')
    }
    setError('')

    try {
      const rows = await topPicksService.list(controller.signal)
      if (controller.signal.aborted || userIdRef.current !== ownerId) return
      // Never let a stale fetch overwrite a newer completed/in-flight mutation result.
      if (epochRef.current !== reqEpoch) return

      const normalized = normalizeTopPicksList(rows)
      picksRef.current = normalized
      setPicks(normalized)
      setStatus('ready')
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError') return
      if (userIdRef.current !== ownerId || epochRef.current !== reqEpoch) return
      const msg = describeTopPickError(err)
      setError(msg)
      setStatus('error')
    }
  }, [])

  useEffect(() => {
    if (userId && statusRef.current === 'idle') {
      fetchPicks()
    }
  }, [userId, fetchPicks])

  const refresh = useCallback(() => fetchPicks({ force: true }), [fetchPicks])
  const clearMutationError = useCallback(() => setMutationError(''), [])

  const add = useCallback(async (item) => {
    const ownerId = userIdRef.current
    if (!ownerId || !item?.apiType || !item?.tmdbId) return false
    if (busyRef.current) return false

    busyRef.current = true
    epochRef.current += 1
    setPendingKey('add')
    setMutationError('')

    try {
      const rows = await topPicksService.add({ apiType: item.apiType, tmdbId: item.tmdbId })
      if (userIdRef.current !== ownerId) return false
      const normalized = normalizeTopPicksList(rows)
      picksRef.current = normalized
      setPicks(normalized)
      setStatus('ready')
      toast.success('Added to Top 3 Picks', { description: item.title })
      return true
    } catch (err) {
      if (userIdRef.current !== ownerId) return false
      const msg = describeTopPickError(err)
      setMutationError(msg)
      toast.error(msg)
      return false
    } finally {
      // Only release the guard if the same account is still active; otherwise a late
      // response from a previous account would unlock the new account's in-flight mutation.
      if (userIdRef.current === ownerId) {
        busyRef.current = false
        setPendingKey(null)
      }
    }
  }, [])

  const replace = useCallback(async (rank, item) => {
    const ownerId = userIdRef.current
    if (!ownerId || !item?.apiType || !item?.tmdbId) return false
    if (busyRef.current) return false

    busyRef.current = true
    epochRef.current += 1
    setPendingKey(`replace:${rank}`)
    setMutationError('')

    try {
      const rows = await topPicksService.replace(rank, {
        apiType: item.apiType,
        tmdbId: item.tmdbId
      })
      if (userIdRef.current !== ownerId) return false
      const normalized = normalizeTopPicksList(rows)
      picksRef.current = normalized
      setPicks(normalized)
      setStatus('ready')
      toast.success(`Updated #${rank} Pick`, { description: item.title })
      return true
    } catch (err) {
      if (userIdRef.current !== ownerId) return false
      const msg = describeTopPickError(err)
      setMutationError(msg)
      toast.error(msg)
      return false
    } finally {
      // Only release the guard if the same account is still active; otherwise a late
      // response from a previous account would unlock the new account's in-flight mutation.
      if (userIdRef.current === ownerId) {
        busyRef.current = false
        setPendingKey(null)
      }
    }
  }, [])

  const remove = useCallback(async (rank) => {
    const ownerId = userIdRef.current
    if (!ownerId) return false
    if (busyRef.current) return false

    const target = picksRef.current.find((p) => p.rank === rank)
    busyRef.current = true
    epochRef.current += 1
    setPendingKey(`remove:${rank}`)
    setMutationError('')

    try {
      const rows = await topPicksService.remove(rank)
      if (userIdRef.current !== ownerId) return false
      const normalized = normalizeTopPicksList(rows)
      picksRef.current = normalized
      setPicks(normalized)
      setStatus('ready')
      toast.success('Removed from Top 3 Picks', {
        description: target?.title
      })
      return true
    } catch (err) {
      if (userIdRef.current !== ownerId) return false
      const msg = describeTopPickError(err)
      setMutationError(msg)
      toast.error(msg)
      return false
    } finally {
      // Only release the guard if the same account is still active; otherwise a late
      // response from a previous account would unlock the new account's in-flight mutation.
      if (userIdRef.current === ownerId) {
        busyRef.current = false
        setPendingKey(null)
      }
    }
  }, [])

  const move = useCallback(async (rank, direction) => {
    const ownerId = userIdRef.current
    if (!ownerId) return false
    if (busyRef.current) return false

    const current = picksRef.current
    const fromIdx = current.findIndex((p) => p.rank === rank)
    const toIdx = fromIdx + direction
    if (fromIdx < 0 || toIdx < 0 || toIdx >= current.length) return false

    busyRef.current = true
    epochRef.current += 1
    setPendingKey(`move:${rank}`)
    setMutationError('')

    const swapped = [...current]
    const temp = swapped[fromIdx]
    swapped[fromIdx] = swapped[toIdx]
    swapped[toIdx] = temp
    const optimistic = swapped.map((p, idx) => ({ ...p, rank: idx + 1 }))
    const contentIds = optimistic.map((p) => p.contentId)

    picksRef.current = optimistic
    setPicks(optimistic)

    try {
      const rows = await topPicksService.reorder(contentIds)
      if (userIdRef.current !== ownerId) return false
      const normalized = normalizeTopPicksList(rows)
      picksRef.current = normalized
      setPicks(normalized)
      setStatus('ready')
      toast.success('Top 3 order updated')
      return true
    } catch (err) {
      if (userIdRef.current !== ownerId) return false
      // Roll back optimistic swap, then re-fetch authoritative server state.
      picksRef.current = current
      setPicks(current)
      const msg = describeTopPickError(err)
      setMutationError(msg)
      toast.error(msg)
      // Keep the in-flight guard held during the authoritative re-fetch (released in `finally`).
      await fetchPicks({ force: true })
      return false
    } finally {
      // Only release the guard if the same account is still active; otherwise a late
      // response from a previous account would unlock the new account's in-flight mutation.
      if (userIdRef.current === ownerId) {
        busyRef.current = false
        setPendingKey(null)
      }
    }
  }, [fetchPicks])

  const pickedUids = useMemo(() => new Set(picks.map((p) => p.uid)), [picks])
  const isPicked = useCallback((uid) => Boolean(uid && pickedUids.has(uid)), [pickedUids])

  const value = useMemo(
    () => ({
      picks,
      status,
      error,
      mutationError,
      pendingKey,
      count: picks.length,
      isFull: picks.length >= 3,
      isPicked,
      refresh,
      clearMutationError,
      add,
      replace,
      remove,
      move
    }),
    [picks, status, error, mutationError, pendingKey, isPicked, refresh, clearMutationError, add, replace, remove, move]
  )

  return <TopPicksContext.Provider value={value}>{children}</TopPicksContext.Provider>
}
