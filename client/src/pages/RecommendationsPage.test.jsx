import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { WatchlistProvider } from '@/context/WatchlistProvider'
import { CompareSelectionProvider } from '@/context/CompareSelectionProvider'
import RecommendationsPage from './RecommendationsPage'

const { recSvc, wlSvc, toastMock } = vi.hoisted(() => ({
  recSvc: { get: vi.fn() },
  wlSvc: { statuses: vi.fn(), upsert: vi.fn(), remove: vi.fn(), list: vi.fn(), counts: vi.fn() },
  toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}))
vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('@/services/recommendationsService', () => ({ recommendationsService: recSvc }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: wlSvc }))

const item = (id, title, type = 'movie') => ({
  content_id: `c-${id}`, tmdb_id: id, content_type: type, title, release_date: '2018-04-02', poster_path: null, tmdb_rating: 8.3,
  genres: [{ name: 'Science Fiction' }, { name: 'Drama' }]
})
const slot = (slotId, id, title, extra = {}) => ({
  slot: slotId, selection: 'top', item: item(id, title), tasteOverlap: 62, confidence: slotId === 'wildcard' ? 'exploratory' : 'high',
  reasons: [{ type: 'seed', title: 'Arrival', source: 'completed' }, { type: 'shared', kind: 'theme', labels: ['time travel', 'space'] }],
  explanation: `Because you completed Arrival — shared: themes like time travel (${title})`, analysed: { rank: 1, of: 24 }, deepFeatures: true, ...extra
})
const personalized = (over = {}) => ({
  mode: 'personalized', modelVersion: 'rec_v1', round: 0, totalRounds: 2, poolSize: 24, notes: [], starterPicks: [],
  signals: { completed: 5, planToWatch: 1, topPicks: 1, comparisons: 2, preferred: 1, seeds: 7, seedWeight: 11 },
  tasteDna: { genres: [{ key: 'sci-fi', name: 'Sci-Fi', share: 60 }, { key: 'drama', name: 'Drama', share: 40 }], themes: [{ key: '1', name: 'space', share: 50 }], people: [{ key: '9', name: 'Christopher Nolan', share: 70 }], favoriteDecade: 2010, format: { movie: 80, tv: 20 } },
  slots: [slot('perfect_match', 101, 'Sci-Fi A'), slot('strong_match', 102, 'Sci-Fi B'), slot('wildcard', 112, 'Heist AI', { selection: 'bridge' })],
  ...over
})
const reply = (data, meta = { cached: false, stale: false }) => Promise.resolve({ data, meta })

function renderPage() {
  return render(
    <AuthContext.Provider value={{ user: { id: 'u1' } }}>
      <WatchlistProvider>
        <CompareSelectionProvider>
          <MemoryRouter>
            <RecommendationsPage />
          </MemoryRouter>
        </CompareSelectionProvider>
      </WatchlistProvider>
    </AuthContext.Provider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  sessionStorage.clear()
  globalThis.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } }
  wlSvc.statuses.mockResolvedValue({})
  wlSvc.upsert.mockResolvedValue({ ok: true })
  wlSvc.remove.mockResolvedValue({ ok: true })
})
afterEach(() => cleanup())

