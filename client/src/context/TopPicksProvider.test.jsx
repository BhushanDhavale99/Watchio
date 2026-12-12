import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { AuthContext } from '@/context/authContext'
import { TopPicksProvider } from '@/context/TopPicksProvider'
import { useTopPicks } from '@/hooks/useTopPicks'

const { mockService, mockToast } = vi.hoisted(() => ({
  mockService: {
    list: vi.fn(),
    add: vi.fn(),
    replace: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn()
  },
  mockToast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn()
  }
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('@/services/topPicksService', () => ({ topPicksService: mockService }))

const ROW_1 = {
  id: 'pk-1',
  user_id: 'u1',
  content_id: 'c-m1',
  rank: 1,
  content: { id: 'c-m1', tmdb_id: 603, content_type: 'movie', title: 'The Matrix', release_date: '1999-03-31', tmdb_rating: 8.2 }
}
const ROW_2 = {
  id: 'pk-2',
  user_id: 'u1',
  content_id: 'c-tv1',
  rank: 2,
  content: { id: 'c-tv1', tmdb_id: 1396, content_type: 'tv', title: 'Breaking Bad', release_date: '2008-01-20', tmdb_rating: 8.9 }
}
const ROW_3 = {
  id: 'pk-3',
  user_id: 'u1',
  content_id: 'c-m2',
  rank: 3,
  content: { id: 'c-m2', tmdb_id: 27205, content_type: 'movie', title: 'Inception', release_date: '2010-07-16', tmdb_rating: 8.4 }
}

function Probe({ onReady }) {
  const ctx = useTopPicks()
  onReady(ctx)
  return (
    <div>
      <span data-testid="status">{ctx.status}</span>
      <span data-testid="titles">{ctx.picks.map((p) => `${p.rank}:${p.title}`).join('|')}</span>
      <span data-testid="error">{ctx.mutationError}</span>
    </div>
  )
}

function renderWithAuth(userId = 'u1', onReady = () => {}) {
  return render(
    <AuthContext.Provider value={{ user: userId ? { id: userId } : null }}>
      <TopPicksProvider>
        <Probe onReady={onReady} />
      </TopPicksProvider>
    </AuthContext.Provider>
  )
}

describe('TopPicksProvider', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('fetches once on auth, avoids refetch on consumer remount when ready, and supports add/replace/remove', async () => {
    let latest
    mockService.list.mockResolvedValueOnce([ROW_1])
    mockService.add.mockResolvedValueOnce([ROW_1, ROW_2])
    mockService.replace.mockResolvedValueOnce([ROW_1, { ...ROW_3, rank: 2 }])
    mockService.remove.mockResolvedValueOnce([{ ...ROW_3, rank: 1 }])

    const { rerender } = render(
      <AuthContext.Provider value={{ user: { id: 'u1' } }}>
        <TopPicksProvider>
          <Probe key="first" onReady={(c) => (latest = c)} />
        </TopPicksProvider>
      </AuthContext.Provider>
    )

    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('ready'))
    expect(mockService.list).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('titles').textContent).toBe('1:The Matrix')

    // Remounting child consumer under same mounted provider must NOT refetch
    rerender(
      <AuthContext.Provider value={{ user: { id: 'u1' } }}>
        <TopPicksProvider>
          <Probe key="second" onReady={(c) => (latest = c)} />
        </TopPicksProvider>
      </AuthContext.Provider>
    )
    expect(mockService.list).toHaveBeenCalledTimes(1)

    await act(async () => {
      const ok = await latest.add({ apiType: 'tv', tmdbId: 1396, title: 'Breaking Bad' })
      expect(ok).toBe(true)
    })
    expect(screen.getByTestId('titles').textContent).toBe('1:The Matrix|2:Breaking Bad')

    await act(async () => {
      const ok = await latest.replace(2, { apiType: 'movie', tmdbId: 27205, title: 'Inception' })
      expect(ok).toBe(true)
    })
    expect(screen.getByTestId('titles').textContent).toBe('1:The Matrix|2:Inception')

    await act(async () => {
      const ok = await latest.remove(1)
      expect(ok).toBe(true)
    })
    expect(screen.getByTestId('titles').textContent).toBe('1:Inception')
  })

  it('performs optimistic move up/down, rolls back & refreshes on 409 TopPicksStale, and enforces synchronous lock', async () => {
    let latest
    mockService.list
      .mockResolvedValueOnce([ROW_1, ROW_2])
      .mockResolvedValueOnce([ROW_1, ROW_2, ROW_3]) // refresh after failure

    renderWithAuth('u1', (c) => (latest = c))
    await waitFor(() => expect(screen.getByTestId('status').textContent).toBe('ready'))

    let resolveReorder
    mockService.reorder.mockReturnValueOnce(new Promise((r) => (resolveReorder = r)))

    // Start optimistic move up from rank 2 -> rank 1
    let movePromise
    act(() => {
      movePromise = latest.move(2, -1)
    })

    // Optimistic UI already swapped BEFORE promise resolves
    expect(screen.getByTestId('titles').textContent).toBe('1:Breaking Bad|2:The Matrix')

    // Synchronous in-flight guard blocks concurrent add immediately
    await act(async () => {
      const second = await latest.add({ apiType: 'movie', tmdbId: 27205, title: 'Inception' })
      expect(second).toBe(false)
    })
    expect(mockService.add).not.toHaveBeenCalled()

    await act(async () => {
      resolveReorder([
        { ...ROW_2, rank: 1 },
        { ...ROW_1, rank: 2 }
      ])
      expect(await movePromise).toBe(true)
    })
    expect(screen.getByTestId('titles').textContent).toBe('1:Breaking Bad|2:The Matrix')

    // Failed reorder with 409 TopPicksStale rolls back then calls refresh()
    const staleErr = Object.assign(new Error('Your Top 3 changed elsewhere.'), {
      status: 409,
      payload: { error: 'TopPicksStale' }
    })
    mockService.reorder.mockRejectedValueOnce(staleErr)

    await act(async () => {
      expect(await latest.move(2, -1)).toBe(false)
    })
    await waitFor(() => expect(mockService.list).toHaveBeenCalledTimes(2))
    expect(screen.getByTestId('titles').textContent).toBe('1:The Matrix|2:Breaking Bad|3:Inception')
  })

  it('resets immediately on user switch and ignores late responses from the previous user', async () => {
    let resolveUser1List
    mockService.list
      .mockReturnValueOnce(new Promise((r) => (resolveUser1List = r)))
      .mockResolvedValueOnce([{ ...ROW_3, rank: 1 }])

    const { rerender } = render(
      <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
        <TopPicksProvider>
          <Probe onReady={() => {}} />
        </TopPicksProvider>
      </AuthContext.Provider>
    )

    // Switch immediately to user-2 before user-1's fetch resolves
    rerender(
      <AuthContext.Provider value={{ user: { id: 'user-2' } }}>
        <TopPicksProvider>
          <Probe onReady={() => {}} />
        </TopPicksProvider>
      </AuthContext.Provider>
    )

    await waitFor(() => expect(screen.getByTestId('titles').textContent).toBe('1:Inception'))

    // Late user-1 response resolves AFTER switching to user-2 -> must be ignored
    await act(async () => {
      resolveUser1List([ROW_1, ROW_2])
      await Promise.resolve()
    })
    expect(screen.getByTestId('titles').textContent).toBe('1:Inception')
  })

  it('does not let a late response from the previous account release the new account guard', async () => {
    let ctx
    const GuardProbe = () => {
      ctx = useTopPicks()
      return null
    }
    mockService.list.mockResolvedValue([ROW_1])
    let resolveOld
    mockService.add.mockImplementationOnce(() => new Promise((r) => { resolveOld = r }))
    const ui = (id) => (
      <AuthContext.Provider value={{ status: 'authenticated', isAuthenticated: true, user: { id }, profile: null }}>
        <TopPicksProvider><GuardProbe /></TopPicksProvider>
      </AuthContext.Provider>
    )
    const { rerender } = render(ui('u1'))
    await waitFor(() => expect(ctx.status).toBe('ready'))
    const item = { apiType: 'movie', tmdbId: 5, title: 'X' }
    let oldP
    act(() => { oldP = ctx.add(item) })
    rerender(ui('u2')) // account switch while the old add is in flight
    await waitFor(() => expect(ctx.status).toBe('ready'))
    let resolveNew
    mockService.add.mockImplementationOnce(() => new Promise((r) => { resolveNew = r }))
    let newP
    act(() => { newP = ctx.add(item) }) // new account starts its own mutation
    await act(async () => { resolveOld([ROW_1]); await oldP }) // old one settles late
    await act(async () => { await ctx.add(item) }) // must be BLOCKED: new account's add is still in flight
    expect(mockService.add).toHaveBeenCalledTimes(2)
    await act(async () => { resolveNew([ROW_1]); await newP })
  })
})
