import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { WatchlistProvider } from '@/context/WatchlistProvider'
import { CompareSelectionProvider } from '@/context/CompareSelectionProvider'
import WatchlistPage from './WatchlistPage'

const { mockService, mockToast } = vi.hoisted(() => ({
  mockService: { list: vi.fn(), statuses: vi.fn(), upsert: vi.fn(), remove: vi.fn(), counts: vi.fn() },
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: mockService }))

function row(id, title, status, type = 'movie', genres = ['Drama', 'Crime', 'Thriller']) {
  return {
    id: `row-${type}-${id}`,
    user_id: 'user-1',
    content_id: `c-${type}-${id}`,
    status,
    updated_at: '2026-01-01T00:00:00Z',
    content: {
      id: `c-${type}-${id}`,
      tmdb_id: id,
      content_type: type,
      title,
      release_date: '2020-05-05',
      poster_path: null,
      tmdb_rating: 8.1,
      genres: genres.map((name) => ({ id: name, name }))
    }
  }
}

function Where() {
  const loc = useLocation()
  return <span data-testid="where">{loc.pathname + loc.search}</span>
}

function renderPage({ entry = '/watchlist', userId = 'user-1' } = {}) {
  return render(
    <AuthContext.Provider value={{ user: { id: userId } }}>
      <WatchlistProvider>
        <CompareSelectionProvider>
          <MemoryRouter initialEntries={[entry]}>
            <WatchlistPage />
            <Where />
          </MemoryRouter>
        </CompareSelectionProvider>
      </WatchlistProvider>
    </AuthContext.Provider>
  )
}

const cards = () => screen.queryAllByRole('article')
const tabCount = (name) => within(screen.getByRole('tab', { name: new RegExp(name) })).queryByText(/^\d+$/)

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
    takeRecords() {
      return []
    }
  }
  mockService.statuses.mockResolvedValue({})
  mockService.upsert.mockResolvedValue({ ok: true })
  mockService.remove.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
})

