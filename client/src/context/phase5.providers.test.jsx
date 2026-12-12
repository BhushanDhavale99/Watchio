import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { WatchlistProvider } from './WatchlistProvider'
import { CompareSelectionProvider } from './CompareSelectionProvider'
import { CompareTray } from '@/components/compare/CompareTray'
import { SegmentedControl } from '@/components/ui/tabs'
import { useWatchlist, useDecoratedItems } from '@/hooks/useWatchlist'
import { useCompareSelection } from '@/hooks/useCompareSelection'
import { STORAGE_KEYS } from '@/config/constants'

const { mockWatchlistService, mockToast } = vi.hoisted(() => ({
  mockWatchlistService: {
    statuses: vi.fn(),
    upsert: vi.fn(),
    remove: vi.fn()
  },
  mockToast: { error: vi.fn(), info: vi.fn(), success: vi.fn() }
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: mockWatchlistService }))

function renderWithAuth(ui, user = { id: 'user-a' }) {
  return render(
    <AuthContext.Provider value={{ user }}>
      <MemoryRouter>{ui}</MemoryRouter>
    </AuthContext.Provider>
  )
}

function WatchlistProbe({ items }) {
  const { getStatus, ensure, setStatus, busy } = useWatchlist()
  const decorated = useDecoratedItems(items)
  useEffect(() => {
    ensure(items)
  }, [ensure, items])

  return (
    <div>
      <span data-testid="raw-status">{String(getStatus('movie:603'))}</span>
      <span data-testid="ui-status">{String(decorated[0]?.watchlistStatus)}</span>
      <span data-testid="busy">{String(busy.has('movie:603'))}</span>
      <button type="button" onClick={() => setStatus(items[0], 'completed')}>
        Mark Completed
      </button>
      <button type="button" onClick={() => setStatus(items[0], null)}>
        Remove
      </button>
    </div>
  )
}

function CompareProbe() {
  const { selection, toggle } = useCompareSelection()
  return (
    <div>
      <span data-testid="compare-count">{selection.length}</span>
      <button
        type="button"
        onClick={() => toggle({ uid: 'movie:1', id: '1', contentType: 'Movie', title: 'Matrix' })}
      >
        Toggle Movie 1
      </button>
      <button
        type="button"
        onClick={() => toggle({ uid: 'movie:2', id: '2', contentType: 'Movie', title: 'Dune' })}
      >
        Toggle Movie 2
      </button>
      <button
        type="button"
        onClick={() => toggle({ uid: 'tv:1', id: '1', contentType: 'TV Series', title: 'Loki' })}
      >
        Toggle TV 1
      </button>
      <CompareTray />
    </div>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
})

afterEach(() => {
  cleanup()
})

describe('WatchlistProvider', () => {
  const sampleItems = [{ uid: 'movie:603', apiType: 'movie', tmdbId: 603, title: 'The Matrix' }]

  it('batches statuses, resets on user switch, rolls back failed writes, and handles 404 removal cleanly', async () => {
    const user = userEvent.setup()
    mockWatchlistService.statuses.mockResolvedValue({ 'movie:603': 'plan_to_watch' })

    const view = renderWithAuth(
      <WatchlistProvider>
        <WatchlistProbe items={sampleItems} />
      </WatchlistProvider>,
      { id: 'user-a' }
    )

    await waitFor(() => expect(screen.getByTestId('raw-status').textContent).toBe('plan_to_watch'))
    expect(screen.getByTestId('ui-status').textContent).toBe('Plan to Watch')

    // Failed upsert rolls back to 'plan_to_watch' and toasts
    let rejectUpsert
    mockWatchlistService.upsert.mockReturnValueOnce(
      new Promise((_res, rej) => {
        rejectUpsert = rej
      })
    )
    await user.click(screen.getByRole('button', { name: 'Mark Completed' }))
    expect(screen.getByTestId('raw-status').textContent).toBe('completed')
    await act(async () => rejectUpsert(Object.assign(new Error('fail'), { status: 500 })))
    await waitFor(() => expect(screen.getByTestId('raw-status').textContent).toBe('plan_to_watch'))
    expect(mockToast.error).toHaveBeenCalledTimes(1)

    // 404 on remove is accepted silently without rolling back or error toast
    mockWatchlistService.remove.mockRejectedValueOnce(Object.assign(new Error('Missing'), { status: 404 }))
    await user.click(screen.getByRole('button', { name: 'Remove' }))
    await waitFor(() => expect(screen.getByTestId('raw-status').textContent).toBe('null'))
    expect(mockToast.error).toHaveBeenCalledTimes(1)

    // Switching user resets cache and refetches for new user
    mockWatchlistService.statuses.mockResolvedValueOnce({ 'movie:603': 'completed' })
    view.rerender(
      <AuthContext.Provider value={{ user: { id: 'user-b' } }}>
        <MemoryRouter>
          <WatchlistProvider>
            <WatchlistProbe items={sampleItems} />
          </WatchlistProvider>
        </MemoryRouter>
      </AuthContext.Provider>
    )
    await waitFor(() => expect(screen.getByTestId('raw-status').textContent).toBe('completed'))
  })
})

