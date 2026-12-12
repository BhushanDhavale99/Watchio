import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AuthContext } from '@/context/authContext'
import { TopPicksProvider } from '@/context/TopPicksProvider'
import { TopPickPicker } from '@/components/top-picks/TopPickPicker'

const { mockTmdb, mockTopPicks, mockToast } = vi.hoisted(() => ({
  mockTmdb: { search: vi.fn() },
  mockTopPicks: {
    list: vi.fn(),
    add: vi.fn(),
    replace: vi.fn(),
    remove: vi.fn(),
    reorder: vi.fn()
  },
  mockToast: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('@/services/tmdbService', () => ({ tmdbService: mockTmdb }))
vi.mock('@/services/topPicksService', () => ({ topPicksService: mockTopPicks }))

const EXISTING = [
  {
    id: 'pk-1',
    content_id: 'c-1',
    rank: 1,
    content: { id: 'c-1', tmdb_id: 603, content_type: 'movie', title: 'The Matrix', release_date: '1999-03-31', tmdb_rating: 8.2 }
  }
]

function renderPicker(props) {
  return render(
    <AuthContext.Provider value={{ user: { id: 'u1' } }}>
      <TopPicksProvider>
        <TopPickPicker {...props} />
      </TopPicksProvider>
    </AuthContext.Provider>
  )
}

describe('TopPickPicker', () => {
  beforeEach(() => vi.clearAllMocks())
  afterEach(() => cleanup())

  it('ignores stale out-of-order search responses, disables existing Top 3 items, handles add, and keeps dialog open on replace error', async () => {
    mockTopPicks.list.mockResolvedValueOnce(EXISTING)

    let resolveFirstSearch
    mockTmdb.search
      .mockReturnValueOnce(new Promise((r) => (resolveFirstSearch = r)))
      .mockResolvedValueOnce({
        data: [
          { tmdb_id: 603, content_type: 'movie', title: 'The Matrix', release_date: '1999-03-31' },
          { tmdb_id: 1396, content_type: 'tv', title: 'Breaking Bad', release_date: '2008-01-20' }
        ]
      })

    const onOpenChange = vi.fn()
    renderPicker({ open: true, mode: 'add', rank: 2, onOpenChange })

    const input = screen.getByLabelText('Search Top 3 titles')
    fireEvent.change(input, { target: { value: 'old query' } })
    await waitFor(() => expect(mockTmdb.search).toHaveBeenCalledTimes(1))

    // Second search supersedes first BEFORE first resolves
    fireEvent.change(input, { target: { value: 'breaking' } })
    await waitFor(() => expect(mockTmdb.search).toHaveBeenCalledTimes(2))

    // Older search returns late -> must be ignored cleanly
    resolveFirstSearch({
      data: [{ tmdb_id: 999, content_type: 'movie', title: 'Stale Old Movie', release_date: '1990-01-01' }]
    })

    const resultsList = await screen.findByRole('list', { name: 'Top 3 search results' })
    expect(within(resultsList).queryByText('Stale Old Movie')).toBeNull()

    // Already in Top 3 is disabled with explicit badge
    expect(within(resultsList).getByRole('button', { name: /The Matrix/i }).disabled).toBe(true)
    expect(within(resultsList).getByText('Already in your Top 3')).toBeTruthy()

    // Clicking Breaking Bad calls add() with apiType + tmdbId and closes dialog on success
    mockTopPicks.add.mockResolvedValueOnce([
      EXISTING[0],
      {
        id: 'pk-2',
        content_id: 'c-2',
        rank: 2,
        content: { id: 'c-2', tmdb_id: 1396, content_type: 'tv', title: 'Breaking Bad', release_date: '2008-01-20' }
      }
    ])
    fireEvent.click(within(resultsList).getByRole('button', { name: /Breaking Bad/i }))
    await waitFor(() => expect(mockTopPicks.add).toHaveBeenCalledWith({ apiType: 'tv', tmdbId: 1396 }))
    expect(onOpenChange).toHaveBeenCalledWith(false)

    // Replace failure keeps dialog open and displays error inside modal
    cleanup()
    mockTopPicks.list.mockResolvedValueOnce(EXISTING)
    mockTmdb.search.mockResolvedValueOnce({
      data: [{ tmdb_id: 27205, content_type: 'movie', title: 'Inception', release_date: '2010-07-16' }]
    })
    mockTopPicks.replace.mockRejectedValueOnce(
      Object.assign(new Error('Already picked elsewhere.'), { status: 409, payload: { error: 'DuplicatePick' } })
    )
    const onReplaceOpenChange = vi.fn()
    renderPicker({ open: true, mode: 'replace', rank: 1, onOpenChange: onReplaceOpenChange })

    fireEvent.change(screen.getByLabelText('Search Top 3 titles'), { target: { value: 'inception' } })
    const repList = await screen.findByRole('list', { name: 'Top 3 search results' })
    fireEvent.click(within(repList).getByRole('button', { name: /Inception/i }))

    await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('This title is already in your Top 3.'))
    expect(onReplaceOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('displays No results found state cleanly', async () => {
    mockTopPicks.list.mockResolvedValueOnce([])
    mockTmdb.search.mockResolvedValueOnce({ data: [] })

    renderPicker({ open: true, mode: 'add', rank: 1, onOpenChange: vi.fn() })
    fireEvent.change(screen.getByLabelText('Search Top 3 titles'), { target: { value: 'zzzzzunknown' } })

    await waitFor(() => expect(screen.getByText(/No results found/i)).toBeTruthy())
  })
})
