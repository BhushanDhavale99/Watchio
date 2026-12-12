import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { AuthContext } from '@/context/authContext'
import { useWatchlistCounts } from './useWatchlistCounts'

const { svc } = vi.hoisted(() => ({ svc: { counts: vi.fn() } }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: svc }))

const wrapperFor = (userId) => {
  const Wrapper = ({ children }) => (
    <AuthContext.Provider value={{ user: userId ? { id: userId } : null }}>{children}</AuthContext.Provider>
  )
  return Wrapper
}
const deferred = () => {
  let resolve, reject
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)))
  return { promise, resolve, reject }
}

beforeEach(() => vi.clearAllMocks())
afterEach(() => cleanup())

describe('useWatchlistCounts', () => {
  it('loads exact counts and computes Total = Completed + Plan to Watch', async () => {
    svc.counts.mockResolvedValue({ completed: 7, plan_to_watch: 3, total: 999 })
    const { result } = renderHook(() => useWatchlistCounts(), { wrapper: wrapperFor('u1') })
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.data).toEqual({ completed: 7, planToWatch: 3, total: 10 })
  })

  it('confirms genuine zeros as ready data', async () => {
    svc.counts.mockResolvedValue({ completed: 0, plan_to_watch: 0, total: 0 })
    const { result } = renderHook(() => useWatchlistCounts(), { wrapper: wrapperFor('u1') })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.data).toEqual({ completed: 0, planToWatch: 0, total: 0 })
  })

  it('never turns a failure (or a malformed response) into zeros, and retry recovers', async () => {
    svc.counts.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({ completed: 1, plan_to_watch: 2 })
    const { result } = renderHook(() => useWatchlistCounts(), { wrapper: wrapperFor('u1') })
    await waitFor(() => expect(result.current.status).toBe('error'))
    expect(result.current.data).toBeNull()
    act(() => {
      result.current.reload()
    })
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.data.total).toBe(3)

    svc.counts.mockResolvedValue({ completed: -1, plan_to_watch: 'x' })
    const bad = renderHook(() => useWatchlistCounts(), { wrapper: wrapperFor('u2') })
    await waitFor(() => expect(bad.result.current.status).toBe('error'))
    svc.counts.mockResolvedValue(undefined)
    const empty = renderHook(() => useWatchlistCounts(), { wrapper: wrapperFor('u3') })
    await waitFor(() => expect(empty.result.current.status).toBe('error'))
  })

  it('does not call the API when signed out', async () => {
    const { result } = renderHook(() => useWatchlistCounts(), { wrapper: wrapperFor(null) })
    expect(result.current.status).toBe('idle')
    expect(svc.counts).not.toHaveBeenCalled()
  })

  it('ignores a late response from the previous account after the user changes', async () => {
    const first = deferred()
    svc.counts.mockReturnValueOnce(first.promise)
    svc.counts.mockResolvedValueOnce({ completed: 5, plan_to_watch: 5 })
    let uid = 'user-a'
    const { result, rerender } = renderHook(() => useWatchlistCounts(), {
      wrapper: function Wrapper({ children }) {
        return <AuthContext.Provider value={{ user: { id: uid } }}>{children}</AuthContext.Provider>
      }
    })
    uid = 'user-b'
    rerender()
    await waitFor(() => expect(result.current.data?.total).toBe(10))
    await act(async () => first.resolve({ completed: 99, plan_to_watch: 99 }))
    expect(result.current.data.total).toBe(10)
  })

  it('refreshes silently when the window regains focus and keeps the last good numbers if that refresh fails', async () => {
    svc.counts.mockResolvedValueOnce({ completed: 1, plan_to_watch: 1 })
    const { result } = renderHook(() => useWatchlistCounts(), { wrapper: wrapperFor('u1') })
    await waitFor(() => expect(result.current.status).toBe('ready'))

    svc.counts.mockResolvedValueOnce({ completed: 4, plan_to_watch: 2 })
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(result.current.data.total).toBe(6))
    expect(result.current.status).toBe('ready') // never flashed back to loading

    await act(async () => { await new Promise((r) => setTimeout(r, 2100)) })
    svc.counts.mockRejectedValueOnce(new Error('blip'))
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await waitFor(() => expect(svc.counts).toHaveBeenCalledTimes(3))
    expect(result.current.status).toBe('ready')
    expect(result.current.data.total).toBe(6)
  })
})
