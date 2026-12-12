import { StrictMode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { useAsyncData } from './useAsyncData'
import { useBrowseResults } from './useBrowseResults'
import { useInViewOnce } from './useInViewOnce'

afterEach(() => {
  cleanup()
})

describe('useAsyncData', () => {
  it('loads data, handles StrictMode double-mount cleanly, and ignores stale responses on key change', async () => {
    let resolveFirst
    const fetcher = vi.fn((signal) => {
      if (fetcher.mock.calls.length <= 2) {
        return new Promise((resolve) => {
          resolveFirst = resolve
        })
      }
      expect(signal).toBeInstanceOf(AbortSignal)
      return Promise.resolve({ value: 'fresh' })
    })

    const { result, rerender } = renderHook(
      ({ k }) => useAsyncData(fetcher, k),
      { initialProps: { k: 'key-1' }, wrapper: StrictMode }
    )

    expect(result.current.isLoading).toBe(true)

    rerender({ k: 'key-2' })
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.data).toEqual({ value: 'fresh' })

    // Late resolution for aborted key-1 must NOT overwrite key-2's data
    await act(async () => {
      resolveFirst?.({ value: 'stale' })
    })
    expect(result.current.data).toEqual({ value: 'fresh' })
  })

  it('supports enabled:false, error status, and reload()', async () => {
    const fetcher = vi
      .fn()
      .mockRejectedValueOnce(new Error('Boom'))
      .mockResolvedValueOnce({ ok: true })

    const { result, rerender } = renderHook(
      ({ enabled }) => useAsyncData(fetcher, 'k', { enabled }),
      { initialProps: { enabled: false } }
    )
    expect(result.current.status).toBe('idle')
    expect(fetcher).not.toHaveBeenCalled()

    rerender({ enabled: true })
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.error.message).toBe('Boom')

    act(() => result.current.reload())
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.data).toEqual({ ok: true })
  })
})

describe('useBrowseResults', () => {
  it('derives hasMore from totalPages, deduplicates loadMore, and ignores double loadMore clicks', async () => {
    let resolvePage2
    const fetchPage = vi.fn((page) => {
      if (page === 1) {
        return Promise.resolve({
          data: [
            { uid: 'movie:1', title: 'One' },
            { uid: 'movie:1', title: 'DupOne' }
          ],
          pagination: { page: 1, totalPages: 3, totalResults: 45 }
        })
      }
      return new Promise((resolve) => {
        resolvePage2 = resolve
      })
    })

    const { result } = renderHook(() => useBrowseResults(fetchPage, 'browse:1'))
    await waitFor(() => expect(result.current.status).toBe('success'))

    expect(result.current.items).toHaveLength(1)
    expect(result.current.hasMore).toBe(true)

    act(() => {
      result.current.loadMore()
      result.current.loadMore()
    })
    await waitFor(() => expect(fetchPage).toHaveBeenCalledTimes(2))
    expect(result.current.loadingMore).toBe(true)

    await act(async () => {
      resolvePage2({
        data: [
          { uid: 'movie:1', title: 'Overlap' },
          { uid: 'movie:2', title: 'Two' }
        ],
        pagination: { page: 2, totalPages: 2, totalResults: 45 }
      })
    })

    expect(result.current.loadingMore).toBe(false)
    expect(result.current.items.map((i) => i.uid)).toEqual(['movie:1', 'movie:2'])
    expect(result.current.hasMore).toBe(false)
  })

  it('ignores stale loadMore resolution when key changes and recovers via loadMore retry & initial retry', async () => {
    let resolveStalePage2
    const fetchPage = vi.fn((page) => {
      if (fetchPage.mock.calls.length === 1) {
        return Promise.resolve({
          data: [{ uid: 'movie:1', title: 'Key1' }],
          pagination: { page: 1, totalPages: 3, totalResults: 30 }
        })
      }
      if (page === 2 && fetchPage.mock.calls.length === 2) {
        return new Promise((resolve) => {
          resolveStalePage2 = resolve
        })
      }
      if (fetchPage.mock.calls.length === 3) {
        return Promise.reject(new Error('key2 initial failed'))
      }
      return Promise.resolve({
        data: [{ uid: 'tv:9', title: 'Key2 Fixed' }],
        pagination: { page: 1, totalPages: 1, totalResults: 1 }
      })
    })

    const { result, rerender } = renderHook(({ key }) => useBrowseResults(fetchPage, key), {
      initialProps: { key: 'k1' }
    })
    await waitFor(() => expect(result.current.status).toBe('success'))

    act(() => result.current.loadMore())
    rerender({ key: 'k2' })
    await waitFor(() => expect(result.current.status).toBe('error'))

    await act(async () => {
      resolveStalePage2({
        data: [{ uid: 'movie:stale', title: 'Stale' }],
        pagination: { page: 2, totalPages: 3 }
      })
    })
    expect(result.current.items).toEqual([])
    expect(result.current.status).toBe('error')

    act(() => result.current.retry())
    await waitFor(() => expect(result.current.status).toBe('success'))
    expect(result.current.items.map((i) => i.uid)).toEqual(['tv:9'])
  })

  it('retains items and surfaces loadMoreError on loadMore failure', async () => {
    const fetchPage = vi
      .fn()
      .mockResolvedValueOnce({
        data: [{ uid: 'movie:1', title: 'First' }],
        pagination: { page: 1, totalPages: 2, totalResults: 2 }
      })
      .mockRejectedValueOnce(new Error('Temporary upstream'))
      .mockResolvedValueOnce({
        data: [{ uid: 'movie:2', title: 'Second' }],
        pagination: { page: 2, totalPages: 2, totalResults: 2 }
      })

    const { result } = renderHook(() => useBrowseResults(fetchPage, 'k-loadmore-err'))
    await waitFor(() => expect(result.current.status).toBe('success'))

    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.loadMoreError).toBeTruthy())
    expect(result.current.items).toHaveLength(1)

    act(() => result.current.loadMore())
    await waitFor(() => expect(result.current.items).toHaveLength(2))
    expect(result.current.loadMoreError).toBeNull()
  })
})

describe('useInViewOnce', () => {
  it('defaults to 700px prefetch rootMargin, disconnects after first intersection, and falls back when IntersectionObserver throws or is missing', () => {
    const prev = globalThis.IntersectionObserver
    try {
      let capturedMargin = null
      let capturedCb = null
      const disconnect = vi.fn()
      globalThis.IntersectionObserver = class {
        constructor(cb, opts) {
          capturedCb = cb
          capturedMargin = opts.rootMargin
        }
        observe() {}
        disconnect = disconnect
      }

      const target = document.createElement('div')
      const { result, rerender } = renderHook(() => {
        const [ref, seen] = useInViewOnce()
        ref.current = target
        return seen
      })
      expect(capturedMargin).toBe('700px')
      expect(result.current).toBe(false)

      act(() => capturedCb([{ isIntersecting: true }]))
      rerender()
      expect(result.current).toBe(true)
      expect(disconnect).toHaveBeenCalled()

      globalThis.IntersectionObserver = undefined
      const fallback = renderHook(() => useInViewOnce())
      expect(fallback.result.current[1]).toBe(true)
    } finally {
      globalThis.IntersectionObserver = prev
    }
  })
})
