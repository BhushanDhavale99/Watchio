import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import ProfilePage from './ProfilePage'

const { mockService } = vi.hoisted(() => ({ mockService: { counts: vi.fn() } }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() } }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: mockService }))
vi.mock('@/components/top-picks/TopPicksSection', () => ({ TopPicksSection: () => <section aria-label="Top 3 Picks" /> }))

const auth = {
  status: 'authenticated',
  isAuthenticated: true,
  user: { id: 'u1', email: 'fan@example.com' },
  profile: { id: 'u1', username: 'cinema_fan', avatar_url: null, created_at: '2026-01-15T00:00:00Z' },
  profileStatus: 'ready',
  profileError: '',
  reloadProfile: vi.fn(),
  updateProfile: vi.fn()
}

const renderProfile = () =>
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    </AuthContext.Provider>
  )
const summary = () => screen.getByRole('region', { name: 'Watchlist Summary' })

beforeEach(() => vi.clearAllMocks())
afterEach(() => cleanup())

describe('ProfilePage watchlist summary (Phase 10)', () => {
  it('shows Completed, Plan to Watch and Total = Completed + Plan to Watch from real counts', async () => {
    mockService.counts.mockResolvedValue({ completed: 12, plan_to_watch: 5, total: 17 })
    renderProfile()
    await waitFor(() => expect(within(screen.getByTestId('stat-completed')).getByText('12')).toBeTruthy())
    expect(within(screen.getByTestId('stat-plan')).getByText('5')).toBeTruthy()
    expect(within(screen.getByTestId('stat-total')).getByText('17')).toBeTruthy()
    expect(within(screen.getByTestId('stat-total')).getByText('Total Watchlist')).toBeTruthy()
    expect(within(summary()).queryByText('Preview data')).toBeNull()
    expect(within(summary()).getByRole('link', { name: /Manage Watchlist/ }).getAttribute('href')).toBe('/watchlist')
  })

  it('shows loading placeholders (not zeros) until the request finishes', async () => {
    let resolve
    mockService.counts.mockReturnValue(new Promise((r) => (resolve = r)))
    renderProfile()
    expect(screen.getByLabelText('Loading Completed count')).toBeTruthy()
    expect(screen.getByLabelText('Loading Total Watchlist count')).toBeTruthy()
    expect(within(screen.getByTestId('stat-total')).queryByText('0')).toBeNull()
    resolve({ completed: 1, plan_to_watch: 1 })
    await waitFor(() => expect(within(screen.getByTestId('stat-total')).getByText('2')).toBeTruthy())
  })

  it('confirmed zeros are shown as 0 with an empty-watchlist hint linking to Discover', async () => {
    mockService.counts.mockResolvedValue({ completed: 0, plan_to_watch: 0, total: 0 })
    renderProfile()
    await waitFor(() => expect(within(screen.getByTestId('stat-total')).getByText('0')).toBeTruthy())
    expect(within(screen.getByTestId('stat-completed')).getByText('0')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Discover something to watch/ }).getAttribute('href')).toBe('/discover')
  })

  it('on failure shows an unavailable state with Retry and NO numbers (never a fake zero), and Retry recovers', async () => {
    const user = userEvent.setup()
    mockService.counts.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({ completed: 3, plan_to_watch: 4 })
    renderProfile()
    const alert = await screen.findByText('Watchlist counts are unavailable right now')
    expect(alert).toBeTruthy()
    expect(screen.queryByTestId('stat-total')).toBeNull()
    expect(within(summary()).queryByText('0')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Retry loading watchlist counts' }))
    await waitFor(() => expect(within(screen.getByTestId('stat-total')).getByText('7')).toBeTruthy())
  })
})
