import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { ContentCard } from './ContentCard'

afterEach(() => {
  cleanup()
})

const baseItem = {
  uid: 'movie:603',
  id: '603',
  tmdbId: 603,
  apiType: 'movie',
  title: 'The Matrix',
  year: 1999,
  contentType: 'Movie',
  genres: ['Action', 'Sci-Fi'],
  rating: 8.7,
  posterUrl: null,
  watchlistStatus: null
}

describe('ContentCard', () => {
  it('shows Completed badge strictly for Completed status and uses SVG fallback poster when posterUrl is missing', () => {
    const view = render(
      <MemoryRouter>
        <ContentCard item={baseItem} disableMotion />
      </MemoryRouter>
    )

    expect(screen.queryByText('Completed')).toBeNull()
    const img = screen.getByRole('img', { name: /The Matrix \(1999\) poster/ })
    expect(img.getAttribute('src')).toMatch(/^data:image\/svg\+xml/)

    view.rerender(
      <MemoryRouter>
        <ContentCard item={{ ...baseItem, watchlistStatus: 'Plan to Watch' }} disableMotion />
      </MemoryRouter>
    )
    expect(screen.queryByText('Completed')).toBeNull()

    view.rerender(
      <MemoryRouter>
        <ContentCard item={{ ...baseItem, watchlistStatus: 'Completed' }} disableMotion />
      </MemoryRouter>
    )
    expect(screen.getByText('Completed')).toBeTruthy()
  })

  it('triggers onWatchlistChange menu options and onQuickCompare toggles cleanly', async () => {
    const user = userEvent.setup()
    const onWatchlistChange = vi.fn()
    const onQuickCompare = vi.fn()

    render(
      <MemoryRouter>
        <ContentCard
          item={{ ...baseItem, watchlistStatus: 'Plan to Watch' }}
          onWatchlistChange={onWatchlistChange}
          onQuickCompare={onQuickCompare}
          isCompareSelected
          disableMotion
        />
      </MemoryRouter>
    )

    expect(screen.getByText('Compare Selected')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Watchlist action for The Matrix/ }))
    await user.click(screen.getByRole('menuitem', { name: /Completed/ }))
    expect(onWatchlistChange).toHaveBeenCalledWith(expect.objectContaining({ uid: 'movie:603' }), 'completed')

    await user.click(screen.getByRole('button', { name: /Watchlist action for The Matrix/ }))
    await user.click(screen.getByRole('menuitem', { name: /Remove from Watchlist/ }))
    expect(onWatchlistChange).toHaveBeenCalledWith(expect.objectContaining({ uid: 'movie:603' }), null)

    await user.click(screen.getByRole('button', { name: /Deselect The Matrix for comparison/ }))
    expect(onQuickCompare).toHaveBeenCalledTimes(1)
  })
})
