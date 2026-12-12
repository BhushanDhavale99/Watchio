import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { WatchlistProvider } from '@/context/WatchlistProvider'
import { CompareSelectionProvider } from '@/context/CompareSelectionProvider'
import DiscoverPage from './DiscoverPage'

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

function makeItem(type, id, overrides = {}) {
  return {
    tmdb_id: id,
    content_type: type,
    title: `${type.toUpperCase()} Title ${id}`,
    release_date: '2024-05-01',
    genres: [{ tmdb_genre_id: 28, name: 'Action' }],
    tmdb_rating: 8.2,
    popularity: 95,
    poster_path: `/poster-${id}.jpg`,
    backdrop_path: `/backdrop-${id}.jpg`,
    overview: `Overview for ${id}`,
    ...overrides
  }
}

function renderDiscover() {
  return render(
    <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
      <WatchlistProvider>
        <CompareSelectionProvider>
          <MemoryRouter>
            <DiscoverPage />
          </MemoryRouter>
        </CompareSelectionProvider>
      </WatchlistProvider>
    </AuthContext.Provider>
  )
}

let observerCallbacks = []
let observerOptions = []
let autoIntersect = true

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  observerCallbacks = []
  observerOptions = []
  autoIntersect = true

  globalThis.IntersectionObserver = class MockIntersectionObserver {
    constructor(cb, opts) {
      this.cb = cb
      observerCallbacks.push(cb)
      observerOptions.push(opts)
    }
    observe(target) {
      if (autoIntersect) {
        this.cb([{ isIntersecting: true, target }])
      }
    }
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
})

afterEach(() => {
  cleanup()
})

