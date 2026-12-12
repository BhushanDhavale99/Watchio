import { useCallback, useEffect, useRef, useState } from 'react'
import { isAbortError } from '@/hooks/useAsyncData'

const INITIAL = {
  items: [],
  page: 0,
  totalPages: 0,
  totalResults: 0,
  status: 'idle',
  error: null,
  loadingMore: false,
  loadMoreError: null
}

function getItemKey(it, fallbackIdx) {
  if (it?.uid) return it.uid
  if (it?.content_type && it?.tmdb_id != null) return `${it.content_type}:${it.tmdb_id}`
  return it?.id ?? fallbackIdx
}

/**
 * Paginated "Load more" results with race protection.
 * - `fetchPage(page, signal)` -> { data: Item[], pagination: { page, totalPages, totalResults } }
 * - Changing `key` aborts in-flight work, resets to page 1, and ignores any late response.
 * - `hasMore` is derived from pagination.totalPages (never items.length).
 */
export function useBrowseResults(fetchPage, key, { enabled = true } = {}) {
  const [state, setState] = useState(INITIAL)
  const [reloadToken, setReloadToken] = useState(0)
  const fetchRef = useRef(fetchPage)
  const seqRef = useRef(0)
  const controllerRef = useRef(null)
  const stateRef = useRef(state)
  const loadingMoreRef = useRef(false)

  useEffect(() => {
    fetchRef.current = fetchPage
  })
  useEffect(() => {
    stateRef.current = state
  }, [state])

  useEffect(() => {
    seqRef.current += 1
    const mySeq = seqRef.current
    loadingMoreRef.current = false
    controllerRef.current?.abort()

    if (!enabled) {
      setState(INITIAL)
      return undefined
    }

    const controller = new AbortController()
    controllerRef.current = controller
    setState({ ...INITIAL, status: 'loading' })

    Promise.resolve()
      .then(() => fetchRef.current(1, controller.signal))
      .then((res) => {
        if (mySeq !== seqRef.current) return
        const seen = new Set()
        const items = (res.data || []).filter((it, idx) => {
          const k = getItemKey(it, idx)
          return seen.has(k) ? false : (seen.add(k), true)
        })
        setState({
          ...INITIAL,
          items,
          status: 'success',
          page: res.pagination?.page || 1,
          totalPages: res.pagination?.totalPages || 0,
          totalResults: res.pagination?.totalResults || 0
        })
      })
      .catch((error) => {
        if (mySeq !== seqRef.current || isAbortError(error)) return
        setState({ ...INITIAL, status: 'error', error })
      })

    return () => {
      controller.abort()
    }
  }, [key, enabled, reloadToken])

  const loadMore = useCallback(() => {
    const s = stateRef.current
    if (loadingMoreRef.current || s.status !== 'success' || s.page >= s.totalPages) return
    loadingMoreRef.current = true
    const mySeq = seqRef.current
    const controller = new AbortController()
    controllerRef.current = controller
    setState((prev) => ({ ...prev, loadingMore: true, loadMoreError: null }))

    Promise.resolve()
      .then(() => fetchRef.current(s.page + 1, controller.signal))
      .then((res) => {
        if (mySeq !== seqRef.current) return
        loadingMoreRef.current = false
        setState((prev) => {
          const seen = new Set(prev.items.map((it, idx) => getItemKey(it, idx)))
          const fresh = (res.data || []).filter((it, idx) => {
            const k = getItemKey(it, `next-${idx}`)
            return seen.has(k) ? false : (seen.add(k), true)
          })
          return {
            ...prev,
            items: [...prev.items, ...fresh],
            loadingMore: false,
            page: res.pagination?.page || prev.page + 1,
            totalPages: res.pagination?.totalPages ?? prev.totalPages
          }
        })
      })
      .catch((error) => {
        if (mySeq !== seqRef.current) return
        loadingMoreRef.current = false
        if (isAbortError(error)) return
        setState((prev) => ({ ...prev, loadingMore: false, loadMoreError: error }))
      })
  }, [])

  const retry = useCallback(() => setReloadToken((n) => n + 1), [])
  return {
    ...state,
    isLoading: state.status === 'loading',
    hasMore: state.status === 'success' && state.page < state.totalPages,
    loadMore,
    retry
  }
}
