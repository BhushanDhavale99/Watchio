import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { WatchlistProvider } from './WatchlistProvider'
import { useWatchlist } from '@/hooks/useWatchlist'
import { createStatusStore } from '@/lib/watchlistStore'

const { mockService, mockToast } = vi.hoisted(() => ({
  mockService: { statuses: vi.fn(), upsert: vi.fn(), remove: vi.fn(), list: vi.fn(), counts: vi.fn() },
  mockToast: { error: vi.fn(), info: vi.fn(), success: vi.fn() }
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: mockService }))

const MATRIX = { uid: 'movie:603', apiType: 'movie', tmdbId: 603, title: 'The Matrix' }
const DUNE = { uid: 'movie:438631', apiType: 'movie', tmdbId: 438631, title: 'Dune' }

let api
function Probe() {
  api = useWatchlist()
  return (
    <div>
      <span data-testid="matrix">{String(api.getStatus(MATRIX.uid))}</span>
      <span data-testid="dune">{String(api.getStatus(DUNE.uid))}</span>
      <span data-testid="busy">{[...api.busy].join(',')}</span>
    </div>
  )
}

function tree(userId) {
  return (
    <AuthContext.Provider value={{ user: userId ? { id: userId } : null }}>
      <MemoryRouter>
        <WatchlistProvider>
          <Probe />
        </WatchlistProvider>
      </MemoryRouter>
    </AuthContext.Provider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockService.statuses.mockResolvedValue({})
  mockService.upsert.mockResolvedValue({ ok: true })
  mockService.remove.mockResolvedValue({ ok: true })
})
afterEach(() => cleanup())

describe('status store setMany', () => {
  it('seeds many statuses with a single change notification and drops queued lookups', () => {
    const onChange = vi.fn()
    const store = createStatusStore({ fetchStatuses: vi.fn(), onChange })
    store.ensure([{ uid: 'movie:1', apiType: 'movie', tmdbId: 1 }])
    store.setMany([
      ['movie:1', 'completed'],
      ['tv:2', 'plan_to_watch']
    ])
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(store.get('movie:1')).toBe('completed')
    expect(store.get('tv:2')).toBe('plan_to_watch')
    store.reset()
  })
})

