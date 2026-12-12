import { useCallback, useEffect, useRef, useState } from 'react'

export const isAbortError = (err) => err?.name === 'AbortError' || err?.code === 20

/**
 * Single-shot async loader with abort + stale-response protection.
 * `fetcher(signal)` must return a promise. Reload by changing `key` or calling `reload()`.
 */
export function useAsyncData(fetcher, key, { enabled = true } = {}) {
  const [state, setState] = useState({ status: enabled ? 'loading' : 'idle', data: null, error: null })
  const [reloadToken, setReloadToken] = useState(0)
  const fetcherRef = useRef(fetcher)

  useEffect(() => {
    fetcherRef.current = fetcher
  })

  useEffect(() => {
    if (!enabled) {
      setState({ status: 'idle', data: null, error: null })
      return undefined
    }
    const controller = new AbortController()
    let active = true
    setState({ status: 'loading', data: null, error: null })

    Promise.resolve()
      .then(() => fetcherRef.current(controller.signal))
      .then((data) => {
        if (active) setState({ status: 'success', data, error: null })
      })
      .catch((error) => {
        if (!active || isAbortError(error)) return
        setState({ status: 'error', data: null, error })
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [key, enabled, reloadToken])

  const reload = useCallback(() => setReloadToken((n) => n + 1), [])
  return { ...state, isLoading: state.status === 'loading', reload }
}
