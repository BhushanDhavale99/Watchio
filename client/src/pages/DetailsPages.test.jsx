import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { WatchlistProvider } from '@/context/WatchlistProvider'
import { CompareSelectionProvider } from '@/context/CompareSelectionProvider'
import MovieDetailsPage from './MovieDetailsPage'
import TvDetailsPage from './TvDetailsPage'

const { mockTmdbService, mockWatchlistService } = vi.hoisted(() => ({
  mockTmdbService: {
    movieDetails: vi.fn(),
    tvDetails: vi.fn()
  },
  mockWatchlistService: {
    statuses: vi.fn().mockResolvedValue({}),
    upsert: vi.fn().mockResolvedValue({ ok: true }),
    remove: vi.fn().mockResolvedValue({ ok: true })
  }
}))

vi.mock('sonner', () => ({ toast: { error: vi.fn(), info: vi.fn(), success: vi.fn() } }))
vi.mock('@/services/tmdbService', () => ({ tmdbService: mockTmdbService }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: mockWatchlistService }))

function renderRoute(initialEntry) {
  return render(
    <AuthContext.Provider value={{ user: { id: 'user-1' } }}>
      <WatchlistProvider>
        <CompareSelectionProvider>
          <MemoryRouter initialEntries={[initialEntry]}>
            <Routes>
              <Route path="/movie/:id" element={<MovieDetailsPage />} />
              <Route path="/tv/:id" element={<TvDetailsPage />} />
              <Route path="*" element={<div>Fallback Route</div>} />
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
})

afterEach(() => {
  cleanup()
})

describe('MovieDetailsPage & TvDetailsPage', () => {
  it('renders movie metadata cleanly and updates watchlist aria-pressed & compare state', async () => {
    const srcDir = path.dirname(fileURLToPath(import.meta.url))
    expect(fs.readFileSync(path.resolve(srcDir, './MovieDetailsPage.jsx'), 'utf8')).not.toContain('PREVIEW_')
    expect(fs.readFileSync(path.resolve(srcDir, './TvDetailsPage.jsx'), 'utf8')).not.toContain('PREVIEW_')

    const user = userEvent.setup()
    mockTmdbService.movieDetails.mockResolvedValue({
      data: {
        tmdb_id: 603,
        content_type: 'movie',
        title: 'The Matrix',
        release_date: '1999-03-31',
        original_language: 'en',
        tmdb_rating: 8.7,
        vote_count: 25000,
        overview: 'Neo wakes up.',
        genres: [{ name: 'Action' }, { name: 'Sci-Fi' }],
        keywords: [{ name: 'cyberpunk' }],
        metadata: {
          runtime: 136,
          tagline: 'Free your mind',
          status: 'Released',
          directors: [{ id: 1, name: 'Lana Wachowski' }],
          cast: [{ id: 10, name: 'Keanu Reeves', character: 'Neo' }],
          crew: [{ id: 11, name: 'Bill Pope', job: 'Director of Photography' }]
        }
      }
    })

    renderRoute('/movie/603')

    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'The Matrix' })).toBeTruthy())
    expect(screen.getByText('Lana Wachowski')).toBeTruthy()
    expect(screen.getByText('2h 16m (136 min)')).toBeTruthy()
    expect(screen.getByText('Keanu Reeves')).toBeTruthy()
    expect(screen.getByText('Bill Pope')).toBeTruthy()
    expect(screen.getByText('cyberpunk')).toBeTruthy()

    const planBtn = screen.getByRole('button', { name: 'Plan to Watch' })
    expect(planBtn.getAttribute('aria-pressed')).toBe('false')
    await user.click(planBtn)
    await waitFor(() => expect(planBtn.getAttribute('aria-pressed')).toBe('true'))
    expect(mockWatchlistService.upsert).toHaveBeenCalledWith('movie', 603, 'plan_to_watch')

    await user.click(screen.getByRole('button', { name: 'Remove from Watchlist' }))
    await waitFor(() => expect(mockWatchlistService.remove).toHaveBeenCalledWith('movie', 603))
    expect(planBtn.getAttribute('aria-pressed')).toBe('false')

    const compareBtn = screen.getByRole('button', { name: 'Select for Compare' })
    await user.click(compareBtn)
    expect(screen.getByRole('button', { name: 'Selected for Compare (remove)' })).toBeTruthy()
  })

  it('handles sparse/null movie fields gracefully without crashing', async () => {
    mockTmdbService.movieDetails.mockResolvedValue({
      data: {
        tmdb_id: 777,
        content_type: 'movie',
        title: 'Sparse Film',
        metadata: {},
        genres: [],
        keywords: []
      }
    })

    renderRoute('/movie/777')

    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Sparse Film' })).toBeTruthy())
    expect(screen.getByText('Unavailable')).toBeTruthy()
    expect(screen.getByText("Cast information isn't available.")).toBeTruthy()
    expect(screen.getByText("Crew information isn't available.")).toBeTruthy()
    expect(screen.queryByRole('region', { name: 'Keywords' })).toBeNull()
  })

  it('renders TV seasons cleanly with Specials for Season 0 and interactive season switching', async () => {
    const user = userEvent.setup()
    mockTmdbService.tvDetails.mockResolvedValue({
      data: {
        tmdb_id: 1399,
        content_type: 'tv',
        title: 'Dark',
        release_date: '2017-12-01',
        original_language: 'de',
        metadata: {
          creators: [{ id: 1, name: 'Baran bo Odar' }],
          number_of_seasons: 2,
          number_of_episodes: 18,
          cast: [],
          crew: []
        },
        genres: [{ name: 'Mystery' }],
        keywords: [],
        seasons: [
          { season_number: 0, episode_count: 2, overview: 'Behind the scenes.' },
          { season_number: 1, name: 'Cycle 1', episode_count: 10, tmdb_rating: 8.8, overview: 'First cycle overview.' }
        ]
      }
    })

    renderRoute('/tv/1399')

    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Dark' })).toBeTruthy())
    expect(screen.getByText('Baran bo Odar')).toBeTruthy()
    expect(screen.getByText('Behind the scenes.')).toBeTruthy()

    const season1Btn = screen.getByRole('button', { name: /Season 1/ })
    expect(season1Btn.getAttribute('aria-pressed')).toBe('false')
    await user.click(season1Btn)
    expect(season1Btn.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('First cycle overview.')).toBeTruthy()
  })

  it('renders NotFoundPage on non-numeric IDs without calling TMDB and handles 404/503 errors cleanly', async () => {
    const user = userEvent.setup()

    renderRoute('/movie/inception')
    expect(screen.getByText('Page Not Found')).toBeTruthy()
    expect(mockTmdbService.movieDetails).not.toHaveBeenCalled()

    cleanup()
    mockTmdbService.movieDetails.mockRejectedValueOnce(Object.assign(new Error('Missing'), { status: 404 }))
    renderRoute('/movie/999999')
    await waitFor(() => expect(screen.getByText("This title isn't available")).toBeTruthy())

    cleanup()
    mockTmdbService.tvDetails
      .mockRejectedValueOnce(Object.assign(new Error('Unavailable'), { status: 503 }))
      .mockResolvedValueOnce({
        data: {
          tmdb_id: 42,
          content_type: 'tv',
          title: 'Recovered Series',
          metadata: {},
          genres: [],
          keywords: [],
          seasons: []
        }
      })

    renderRoute('/tv/42')
    await waitFor(() => expect(screen.getByText('Unable to load TV series details')).toBeTruthy())
    await user.click(screen.getByRole('button', { name: 'Try Again' }))
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: 'Recovered Series' })).toBeTruthy())
  })
})