describe('DiscoverPage', () => {
  it('renders trending hero, all 7 independent sections, View All hrefs, and zero PREVIEW_ references', async () => {
    const srcDir = path.dirname(fileURLToPath(import.meta.url))
    const srcText = fs.readFileSync(path.resolve(srcDir, './DiscoverPage.jsx'), 'utf8')
    expect(srcText).not.toContain('PREVIEW_')

    mockTmdbService.trending.mockResolvedValue({
      data: [
        makeItem('movie', 1, { backdrop_path: null, title: 'No Backdrop Film' }),
        makeItem('movie', 603, { title: 'Featured Hero Matrix', backdrop_path: '/hero-matrix.jpg' }),
        makeItem('tv', 701, { title: 'Trending Show One', backdrop_path: null })
      ],
      pagination: { page: 1, totalPages: 1, totalResults: 3 }
    })

    mockTmdbService.discover.mockImplementation(async ({ type, sort }) => ({
      data: [makeItem(type, type === 'movie' ? (sort === 'popularity' ? 10 : sort === 'rating' ? 11 : 12) : (sort === 'popularity' ? 20 : sort === 'rating' ? 21 : 22), { title: `${type}-${sort}-item` })],
      pagination: { page: 1, totalPages: 1, totalResults: 1 }
    }))

    const view = renderDiscover()

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 1, name: 'Featured Hero Matrix' })).toBeTruthy()
    })

    for (const heading of [
      'Trending Movies & TV',
      'Popular Movies',
      'Popular TV Series',
      'Highest-Rated Movies',
      'Highest-Rated TV Series',
      'Recently Released Movies',
      'Recently Released TV Series'
    ]) {
      expect(screen.getByRole('heading', { name: heading })).toBeTruthy()
    }

    // All 7 section carousels actually render their populated cards cleanly
    await waitFor(() => {
      expect(screen.getByText('movie-popularity-item')).toBeTruthy()
      expect(screen.getByText('tv-popularity-item')).toBeTruthy()
      expect(screen.getByText('movie-rating-item')).toBeTruthy()
      expect(screen.getByText('tv-rating-item')).toBeTruthy()
      expect(screen.getByText('movie-newest-item')).toBeTruthy()
      expect(screen.getByText('tv-newest-item')).toBeTruthy()
    })
    expect(screen.getByText('Trending Show One')).toBeTruthy()
    expect(observerOptions[0]?.rootMargin).toBe('700px')

    // Posters use bounded responsive srcSet/sizes (never original) and async lazy loading in carousels
    const lazyPoster = screen.getByAltText(/movie-popularity-item/)
    expect(lazyPoster.getAttribute('loading')).toBe('lazy')
    expect(lazyPoster.getAttribute('decoding')).toBe('async')
    expect(lazyPoster.getAttribute('sizes')).toBeTruthy()
    expect(lazyPoster.getAttribute('srcset')).not.toContain('/original/')

    // Re-rendering DiscoverPage must not re-fire any of the 7 API requests
    view.rerender(
      <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
        <WatchlistProvider>
          <CompareSelectionProvider>
            <MemoryRouter>
              <DiscoverPage />
            </MemoryRouter>
          </CompareSelectionProvider>
        </WatchlistProvider>
      </AuthContext.Provider>
    )
    expect(mockTmdbService.trending).toHaveBeenCalledTimes(1)
    expect(mockTmdbService.discover).toHaveBeenCalledTimes(6)

    const viewAllLinks = screen.getAllByRole('link', { name: 'View All' })
    const hrefs = viewAllLinks.map((a) => a.getAttribute('href'))
    expect(hrefs).toEqual([
      '/search?sort=popularity',
      '/search?type=movie&sort=popularity',
      '/search?type=tv&sort=popularity',
      '/search?type=movie&sort=rating',
      '/search?type=tv&sort=rating',
      '/search?type=movie&sort=newest',
      '/search?type=tv&sort=newest'
    ])
  })

  it('defers lazy below-the-fold sections until intersection and handles hero fallback + section error/retry & empty isolation', async () => {
    const user = userEvent.setup()
    autoIntersect = false

    mockTmdbService.trending.mockResolvedValue({
      data: [makeItem('movie', 5, { backdrop_path: null, title: 'Poster Only Trending' })],
      pagination: { page: 1, totalPages: 1, totalResults: 1 }
    })
    let popularMoviesCalls = 0
    mockTmdbService.discover.mockImplementation(async ({ type, sort }) => {
      if (type === 'movie' && sort === 'popularity') {
        popularMoviesCalls += 1
        if (popularMoviesCalls === 1) {
          throw Object.assign(new Error('Downstream timeout'), { status: 503 })
        }
        return { data: [makeItem('movie', 99, { title: 'Recovered Film' })], pagination: { page: 1, totalPages: 1, totalResults: 1 } }
      }
      if (type === 'tv' && sort === 'popularity') {
        return { data: [], pagination: { page: 1, totalPages: 0, totalResults: 0 } }
      }
      return { data: [makeItem(type, 33)], pagination: { page: 1, totalPages: 1, totalResults: 1 } }
    })

    renderDiscover()

    // Hero fallback renders generic Watchio banner when trending lacks backdrop_path
    await waitFor(() => expect(screen.getByText('Movies & TV Series')).toBeTruthy())

    // Above-the-fold 3 endpoints run immediately; 4 lazy sections wait
    await waitFor(() => expect(mockTmdbService.discover).toHaveBeenCalledTimes(2))

    // Popular Movies shows isolated ErrorState while Popular TV shows EmptyState
    expect(screen.getByText('Popular Movies unavailable')).toBeTruthy()
    expect(screen.getByText('No popular tv series found')).toBeTruthy()

    // Retrying Popular Movies recovers just that section
    await user.click(screen.getByRole('button', { name: 'Try Again' }))
    await waitFor(() => expect(screen.getByText('Recovered Film')).toBeTruthy())

    // Triggering intersection loads the remaining 4 lazy discover sections
    act(() => {
      for (const cb of observerCallbacks) cb([{ isIntersecting: true }])
    })
    await waitFor(() => expect(mockTmdbService.discover).toHaveBeenCalledTimes(7))
  })

  it('never leaves cards trapped at opacity 0 after transitioning from skeletons to loaded data', async () => {
    let resolvePopularTv
    mockTmdbService.trending.mockResolvedValue({
      data: [makeItem('movie', 1, { title: 'Trending Async One' })],
      pagination: { page: 1, totalPages: 1, totalResults: 1 }
    })
    mockTmdbService.discover.mockImplementation(({ type, sort }) => {
      if (type === 'tv' && sort === 'popularity') {
        return new Promise((resolve) => {
          resolvePopularTv = resolve
        })
      }
      return Promise.resolve({
        data: [makeItem(type, type === 'movie' ? 11 : 21, { title: `${type}-${sort}-loaded` })],
        pagination: { page: 1, totalPages: 1, totalResults: 1 }
      })
    })

    renderDiscover()

    // While Popular TV Series is pending, it shows compact 2:3 skeletons (not blank)
    const tvSection = screen.getByRole('region', { name: 'Popular TV Series' })
    expect(tvSection.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0)
    await waitFor(() => expect(resolvePopularTv).toBeTypeOf('function'))

    await act(async () => {
      resolvePopularTv({
        data: [makeItem('tv', 501, { title: 'Slow Async Show' })],
        pagination: { page: 1, totalPages: 1, totalResults: 1 }
      })
    })

    await waitFor(() => expect(screen.getByText('Slow Async Show')).toBeTruthy())
    const cardArticle = screen.getByText('Slow Async Show').closest('article')
    expect(cardArticle).toBeTruthy()
    // Ensure neither the article, wrapper, track, nor section uses variant="hidden" (opacity: 0)
    let el = cardArticle
    while (el && el !== document.body) {
      expect(getComputedStyle(el).opacity).not.toBe('0')
      el = el.parentElement
    }
  })

  it('loads all 7 sections cleanly even when IntersectionObserver is unavailable and supports image SVG fallback', async () => {
    const savedObserver = globalThis.IntersectionObserver
    try {
      globalThis.IntersectionObserver = undefined
      mockTmdbService.trending.mockResolvedValue({
        data: [makeItem('movie', 1, { poster_path: null, title: 'Missing Poster Film' })],
        pagination: { page: 1, totalPages: 1, totalResults: 1 }
      })
      mockTmdbService.discover.mockImplementation(async ({ type, sort }) => ({
        data: [makeItem(type, type === 'movie' ? 31 : 41, { title: `Fallback-${type}-${sort}` })],
        pagination: { page: 1, totalPages: 1, totalResults: 1 }
      }))

      renderDiscover()
      await waitFor(() => {
        expect(mockTmdbService.trending).toHaveBeenCalledTimes(1)
        expect(mockTmdbService.discover).toHaveBeenCalledTimes(6)
      })
      expect(screen.getByText('Fallback-tv-newest')).toBeTruthy()
      const missingImg = screen.getByAltText('Missing Poster Film (2024) poster')
      expect(missingImg.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)
    } finally {
      globalThis.IntersectionObserver = savedObserver
    }
  })

  it('renders featured hero with complete uncropped backdrop (watchio-featured-hero + object-contain) without altering card object-cover', async () => {
    const srcDir = path.dirname(fileURLToPath(import.meta.url))
    const heroCss = fs.readFileSync(path.resolve(srcDir, '../styles/discover-hero-fix.css'), 'utf8')
    expect(heroCss).toContain('aspect-ratio: 16 / 9')
    expect(heroCss).toContain('object-fit: contain')
    expect(heroCss).not.toContain('object-fit: cover')

    mockTmdbService.trending.mockResolvedValue({
      data: [
        makeItem('tv', 901, {
          title: 'Featured Series Backdrop',
          backdrop_path: '/series-hero-bg.jpg',
          poster_path: '/series-poster.jpg'
        })
      ],
      pagination: { page: 1, totalPages: 1, totalResults: 1 }
    })
    mockTmdbService.discover.mockResolvedValue({ data: [], pagination: { page: 1, totalPages: 1, totalResults: 0 } })

    renderDiscover()

    const heroSection = await screen.findByRole('region', { name: 'Featured Title Spotlight' })
    expect(heroSection.className).toContain('watchio-featured-hero')
    expect(heroSection.querySelector('.watchio-featured-overlay')).toBeTruthy()

    const backdropImg = screen.getByAltText('Featured Series Backdrop backdrop')
    expect(backdropImg.className).toContain('watchio-featured-backdrop')
    expect(backdropImg.className).toContain('object-contain')
    expect(backdropImg.className).not.toContain('object-cover')
    expect(backdropImg.getAttribute('src')).toContain('/original/series-hero-bg.jpg')
    expect(backdropImg.getAttribute('sizes')).toBe('100vw')
    expect(backdropImg.getAttribute('loading')).toBe('eager')

    // Shared MediaImage instances (hero spotlight poster + cards) keep object-cover
    const heroPoster = screen.getByAltText('Featured Series Backdrop')
    expect(heroPoster.className).toContain('object-cover')
  })
})