describe('CompareSelectionProvider + CompareTray', () => {
  it('enforces max 2 & same-type rules, persists to sessionStorage, and clears on logout', async () => {
    const user = userEvent.setup()
    sessionStorage.setItem(
      STORAGE_KEYS.compareSelection,
      JSON.stringify([{ uid: 'movie:99', id: '99', contentType: 'Movie', title: 'Preloaded' }])
    )

    const view = renderWithAuth(
      <CompareSelectionProvider>
        <CompareProbe />
      </CompareSelectionProvider>,
      { id: 'user-a' }
    )

    expect(screen.getByTestId('compare-count').textContent).toBe('1')
    expect(screen.getByText('Preloaded')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: 'Toggle TV 1' }))
    expect(screen.getByTestId('compare-count').textContent).toBe('1')

    await user.click(screen.getByRole('button', { name: 'Toggle Movie 1' }))
    await user.click(screen.getByRole('button', { name: 'Toggle Movie 2' }))
    expect(screen.getByTestId('compare-count').textContent).toBe('2')
    expect(JSON.parse(sessionStorage.getItem(STORAGE_KEYS.compareSelection))).toHaveLength(2)

    await user.click(screen.getByRole('button', { name: 'Clear compare selection' }))
    expect(screen.getByTestId('compare-count').textContent).toBe('0')
    expect(sessionStorage.getItem(STORAGE_KEYS.compareSelection)).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Toggle Movie 1' }))
    expect(screen.getByTestId('compare-count').textContent).toBe('1')

    // Logging out clears selection and storage
    view.rerender(
      <AuthContext.Provider value={{ user: null }}>
        <MemoryRouter>
          <CompareSelectionProvider>
            <CompareProbe />
          </CompareSelectionProvider>
        </MemoryRouter>
      </AuthContext.Provider>
    )
    await waitFor(() => expect(screen.getByTestId('compare-count').textContent).toBe('0'))
    expect(sessionStorage.getItem(STORAGE_KEYS.compareSelection)).toBeNull()
  })

  it('clears Compare selection synchronously when switching directly between accounts', async () => {
    const user = userEvent.setup()
    const view = renderWithAuth(
      <CompareSelectionProvider>
        <CompareProbe />
      </CompareSelectionProvider>,
      { id: 'user-a' }
    )

    await user.click(screen.getByRole('button', { name: 'Toggle Movie 1' }))
    expect(screen.getByTestId('compare-count').textContent).toBe('1')
    expect(sessionStorage.getItem(STORAGE_KEYS.compareSelection)).not.toBeNull()

    view.rerender(
      <AuthContext.Provider value={{ user: { id: 'user-b' } }}>
        <MemoryRouter>
          <CompareSelectionProvider>
            <CompareProbe />
          </CompareSelectionProvider>
        </MemoryRouter>
      </AuthContext.Provider>
    )
    await waitFor(() => expect(screen.getByTestId('compare-count').textContent).toBe('0'))
    expect(sessionStorage.getItem(STORAGE_KEYS.compareSelection)).toBeNull()
  })

  it('supports keyboard arrow, Home, and End navigation on SegmentedControl tabs', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <SegmentedControl
        value="all"
        onChange={onChange}
        options={[
          { id: 'all', label: 'All Titles' },
          { id: 'movie', label: 'Movies' },
          { id: 'tv', label: 'TV Series' }
        ]}
      />
    )
    const firstTab = screen.getByRole('tab', { name: 'All Titles' })
    firstTab.focus()
    await user.keyboard('{ArrowRight}')
    expect(onChange).toHaveBeenCalledWith('movie')
    await user.keyboard('{End}')
    expect(onChange).toHaveBeenCalledWith('tv')
    await user.keyboard('{Home}')
    expect(onChange).toHaveBeenCalledWith('all')
  })
})