describe('WatchlistPage (Phase 6)', () => {
  it('has no preview data and shows loading skeletons then real counts per status and in total', async () => {
    const src = fs.readFileSync(
      path.resolve(path.dirname(fileURLToPath(import.meta.url)), './WatchlistPage.jsx'),
      'utf8'
    )
    expect(src).not.toContain('PREVIEW_')

    let resolveList
    mockService.list.mockReturnValue(new Promise((r) => (resolveList = r)))
    renderPage()
    expect(screen.getByText('Loading your titles')).toBeTruthy()
    expect(tabCount('Plan to Watch')).toBeNull() // skeleton, never a fake 0

    resolveList([
      row(1, 'Alpha', 'plan_to_watch'),
      row(2, 'Beta', 'plan_to_watch', 'tv'),
      row(3, 'Gamma', 'completed')
    ])
    await waitFor(() => expect(tabCount('Plan to Watch')?.textContent).toBe('2'))
    expect(tabCount('Completed')?.textContent).toBe('1')
    expect(screen.getByText('3 titles saved')).toBeTruthy()
    expect(mockService.list).toHaveBeenCalledTimes(1)
  })

  it('shows only Plan to Watch titles by default, no Completed checkmark there, with status, rating, year, type and two genres', async () => {
    mockService.list.mockResolvedValue([
      row(1, 'Alpha', 'plan_to_watch'),
      row(3, 'Gamma', 'completed', 'tv')
    ])
    renderPage()
    await waitFor(() => expect(cards()).toHaveLength(1))
    const card = cards()[0]
    expect(within(card).getByText('Alpha')).toBeTruthy()
    expect(within(card).getByText('Plan to Watch')).toBeTruthy()
    expect(within(card).queryByText('Completed')).toBeNull()
    expect(within(card).getByText('8.1')).toBeTruthy()
    expect(within(card).getByText('2020')).toBeTruthy()
    expect(within(card).getByText('Movie')).toBeTruthy()
    expect(within(card).getByText('Drama · Crime')).toBeTruthy() // first two only (server already sorts)
    expect(within(card).getByRole('button', { name: /Watchlist action for Alpha/ })).toBeTruthy()
  })

  it('switches to Completed (URL-persisted) and shows the Completed checkmark only there', async () => {
    const user = userEvent.setup()
    mockService.list.mockResolvedValue([
      row(1, 'Alpha', 'plan_to_watch'),
      row(3, 'Gamma', 'completed', 'tv')
    ])
    renderPage()
    await waitFor(() => expect(cards()).toHaveLength(1))
    await user.click(screen.getByRole('tab', { name: /Completed/ }))
    await waitFor(() => expect(within(cards()[0]).getByText('Gamma')).toBeTruthy())
    expect(within(cards()[0]).getByText('Completed')).toBeTruthy()
    expect(within(cards()[0]).queryByText('Plan to Watch')).toBeNull()
    expect(screen.getByTestId('where').textContent).toBe('/watchlist?tab=completed')
  })

  it('opens directly on the Completed tab from ?tab=completed', async () => {
    mockService.list.mockResolvedValue([row(3, 'Gamma', 'completed')])
    renderPage({ entry: '/watchlist?tab=completed' })
    await waitFor(() => expect(cards()).toHaveLength(1))
    expect(within(cards()[0]).getByText('Gamma')).toBeTruthy()
  })

  it('changes status in place: ONE upsert call, card moves sections and counts update', async () => {
    const user = userEvent.setup()
    mockService.list.mockResolvedValue([
      row(1, 'Alpha', 'plan_to_watch'),
      row(2, 'Beta', 'plan_to_watch'),
      row(3, 'Gamma', 'completed')
    ])
    renderPage()
    await waitFor(() => expect(cards()).toHaveLength(2))

    await user.click(within(cards()[0]).getByRole('button', { name: /Watchlist action for Alpha/ }))
    await user.click(await screen.findByRole('menuitem', { name: /^Completed/ }))

    await waitFor(() => expect(cards()).toHaveLength(1))
    expect(mockService.upsert).toHaveBeenCalledTimes(1)
    expect(mockService.upsert).toHaveBeenCalledWith('movie', 1, 'completed')
    expect(mockService.remove).not.toHaveBeenCalled()
    expect(tabCount('Plan to Watch')?.textContent).toBe('1')
    expect(tabCount('Completed')?.textContent).toBe('2')
    expect(mockToast.success).toHaveBeenCalledWith('Moved to Completed', expect.anything())

    await user.click(screen.getByRole('tab', { name: /Completed/ }))
    await waitFor(() => expect(cards()).toHaveLength(2))
  })

  it('rolls the UI back and shows an error toast when the database update fails', async () => {
    const user = userEvent.setup()
    mockService.list.mockResolvedValue([row(1, 'Alpha', 'plan_to_watch')])
    mockService.upsert.mockRejectedValueOnce(Object.assign(new Error('boom'), { status: 500 }))
    renderPage()
    await waitFor(() => expect(cards()).toHaveLength(1))

    await user.click(within(cards()[0]).getByRole('button', { name: /Watchlist action for Alpha/ }))
    await user.click(await screen.findByRole('menuitem', { name: /^Completed/ }))

    await waitFor(() => expect(mockToast.error).toHaveBeenCalledTimes(1))
    await waitFor(() => expect(cards()).toHaveLength(1))
    expect(tabCount('Plan to Watch')?.textContent).toBe('1')
    expect(tabCount('Completed')?.textContent).toBe('0')
    expect(mockToast.success).not.toHaveBeenCalled()
  })

  it('removes a title (one DELETE), updates counts, and Undo restores it with its previous status', async () => {
    const user = userEvent.setup()
    mockService.list.mockResolvedValue([row(1, 'Alpha', 'plan_to_watch'), row(2, 'Beta', 'plan_to_watch')])
    renderPage()
    await waitFor(() => expect(cards()).toHaveLength(2))

    await user.click(within(cards()[0]).getByRole('button', { name: /Watchlist action for Alpha/ }))
    await user.click(await screen.findByRole('menuitem', { name: /Remove from Watchlist/ }))

    await waitFor(() => expect(cards()).toHaveLength(1))
    expect(mockService.remove).toHaveBeenCalledTimes(1)
    expect(mockService.remove).toHaveBeenCalledWith('movie', 1)
    expect(tabCount('Plan to Watch')?.textContent).toBe('1')
    expect(screen.getByText('1 title saved')).toBeTruthy()

    const removedToast = mockToast.success.mock.calls.find(([msg]) => msg === 'Removed from Watchlist')
    expect(removedToast).toBeTruthy()
    await removedToast[1].action.onClick()

    await waitFor(() => expect(cards()).toHaveLength(2))
    expect(mockService.upsert).toHaveBeenCalledWith('movie', 1, 'plan_to_watch')
    expect(tabCount('Plan to Watch')?.textContent).toBe('2')
  })

  it('renders separate, section-specific empty states with a Discover action', async () => {
    const user = userEvent.setup()
    mockService.list.mockResolvedValue([])
    renderPage()
    await waitFor(() => expect(screen.getByText('Your Plan to Watch list is empty')).toBeTruthy())
    expect(screen.getByRole('link', { name: 'Browse Discover' }).getAttribute('href')).toBe('/discover')
    expect(tabCount('Plan to Watch')?.textContent).toBe('0')

    await user.click(screen.getByRole('tab', { name: /Completed/ }))
    await waitFor(() => expect(screen.getByText('Nothing marked Completed yet')).toBeTruthy())
    expect(screen.getByRole('link', { name: 'Browse Discover' }).getAttribute('href')).toBe('/discover')
    expect(screen.getByText('0 titles saved')).toBeTruthy()
  })

  it('shows a retryable error state when the list fails to load', async () => {
    const user = userEvent.setup()
    mockService.list.mockRejectedValueOnce(Object.assign(new Error('down'), { status: 503 }))
    mockService.list.mockResolvedValueOnce([row(1, 'Alpha', 'plan_to_watch')])
    renderPage()
    await waitFor(() => expect(screen.getByText('Unable to load your watchlist')).toBeTruthy())
    expect(screen.queryByText('0 titles saved')).toBeNull()
    await user.click(screen.getByRole('button', { name: /Try Again/ }))
    await waitFor(() => expect(cards()).toHaveLength(1))
  })

  it('pages large lists client-side with "Show more"', async () => {
    const user = userEvent.setup()
    mockService.list.mockResolvedValue(
      Array.from({ length: 50 }, (_, i) => row(i + 1, `Title ${i + 1}`, 'plan_to_watch'))
    )
    renderPage()
    await waitFor(() => expect(cards()).toHaveLength(48))
    expect(tabCount('Plan to Watch')?.textContent).toBe('50')
    await user.click(screen.getByRole('button', { name: /Show more \(2 remaining\)/ }))
    await waitFor(() => expect(cards()).toHaveLength(50))
  })

  it('never renders another account\'s rows: a different user triggers a fresh read', async () => {
    mockService.list.mockResolvedValueOnce([row(1, 'Alpha', 'plan_to_watch')])
    const view = renderPage({ userId: 'user-1' })
    await waitFor(() => expect(cards()).toHaveLength(1))

    mockService.list.mockResolvedValueOnce([row(9, 'Zulu', 'plan_to_watch')])
    view.rerender(
      <AuthContext.Provider value={{ user: { id: 'user-2' } }}>
        <WatchlistProvider>
          <CompareSelectionProvider>
            <MemoryRouter initialEntries={['/watchlist']}>
              <WatchlistPage />
            </MemoryRouter>
          </CompareSelectionProvider>
        </WatchlistProvider>
      </AuthContext.Provider>
    )
    await waitFor(() => expect(screen.getByText('Zulu')).toBeTruthy())
    expect(screen.queryByText('Alpha')).toBeNull()
    expect(mockService.list).toHaveBeenCalledTimes(2)
  })
})
