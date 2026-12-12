import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { ContentCard } from './ContentCard'

afterEach(() => cleanup())

const base = {
  uid: 'movie:603',
  id: '603',
  tmdbId: 603,
  apiType: 'movie',
  title: 'The Matrix',
  year: 1999,
  contentType: 'Movie',
  genres: ['Action'],
  rating: 8.7,
  posterUrl: null,
  watchlistStatus: null
}

const renderCard = (props) =>
  render(
    <MemoryRouter>
      <ContentCard disableMotion {...props} />
    </MemoryRouter>
  )

describe('ContentCard (Phase 6 additions)', () => {
  it('shows the Plan to Watch badge only when explicitly enabled AND status is Plan to Watch, and never a Completed checkmark for it', () => {
    renderCard({ item: { ...base, watchlistStatus: 'Plan to Watch' } })
    expect(screen.queryByText('Plan to Watch')).toBeNull()
    cleanup()

    renderCard({ item: { ...base, watchlistStatus: 'Plan to Watch' }, showPlanBadge: true })
    expect(screen.getByText('Plan to Watch')).toBeTruthy()
    expect(screen.queryByText('Completed')).toBeNull()
    cleanup()

    renderCard({ item: { ...base, watchlistStatus: 'Completed' }, showPlanBadge: true })
    expect(screen.queryByText('Plan to Watch')).toBeNull()
    expect(screen.getByText('Completed')).toBeTruthy()
    cleanup()

    renderCard({ item: base, showPlanBadge: true })
    expect(screen.queryByText('Plan to Watch')).toBeNull()
    expect(screen.queryByText('Completed')).toBeNull()
  })

  it('disables the watchlist trigger while a write is in flight', () => {
    renderCard({ item: { ...base, watchlistBusy: true }, onWatchlistChange: vi.fn() })
    const btn = screen.getByRole('button', { name: /Watchlist action for The Matrix/ })
    expect(btn.disabled).toBe(true)
    expect(btn.getAttribute('aria-busy')).toBe('true')
  })

  it('keeps quick actions visible when alwaysShowActions is set', () => {
    const { container } = renderCard({ item: base, onWatchlistChange: vi.fn(), alwaysShowActions: true })
    expect(container.innerHTML).not.toContain('sm:opacity-0')
    cleanup()
    const hover = renderCard({ item: base, onWatchlistChange: vi.fn() })
    expect(hover.container.innerHTML).toContain('sm:opacity-0')
  })
})
