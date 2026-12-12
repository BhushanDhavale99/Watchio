import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { TopPicksProvider } from '@/context/TopPicksProvider'
import { TopPicksSection } from '@/components/top-picks/TopPicksSection'
import ProfilePage from '@/pages/ProfilePage'

const { mockTopPicks, mockWatchlist, mockToast } = vi.hoisted(() => ({
  mockTopPicks: {
    list: vi.fn(),
    add: vi.fn(),
    replace: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn()
  },
  mockWatchlist: {
    counts: vi.fn().mockResolvedValue({ completed: 1, plan_to_watch: 2, total: 3 })
  },
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('@/services/topPicksService', () => ({ topPicksService: mockTopPicks }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: mockWatchlist }))

const PICK_M1 = {
  id: 'pk-1',
  content_id: 'c-1',
  rank: 1,
  content: { id: 'c-1', tmdb_id: 603, content_type: 'movie', title: 'The Matrix', release_date: '1999-03-31', tmdb_rating: 8.2 }
}
const PICK_TV1 = {
  id: 'pk-2',
  content_id: 'c-2',
  rank: 2,
  content: { id: 'c-2', tmdb_id: 1396, content_type: 'tv', title: 'Breaking Bad', release_date: '2008-01-20', tmdb_rating: 8.9 }
}
const PICK_M2 = {
  id: 'pk-3',
  content_id: 'c-3',
  rank: 3,
  content: { id: 'c-3', tmdb_id: 27205, content_type: 'movie', title: 'Inception', release_date: '2010-07-16', tmdb_rating: 8.4 }
}

function renderSection() {
  return render(
    <AuthContext.Provider value={{ user: { id: 'u1', email: 'u1@watchio.test' } }}>
      <TopPicksProvider>
        <MemoryRouter>
          <TopPicksSection />
        </MemoryRouter>
      </TopPicksProvider>
    </AuthContext.Provider>
  )
}

describe('TopPicksSection & ProfilePage Top 3 integration', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockWatchlist.counts.mockResolvedValue({ completed: 1, plan_to_watch: 2, total: 3 })
  })
  afterEach(() => cleanup())

  it('renders 0-pick empty state with Add Pick on #1 only and enforces sequential slot unlock on 1 and 2 picks', async () => {
    mockTopPicks.list.mockResolvedValueOnce([])
    renderSection()

    await waitFor(() => expect(screen.getByText('No Top 3 Picks yet')).toBeTruthy())
    expect(screen.getByRole('button', { name: 'Add #1 pick' }).disabled).toBe(false)
    expect(screen.queryByRole('button', { name: 'Add #2 pick' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Add #3 pick' })).toBeNull()
    expect(screen.getByText('Fill position #1 first to unlock this slot.')).toBeTruthy()
    expect(screen.getByText('Fill position #2 first to unlock this slot.')).toBeTruthy()

    // 2 combined Movie + TV picks -> Move up disabled at #1, Move down disabled at #2, Add #3 unlocked
    cleanup()
    mockTopPicks.list.mockResolvedValueOnce([PICK_M1, PICK_TV1])
    renderSection()

    await waitFor(() => expect(screen.getByText('2 / 3 picked')).toBeTruthy())
    expect(screen.getByText('The Matrix')).toBeTruthy()
    expect(screen.getByText('Breaking Bad')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Move The Matrix up' }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Move The Matrix down' }).disabled).toBe(false)
    expect(screen.getByRole('button', { name: 'Move Breaking Bad up' }).disabled).toBe(false)
    expect(screen.getByRole('button', { name: 'Move Breaking Bad down' }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Add #3 pick' }).disabled).toBe(false)
  })

  it('handles 3 picks, error+retry, and ProfilePage shows live mixed Movie+TV Top 3 with no "Preview data"', async () => {
    mockTopPicks.list
      .mockRejectedValueOnce(new Error('DB offline'))
      .mockResolvedValueOnce([PICK_M1, PICK_TV1, PICK_M2])

    render(
      <AuthContext.Provider
        value={{
          status: 'authenticated',
          isAuthenticated: true,
          user: { id: 'u1', email: 'fan@watchio.test' },
          profile: { id: 'u1', username: 'cinema_fan', avatar_url: null, created_at: '2026-01-15T00:00:00Z' },
          profileStatus: 'ready',
          profileError: '',
          reloadProfile: vi.fn(),
          updateProfile: vi.fn()
        }}
      >
        <TopPicksProvider>
          <MemoryRouter>
            <ProfilePage />
          </MemoryRouter>
        </TopPicksProvider>
      </AuthContext.Provider>
    )

    await waitFor(() => expect(screen.getByText('Unable to load your Top 3 Picks')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }))

    await waitFor(() => expect(screen.getByText('3 / 3 picked')).toBeTruthy())
    expect(screen.getByText('The Matrix')).toBeTruthy()
    expect(screen.getByText('Breaking Bad')).toBeTruthy()
    expect(screen.getByText('Inception')).toBeTruthy()
    expect(screen.queryByText('Preview data')).toBeNull()
    expect(screen.getByRole('button', { name: 'Move The Matrix up' }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Move Inception down' }).disabled).toBe(true)
  })
})