describe('WatchlistProvider (Phase 6 hardening)', () => {
  it('hydrates from an authoritative list but never overwrites a title with a write in flight', async () => {
    render(tree('user-1'))
    let release
    mockService.upsert.mockReturnValueOnce(new Promise((r) => (release = r)))

    act(() => {
      void api.setStatus(MATRIX, 'completed')
    })
    await waitFor(() => expect(screen.getByTestId('busy').textContent).toBe(MATRIX.uid))

    act(() => {
      api.hydrate([
        { uid: MATRIX.uid, status: 'plan_to_watch' }, // stale: must be ignored while busy
        { uid: DUNE.uid, status: 'completed' }
      ])
    })
    expect(screen.getByTestId('matrix').textContent).toBe('completed')
    expect(screen.getByTestId('dune').textContent).toBe('completed')

    await act(async () => release({ ok: true }))
    await waitFor(() => expect(screen.getByTestId('busy').textContent).toBe(''))
    expect(screen.getByTestId('matrix').textContent).toBe('completed')
  })

  it('blocks rapid conflicting clicks synchronously: exactly one write is sent', async () => {
    render(tree('user-1'))
    let release
    mockService.upsert.mockReturnValueOnce(new Promise((r) => (release = r)))

    let results
    await act(async () => {
      results = [
        api.setStatus(MATRIX, 'completed'),
        api.setStatus(MATRIX, 'plan_to_watch'),
        api.setStatus(MATRIX, null)
      ]
      await Promise.resolve()
    })
    expect(mockService.upsert).toHaveBeenCalledTimes(1)
    expect(mockService.remove).not.toHaveBeenCalled()
    expect(await results[1]).toBe(false)
    expect(await results[2]).toBe(false)

    await act(async () => release({ ok: true }))
    expect(await results[0]).toBe(true)
    expect(screen.getByTestId('matrix').textContent).toBe('completed')
  })

  it('rejects invalid statuses without touching the service or the cache', async () => {
    render(tree('user-1'))
    let ok
    await act(async () => {
      ok = await api.setStatus(MATRIX, 'dropped')
    })
    expect(ok).toBe(false)
    expect(mockService.upsert).not.toHaveBeenCalled()
    expect(screen.getByTestId('matrix').textContent).toBe('null')
  })

  it('does nothing when logged out', async () => {
    render(tree(null))
    let ok
    await act(async () => {
      ok = await api.setStatus(MATRIX, 'completed')
    })
    expect(ok).toBe(false)
    expect(mockService.upsert).not.toHaveBeenCalled()
  })

  it('announces add / move / remove with success toasts and Undo restores the previous status', async () => {
    render(tree('user-1'))
    await act(async () => {
      await api.setStatus(MATRIX, 'plan_to_watch')
    })
    expect(mockToast.success).toHaveBeenLastCalledWith('Added to Plan to Watch', expect.objectContaining({ description: 'The Matrix' }))

    await act(async () => {
      await api.setStatus(MATRIX, 'completed')
    })
    expect(mockToast.success).toHaveBeenLastCalledWith('Moved to Completed', expect.anything())

    await act(async () => {
      await api.setStatus(MATRIX, null)
    })
    const [msg, opts] = mockToast.success.mock.calls.at(-1)
    expect(msg).toBe('Removed from Watchlist')
    expect(screen.getByTestId('matrix').textContent).toBe('null')

    await act(async () => {
      await opts.action.onClick()
    })
    expect(mockService.upsert).toHaveBeenLastCalledWith('movie', 603, 'completed')
    expect(screen.getByTestId('matrix').textContent).toBe('completed')
  })

  it('never shows success when the write fails and rolls back', async () => {
    render(tree('user-1'))
    mockService.upsert.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 500 }))
    await act(async () => {
      await api.setStatus(MATRIX, 'completed')
    })
    expect(mockToast.success).not.toHaveBeenCalled()
    expect(mockToast.error).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('matrix').textContent).toBe('null')
    expect(screen.getByTestId('busy').textContent).toBe('')
  })

  it("a failed write from the previous account can never leak into the next account's cache", async () => {
    const view = render(tree('user-a'))
    let reject
    mockService.upsert.mockReturnValueOnce(new Promise((_r, rej) => (reject = rej)))
    act(() => {
      void api.setStatus(MATRIX, 'completed')
    })
    await waitFor(() => expect(screen.getByTestId('matrix').textContent).toBe('completed'))

    mockService.statuses.mockResolvedValue({ [MATRIX.uid]: 'plan_to_watch' })
    view.rerender(tree('user-b'))
    await waitFor(() => expect(screen.getByTestId('matrix').textContent).toBe('null'))
    act(() => api.ensure([MATRIX]))
    await waitFor(() => expect(screen.getByTestId('matrix').textContent).toBe('plan_to_watch'))

    await act(async () => reject(Object.assign(new Error('late'), { status: 500 })))
    expect(screen.getByTestId('matrix').textContent).toBe('plan_to_watch')
    expect(mockToast.error).not.toHaveBeenCalled()
    expect(screen.getByTestId('busy').textContent).toBe('')
  })

  it('clears every cached status on logout', async () => {
    mockService.statuses.mockResolvedValue({ [MATRIX.uid]: 'completed' })
    const view = render(tree('user-1'))
    act(() => api.ensure([MATRIX]))
    await waitFor(() => expect(screen.getByTestId('matrix').textContent).toBe('completed'))
    view.rerender(tree(null))
    await waitFor(() => expect(screen.getByTestId('matrix').textContent).toBe('null'))
  })

  it('never lets a late in-flight ensure() response overwrite a newer user status mutation', async () => {
    let resolveStatuses
    mockService.statuses.mockReturnValueOnce(new Promise((r) => (resolveStatuses = r)))
    render(tree('user-1'))

    act(() => api.ensure([MATRIX]))
    // Advance past the 25ms flush delay so fetchStatuses is actively in flight
    await new Promise((r) => setTimeout(r, 40))
    expect(mockService.statuses).toHaveBeenCalledTimes(1)

    await act(async () => {
      await api.setStatus(MATRIX, 'plan_to_watch')
    })
    expect(screen.getByTestId('matrix').textContent).toBe('plan_to_watch')

    // Late stale statuses payload arrives returning nothing for MATRIX
    await act(async () => resolveStatuses({}))
    expect(screen.getByTestId('matrix').textContent).toBe('plan_to_watch')
  })
})
