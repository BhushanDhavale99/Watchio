import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { WatchlistProvider } from '@/context/WatchlistProvider'
import { CompareSelectionProvider } from '@/context/CompareSelectionProvider'
import SearchPage from './SearchPage'

const { mockTmdbService, mockWatchlistService } = vi.hoisted(() => ({
  mockTmdbService: {
    trending: vi.fn(),
    discover: vi.fn(),
    search: vi.fn(),
    genres: vi.fn()
  },
  mockWatchlistService: {
    statuses: vi.fn().mockResolvedValue({}),
    upsert: vi.fn(),
    remove: vi.fn()
  }
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }))
vi.mock('@/services/tmdbService', () => ({ tmdbService: mockTmdbService }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: mockWatchlistService }))

const SAMPLE_GENRES = [
  { key: 'action', name: 'Action', movie: true, tv: true },
  { key: 'sci-fi', name: 'Sci-Fi', movie: true, tv: true },
  { key: 'thriller', name: 'Thriller', movie: true, tv: false }
]

function LocationSpy() {
  const { search } = useLocation()
  return <div data-testid="location-search">{search}</div>
}

function NavDriver({ onReady }) {
  const navigate = useNavigate()
  onReady(navigate)
  return null
}

function renderSearch(initialEntry = '/search') {
  return render(
    <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
      <WatchlistProvider>
        <CompareSelectionProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <LocationSpy />
            <Routes>
              <Route path="*" element={<SearchPage />} />
            </Routes>
          </MemoryRouter>
        </CompareSelectionProvider>
      </WatchlistProvider>
    </AuthContext.Provider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  globalThis.IntersectionObserver = class MockIntersectionObserver {
    constructor(cb) {
      this.cb = cb
    }
    observe(target) {
      this.cb([{ isIntersecting: true, target }])
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  mockTmdbService.genres.mockResolvedValue({ data: SAMPLE_GENRES })
  mockTmdbService.discover.mockResolvedValue({
    data: [
      {
        tmdb_id: 603,
        content_type: 'movie',
        title: 'The Matrix',
        release_date: '1999-03-31',
        genres: [{ name: 'Action' }],
        tmdb_rating: 8.7
      }
    ],
    pagination: { page: 1, totalPages: 2, totalResults: 25 }
  })
  mockTmdbService.search.mockResolvedValue({
    data: [
      {
        tmdb_id: 27205,
        content_type: 'movie',
        title: 'Inception',
        release_date: '2010-07-16',
        genres: [{ name: 'Sci-Fi' }],
        tmdb_rating: 8.4
      }
    ],
    pagination: { page: 1, totalPages: 1, totalResults: 1 }
  })
})

afterEach(() => {
  vi.useRealTimers()
  cleanup()
})

describe('SearchPage', () => {
  it('omits the Catalog Search & Filters badge, intro description, and genre helper text while keeping the heading', async () => {
    renderSearch('/search')

    expect(screen.getByRole('heading', { name: 'Search Movies & TV Series' })).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Action' })).toBeTruthy())

    expect(screen.queryByText(/Catalog Search & Filters/i)).toBeNull()
    expect(screen.queryByText(/Search TMDB titles by name or browse with multi-genre OR filters/i)).toBeNull()
    expect(screen.queryByText(/Genres match any of your selections/i)).toBeNull()
  })

  it('hydrates filters from URL, supports multi-genre OR chips, drops incompatible movie-only genres on TV switch, and clears all', async () => {
    const srcDir = path.dirname(fileURLToPath(import.meta.url))
    const srcText = fs.readFileSync(path.resolve(srcDir, './SearchPage.jsx'), 'utf8')
    expect(srcText).not.toContain('PREVIEW_')

    const user = userEvent.setup()
    renderSearch('/search?type=movie&genres=sci-fi&year=2024&sort=rating')

    await waitFor(() =>
      expect(mockTmdbService.discover).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'movie', genres: 'sci-fi', year: '2024', sort: 'rating', page: 1 }),
        expect.any(AbortSignal)
      )
    )
    expect(screen.getByRole('button', { name: 'Remove Sort: Highest Rated' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Remove Year: 2024' })).toBeTruthy()
    expect(screen.getByText('The Matrix')).toBeTruthy()

    // Toggle Action + Thriller OR chips -> updates URL with comma-separated genres
    await waitFor(() => expect(screen.getByRole('button', { name: 'Thriller' })).toBeTruthy())
    await user.click(screen.getByRole('button', { name: 'Thriller' }))
    await waitFor(() =>
      expect(screen.getByTestId('location-search').textContent).toContain('genres=sci-fi%2Cthriller')
    )

    // Switch type to TV Series -> drops movie-only 'thriller' automatically
    await user.click(screen.getByRole('tab', { name: 'TV Series' }))
    await waitFor(() => {
      const searchStr = screen.getByTestId('location-search').textContent
      expect(searchStr).toContain('type=tv')
      expect(searchStr).not.toContain('thriller')
      expect(searchStr).toContain('genres=sci-fi')
    })

    // Clear all resets URL back to defaults
    await user.click(screen.getByRole('button', { name: 'Clear all' }))
    await waitFor(() => expect(screen.getByTestId('location-search').textContent).toBe(''))
  }, 15000)

  it('debounces search input by 400ms, ignores 1-character queries, disables filters in search mode, and deduplicates Load more', async () => {
    const user = userEvent.setup()

    mockTmdbService.discover
      .mockResolvedValueOnce({
        data: [
          { tmdb_id: 1, content_type: 'movie', title: 'Page One Film', genres: [] }
        ],
        pagination: { page: 1, totalPages: 2, totalResults: 2 }
      })
      .mockResolvedValueOnce({
        data: [
          { tmdb_id: 1, content_type: 'movie', title: 'Page One Overlap', genres: [] },
          { tmdb_id: 2, content_type: 'tv', title: 'Page Two Show', genres: [] }
        ],
        pagination: { page: 2, totalPages: 2, totalResults: 2 }
      })

    renderSearch('/search')
    await waitFor(() => expect(screen.getByText('Page One Film')).toBeTruthy())

    // Load more appends and deduplicates uid
    await user.click(screen.getByRole('button', { name: 'Load more' }))
    await waitFor(() => expect(screen.getByText('Page Two Show')).toBeTruthy())
    expect(screen.getAllByText(/Page One/)).toHaveLength(1)

    vi.useFakeTimers()
    const input = screen.getByPlaceholderText('Search Movies or TV Series titles...')

    // 1 character shows hint and makes zero search calls even past 400ms
    fireEvent.change(input, { target: { value: 'i' } })
    expect(screen.getByText('Type at least 2 characters')).toBeTruthy()
    await act(async () => {
      await vi.advanceTimersByTimeAsync(500)
    })
    expect(mockTmdbService.search).not.toHaveBeenCalled()

    // Typing second character triggers exact 400ms debounce before calling search
    fireEvent.change(input, { target: { value: 'in' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(390)
    })
    expect(mockTmdbService.search).not.toHaveBeenCalled()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(20)
    })
    vi.useRealTimers()

    await waitFor(() =>
      expect(mockTmdbService.search).toHaveBeenCalledWith(
        { q: 'in', type: 'all', page: 1 },
        expect.any(AbortSignal)
      )
    )
    await waitFor(() => expect(screen.getByText('Inception')).toBeTruthy())

    // Browse controls are disabled during active search mode
    expect(screen.getByRole('combobox', { name: 'Sort by' }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Action' }).disabled).toBe(true)
  })

  it('ignores outdated filter responses and renders empty & error/retry states cleanly', async () => {
    const user = userEvent.setup()
    let resolveSlow
    let callCount = 0
    mockTmdbService.discover.mockImplementation(async ({ type }) => {
      callCount += 1
      if (callCount === 1) {
        return new Promise((resolve) => {
          resolveSlow = resolve
        })
      }
      if (type === 'movie') {
        throw Object.assign(new Error('Upstream down'), { status: 503 })
      }
      return { data: [], pagination: { page: 1, totalPages: 0, totalResults: 0 } }
    })

    renderSearch('/search')
    // Quickly switch to Movies -> triggers error, while slow 'all' response resolves later
    await user.click(screen.getByRole('tab', { name: 'Movies' }))
    await waitFor(() => expect(screen.getByText('Unable to load results')).toBeTruthy())

    await act(async () => {
      resolveSlow?.({
        data: [{ tmdb_id: 99, content_type: 'movie', title: 'Stale Old Result', genres: [] }],
        pagination: { page: 1, totalPages: 1, totalResults: 1 }
      })
    })
    expect(screen.queryByText('Stale Old Result')).toBeNull()

    // Switch to TV Series -> empty state
    await user.click(screen.getByRole('tab', { name: 'TV Series' }))
    await waitFor(() => expect(screen.getByText('No Matching Titles Found')).toBeTruthy())
  })

  it('preserves keystrokes typed right after debounce while still updating URL/search to abc', async () => {
    render(
      <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
        <WatchlistProvider>
          <CompareSelectionProvider>
            <MemoryRouter initialEntries={['/search']}>
              <LocationSpy />
              <Routes>
                <Route path="*" element={<SearchPage />} />
              </Routes>
            </MemoryRouter>
          </CompareSelectionProvider>
        </WatchlistProvider>
      </AuthContext.Provider>
    )

    vi.useFakeTimers()
    const input = screen.getByPlaceholderText('Search Movies or TV Series titles...')

    fireEvent.change(input, { target: { value: 'ab' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(410)
    })
    expect(screen.getByTestId('location-search').textContent).toBe('?q=ab')
    expect(mockTmdbService.search).toHaveBeenCalledWith(
      { q: 'ab', type: 'all', page: 1 },
      expect.any(AbortSignal)
    )

    // Typing 'c' right after the debounce fires must stay 'abc' and search 'abc' after 400ms
    fireEvent.change(input, { target: { value: 'abc' } })
    expect(input.value).toBe('abc')

    await act(async () => {
      await vi.advanceTimersByTimeAsync(410)
    })
    expect(input.value).toBe('abc')
    expect(screen.getByTestId('location-search').textContent).toBe('?q=abc')
    expect(mockTmdbService.search).toHaveBeenLastCalledWith(
      { q: 'abc', type: 'all', page: 1 },
      expect.any(AbortSignal)
    )
  })

  it('syncs the search input when an external router navigation updates q', async () => {
    let nav
    render(
      <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
        <WatchlistProvider>
          <CompareSelectionProvider>
            <MemoryRouter initialEntries={['/search']}>
              <LocationSpy />
              <NavDriver onReady={(n) => { nav = n }} />
              <Routes>
                <Route path="*" element={<SearchPage />} />
              </Routes>
            </MemoryRouter>
          </CompareSelectionProvider>
        </WatchlistProvider>
      </AuthContext.Provider>
    )

    const input = screen.getByPlaceholderText('Search Movies or TV Series titles...')
    await act(async () => {
      nav('/search?q=xyz')
    })
    expect(input.value).toBe('xyz')
  })

  it('updates input when navigating externally away and back to a previously pushed query', async () => {
    let nav
    render(
      <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
        <WatchlistProvider>
          <CompareSelectionProvider>
            <MemoryRouter initialEntries={['/search']}>
              <LocationSpy />
              <NavDriver onReady={(n) => { nav = n }} />
              <Routes>
                <Route path="*" element={<SearchPage />} />
              </Routes>
            </MemoryRouter>
          </CompareSelectionProvider>
        </WatchlistProvider>
      </AuthContext.Provider>
    )

    vi.useFakeTimers()
    const input = screen.getByPlaceholderText('Search Movies or TV Series titles...')

    // Page itself pushes 'ab'
    fireEvent.change(input, { target: { value: 'ab' } })
    await act(async () => {
      await vi.advanceTimersByTimeAsync(410)
    })
    expect(screen.getByTestId('location-search').textContent).toBe('?q=ab')

    // External navigation away to '?q=other' (and wait for debounce settle)
    await act(async () => {
      nav('/search?q=other')
    })
    expect(input.value).toBe('other')
    await act(async () => {
      await vi.advanceTimersByTimeAsync(410)
    })
    expect(screen.getByTestId('location-search').textContent).toBe('?q=other')

    // External navigation back to '?q=ab' must still sync input to 'ab'
    await act(async () => {
      nav('/search?q=ab')
    })
    expect(input.value).toBe('ab')
  })
})