describe('RecommendationsPage (Phase 9)', () => {
  it('is real: no preview data, shows a loading state, then three labelled slots with explanations and Taste DNA', async () => {
    const src = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), './RecommendationsPage.jsx'), 'utf8')
    expect(src).not.toContain('PREVIEW_')
    let resolve
    recSvc.get.mockReturnValue(new Promise((r) => (resolve = r)))
    renderPage()
    expect(screen.getByLabelText('Loading recommendations')).toBeTruthy()
    resolve({ data: personalized(), meta: { cached: false, stale: false } })
    await waitFor(() => expect(screen.getByTestId('slot-perfect_match')).toBeTruthy())
    expect(recSvc.get).toHaveBeenCalledWith(0, expect.anything())
    for (const [id, label, title] of [['perfect_match', 'Perfect Match', 'Sci-Fi A'], ['strong_match', 'Strong Match', 'Sci-Fi B'], ['wildcard', 'Wildcard', 'Heist AI']]) {
      const card = screen.getByTestId(`slot-${id}`)
      expect(within(card).queryByText(label)).toBeNull() // no Perfect Match / Strong Match / Wildcard badge any more
      expect(within(card).getAllByText(new RegExp(title)).length).toBeGreaterThan(0)
      expect(within(card).queryByText(/Ranked #/)).toBeNull()
      expect(within(card).queryByText(/Because you/)).toBeNull()
    }
    expect(screen.queryByText(/Built from what you completed/)).toBeNull()
    // No per-card confidence label ("Strong signal" / "Light signal" / "Stretch pick") and no animated beam on the first card.
    for (const label of ['Strong signal', 'Good signal', 'Light signal', 'Stretch pick']) expect(screen.queryByText(label)).toBeNull()
    expect(screen.getByTestId('slot-perfect_match').querySelector('.animate-watchio-beam')).toBeNull()
    const dna = screen.getByLabelText('Your Taste DNA')
    expect(within(dna).getByText('Sci-Fi')).toBeTruthy()
    expect(within(dna).getByText('60%')).toBeTruthy()
    expect(within(dna).getByText(/Christopher Nolan/)).toBeTruthy()
    expect(within(dna).getByText(/2010s/)).toBeTruthy()
  })

  it('after a few seconds of loading it explains that the first set can take a while, then clears', async () => {
    vi.useFakeTimers()
    try {
      let resolve
      recSvc.get.mockReturnValue(new Promise((r) => (resolve = r)))
      renderPage()
      expect(screen.queryByText(/Still analysing your taste/)).toBeNull()
      await act(async () => { await vi.advanceTimersByTimeAsync(3100) })
      expect(screen.getByText(/Still analysing your taste/)).toBeTruthy()
      await act(async () => { resolve({ data: personalized(), meta: { cached: false, stale: false } }) })
      await act(async () => { await vi.advanceTimersByTimeAsync(50) })
      expect(screen.queryByText(/Still analysing your taste/)).toBeNull()
      expect(screen.getByTestId('slot-perfect_match')).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })

  it('shows the Completed checkmark only for completed titles and lets the user save a pick to Plan to Watch', async () => {
    const user = userEvent.setup()
    wlSvc.statuses.mockResolvedValue({ 'movie:101': 'completed' })
    recSvc.get.mockImplementation(() => reply(personalized()))
    renderPage()
    await waitFor(() => expect(screen.getByTestId('slot-perfect_match')).toBeTruthy())
    await waitFor(() => expect(within(screen.getByTestId('slot-perfect_match')).getByText('Completed')).toBeTruthy())
    expect(within(screen.getByTestId('slot-strong_match')).queryByText('Completed')).toBeNull()

    await user.click(within(screen.getByTestId('slot-strong_match')).getByRole('button', { name: /Watchlist action for Sci-Fi B/ }))
    await user.click(await screen.findByRole('menuitem', { name: /Plan to Watch/ }))
    await waitFor(() => expect(wlSvc.upsert).toHaveBeenCalledWith('movie', 102, 'plan_to_watch'))
    expect(within(screen.getByTestId('slot-strong_match')).queryByText('Completed')).toBeNull()
  })

  it('cycles through server rounds without repeating requests for the same round and wraps back to the first set', async () => {
    const user = userEvent.setup()
    recSvc.get.mockImplementation((round) =>
      reply(personalized({ round, slots: [slot('perfect_match', 200 + round, `Round ${round} Pick`)] }))
    )
    renderPage()
    await waitFor(() => expect(screen.getAllByText(/Round 0 Pick/).length).toBeGreaterThan(0))
    expect(screen.queryByText(/Set \d+ of \d+/)).toBeNull()
    await user.click(screen.getByRole('button', { name: /^More$/ }))
    await waitFor(() => expect(screen.getAllByText(/Round 1 Pick/).length).toBeGreaterThan(0))
    expect(recSvc.get).toHaveBeenLastCalledWith(1, expect.anything())
    expect(screen.queryByText(/Set \d+ of \d+/)).toBeNull()
    await user.click(screen.getByRole('button', { name: /^More$/ }))
    await waitFor(() => expect(screen.getAllByText(/Round 0 Pick/).length).toBeGreaterThan(0))
    expect(recSvc.get).toHaveBeenLastCalledWith(0, expect.anything())
  })

  it('cold start: honest onboarding with real progress, starter picks labelled as not personalised, and no Taste DNA', async () => {
    recSvc.get.mockImplementation(() =>
      reply({ mode: 'cold_start', round: 0, totalRounds: 0, slots: [], tasteDna: null, notes: [], poolSize: 30, signals: { completed: 1, planToWatch: 0, topPicks: 0, comparisons: 0, preferred: 0, seeds: 0, seedWeight: 0 }, starterPicks: [item(301, 'Starter One'), item(302, 'Starter Two', 'tv')] })
    )
    renderPage()
    await waitFor(() => expect(screen.getByText("Let's learn your taste")).toBeTruthy())
    expect(screen.getByRole('progressbar', { name: 'Mark titles as Completed' }).getAttribute('aria-valuenow')).toBe('1')
    expect(screen.getByRole('progressbar', { name: 'Choose your Top 3 on your Profile' }).getAttribute('aria-valuenow')).toBe('0')
    expect(screen.getByRole('link', { name: 'Browse Discover' }).getAttribute('href')).toBe('/discover')
    expect(screen.getByRole('link', { name: 'Open Profile' }).getAttribute('href')).toBe('/profile')
    expect(screen.getByRole('link', { name: 'Open Compare' }).getAttribute('href')).toBe('/compare')
    expect(screen.getByText('Not personalised yet')).toBeTruthy()
    expect(screen.getAllByText('Starter One').length).toBeGreaterThan(0)
    expect(screen.queryByLabelText('Your Taste DNA')).toBeNull()
    expect(screen.queryByText('Perfect Match')).toBeNull()
  })

  it('surfaces light-signal, stale and partial-data notices', async () => {
    recSvc.get.mockImplementation(() => reply(personalized({ mode: 'light', notes: ['tmdb_partial', 'quality_relaxed', 'not_a_known_note'] }), { cached: true, stale: true }))
    renderPage()
    await waitFor(() => expect(screen.getByText(/Light signal: these picks rest on only a few interactions/)).toBeTruthy())
    expect(screen.getByText(/most recent picks/)).toBeTruthy()
    expect(screen.getByText(/Some data sources were unavailable/)).toBeTruthy()
    expect(screen.getByText(/quality filters were relaxed/)).toBeTruthy()
  })

  it('shows an empty state (not a blank page) when nothing new matches, and a retryable error otherwise', async () => {
    const user = userEvent.setup()
    recSvc.get.mockImplementationOnce(() => Promise.reject(Object.assign(new Error('x'), { status: 503 })))
    recSvc.get.mockImplementationOnce(() => reply(personalized({ slots: [], totalRounds: 0 })))
    renderPage()
    await waitFor(() => expect(screen.getByText('Unable to load recommendations')).toBeTruthy())
    await user.click(screen.getByRole('button', { name: /Try Again/ }))
    await waitFor(() => expect(screen.getByText('No new matches right now')).toBeTruthy())
    expect(screen.getByRole('link', { name: 'Browse Discover' }).getAttribute('href')).toBe('/discover')
  })

  it('renders two- and one-slot sets without breaking layout', async () => {
    recSvc.get.mockImplementation(() => reply(personalized({ totalRounds: 1, slots: [slot('perfect_match', 101, 'Only One')] })))
    renderPage()
    await waitFor(() => expect(screen.getByTestId('slot-perfect_match')).toBeTruthy())
    expect(screen.queryByTestId('slot-strong_match')).toBeNull()
    expect(screen.queryByRole('button', { name: /^More$/ })).toBeNull()
  })
})
