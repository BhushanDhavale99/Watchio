import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { CompareSelectionProvider } from '@/context/CompareSelectionProvider'
import { ComparePage } from '@/pages/ComparePage'
import { STORAGE_KEYS } from '@/config/constants'

const { mockTmdb, mockComparison, mockToast } = vi.hoisted(() => ({
  mockTmdb: {
    search: vi.fn(),
    tvDetails: vi.fn(),
    movieDetails: vi.fn()
  },
  mockComparison: {
    run: vi.fn(),
    setPersonalChoice: vi.fn()
  },
  mockToast: {
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn()
  }
}))

vi.mock('sonner', () => ({ toast: mockToast }))
vi.mock('@/services/tmdbService', () => ({ tmdbService: mockTmdb }))
vi.mock('@/services/comparisonService', () => ({ comparisonService: mockComparison }))

function renderComparePage() {
  return render(
    <MemoryRouter>
      <AuthContext.Provider value={{ user: { id: 'user-1', email: 'u@watchio.test' }, status: 'authenticated' }}>
        <CompareSelectionProvider>
          <ComparePage />
        </CompareSelectionProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  )
}

function makeServerResult({
  id = 'cmp-uuid-1',
  calculatedResult = 'a_wins',
  scoreA = 85.4,
  scoreB = 73.1,
  userChoice = null,
  reason = null,
  mode = 'movie_vs_movie'
} = {}) {
  const isSeason = mode === 'season_vs_season'
  const isTv = mode === 'tv_vs_tv'
  return {
    comparison: {
      id,
      comparison_type: mode,
      calculated_result: calculatedResult,
      first_score: scoreA,
      second_score: scoreB,
      scoring_profile_version: isSeason ? 'season_v1' : isTv ? 'tv_v1' : 'movie_v1',
      user_choice: userChoice,
      factor_breakdown: {
        coverage:
          calculatedResult === 'insufficient_data'
            ? { available_weight: 0, total_weight: 100, percent: 0 }
            : { available_weight: 80, total_weight: 100, percent: 80 },
        thresholds: { min_coverage_percent: 40, tie_points: 1 },
        reason,
        attribution: ['Ratings data: TMDB.', 'IMDb, Metacritic and Rotten Tomatoes ratings via OMDb.'],
        descriptive: {
          a: { release_year: 1999, runtime: 136, popularity: 91.5, awards: 'Won 4 Oscars' },
          b: { release_year: 2010, runtime: 148, popularity: 88.2, awards: null }
        },
        factors: [
          {
            id: 'audience_tmdb',
            name: 'Audience rating (TMDB)',
            source: 'TMDB',
            weight: 40,
            status: 'available',
            score_a: 8.15,
            score_b: 7.36,
            detail_a: { raw: 8.2, adjusted: 8.15, votes: 25000 },
            detail_b: { raw: 7.4, adjusted: 7.36, votes: 14000 }
          },
          {
            id: 'critics_metascore',
            name: 'Critical reception (Metacritic)',
            source: 'Metacritic via OMDb',
            weight: 20,
            status: 'excluded',
            score_a: null,
            score_b: null,
            reason: 'Item B: No rating available'
          },
          {
            id: 'awards',
            name: 'Awards / recognition',
            source: null,
            weight: 0,
            status: 'not_scorable',
            score_a: null,
            score_b: null,
            reason: 'No reliable structured public data source is available for this category.'
          }
        ]
      }
    },
    items: isSeason
      ? [
          {
            title: 'Breaking Bad',
            parentSeriesTitle: 'Breaking Bad',
            seasonNumber: 0,
            seasonName: 'Specials',
            year: 2009,
            posterPath: '/s0.jpg'
          },
          {
            title: 'Breaking Bad',
            parentSeriesTitle: 'Breaking Bad',
            seasonNumber: 4,
            seasonName: 'Season 4',
            year: 2011,
            posterPath: '/s4.jpg'
          }
        ]
      : [
          { title: 'The Matrix', year: 1999, contentType: 'Movie', posterPath: '/matrix.jpg', tmdbId: 603 },
          { title: 'Inception', year: 2010, contentType: 'Movie', posterPath: '/inception.jpg', tmdbId: 27205 }
        ]
  }
}

describe('ComparePage (Phase 7)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('omits the Comparison Engine badge, intro paragraph, and visible Contender A/B labels while keeping the heading', () => {
    renderComparePage()

    expect(screen.getByRole('heading', { name: 'Compare Head to Head' })).toBeTruthy()
    expect(screen.queryByText(/Watchio Comparison Engine/i)).toBeNull()
    expect(screen.queryByText(/Compare two Movies, two TV Series/i)).toBeNull()
    expect(screen.queryByText(/Contender A/i)).toBeNull()
    expect(screen.queryByText(/Contender B/i)).toBeNull()

    fireEvent.click(screen.getByRole('tab', { name: /tv series vs tv series/i }))
    expect(screen.queryByText(/Contender A/i)).toBeNull()
    expect(screen.queryByText(/Contender B/i)).toBeNull()
  })

  it('never references PREVIEW_ fixtures or previewData in ComparePage.jsx', () => {
    const pagePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'ComparePage.jsx')
    const source = fs.readFileSync(pagePath, 'utf8')
    expect(source).not.toMatch(/PREVIEW_/)
    expect(source).not.toMatch(/previewData/)
  })

  it('mounts exactly one RadialRushBackground driven by charging/clash only and unmounts cleanly', () => {
    const pagePath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), 'ComparePage.jsx')
    const source = fs.readFileSync(pagePath, 'utf8')
    expect(source).toContain("const radialRushActive = battle.phase === 'charging' || battle.phase === 'clash'")
    expect(source).toContain('<RadialRushBackground battle={radialRushActive} stormVignette={false} scrim />')

    const { container, unmount } = renderComparePage()
    const canvases = container.querySelectorAll('canvas[aria-hidden="true"]')
    expect(canvases).toHaveLength(1)
    expect(canvases[0].className).toContain('pointer-events-none')
    expect(canvases[0].style.zIndex).toBe('0')

    const scrim = container.querySelector('div[aria-hidden="true"]')
    expect(scrim).toBeTruthy()
    expect(scrim.className).toContain('pointer-events-none')
    expect(scrim.style.zIndex).toBe('1')
    expect(container.querySelector('.relative.z-10')).toBeTruthy()

    unmount()
    expect(container.querySelectorAll('canvas')).toHaveLength(0)
  })

  it('pre-fills from Compare tray, enables Battle only when valid, never auto-starts, and clears incompatible items on mode switch', () => {
    sessionStorage.setItem(
      STORAGE_KEYS.compareSelection,
      JSON.stringify([
        { uid: 'movie:603', id: '603', contentType: 'Movie', title: 'The Matrix', year: 1999 },
        { uid: 'movie:27205', id: '27205', contentType: 'Movie', title: 'Inception', year: 2010 }
      ])
    )

    renderComparePage()

    expect(screen.getAllByText('The Matrix').length).toBeGreaterThan(0)
    expect(screen.getAllByText('Inception').length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: /^battle$/i }).disabled).toBe(false)
    expect(mockComparison.run).not.toHaveBeenCalled()

    // Switching to TV Series vs TV Series drops Movie items and disables Battle
    fireEvent.click(screen.getByRole('tab', { name: /tv series vs tv series/i }))
    expect(screen.queryByText('The Matrix')).toBeNull()
    expect(screen.getByRole('button', { name: /^battle$/i }).disabled).toBe(true)
  })

  it('runs movie battle manually, displays breakdown/attribution/personal-choice, supports replay (0 fetches), and resets cleanly', async () => {
    mockTmdb.search.mockResolvedValue({
      data: [
        { tmdb_id: 603, content_type: 'movie', title: 'The Matrix', release_date: '1999-03-31', tmdb_rating: 8.2 },
        { tmdb_id: 27205, content_type: 'movie', title: 'Inception', release_date: '2010-07-16', tmdb_rating: 8.4 }
      ]
    })
    mockComparison.run.mockResolvedValue(makeServerResult())
    mockComparison.setPersonalChoice
      .mockResolvedValueOnce({ ...makeServerResult().comparison, user_choice: 'b' })
      .mockResolvedValueOnce({ ...makeServerResult().comparison, user_choice: null })

    renderComparePage()
    const battleBtn = screen.getByRole('button', { name: /^battle$/i })
    expect(battleBtn.disabled).toBe(true)

    // Select Movie A via debounced search
    fireEvent.change(screen.getByLabelText('Search Contender A'), { target: { value: 'matrix' } })
    await waitFor(() => expect(mockTmdb.search).toHaveBeenCalledTimes(1))
    const listA = await screen.findByRole('list', { name: /Contender A search results/i })
    fireEvent.click(within(listA).getByRole('button', { name: /The Matrix/i }))
    expect(battleBtn.disabled).toBe(true)

    // Select Movie B -> disables already-selected Matrix, selecting Inception does NOT auto-start battle
    fireEvent.change(screen.getByLabelText('Search Contender B'), { target: { value: 'inception' } })
    await waitFor(() => expect(mockTmdb.search).toHaveBeenCalledTimes(2))
    const listB = await screen.findByRole('list', { name: /Contender B search results/i })
    expect(within(listB).getByRole('button', { name: /The Matrix/i }).disabled).toBe(true)
    fireEvent.click(within(listB).getByRole('button', { name: /Inception/i }))

    expect(battleBtn.disabled).toBe(false)
    expect(mockComparison.run).not.toHaveBeenCalled()

    // Start battle manually
    fireEvent.click(battleBtn)
    await waitFor(() => expect(mockComparison.run).toHaveBeenCalledTimes(1))
    expect(mockComparison.run).toHaveBeenCalledWith({
      comparison_type: 'movie_vs_movie',
      first: { content_type: 'movie', tmdb_id: 603 },
      second: { content_type: 'movie', tmdb_id: 27205 }
    })

    // Skip animation to view results immediately
    const skipBtn = await screen.findByRole('button', { name: /skip/i })
    fireEvent.click(skipBtn)

    await waitFor(() => expect(screen.getByText(/Factor Breakdown/i)).toBeTruthy())
    expect(screen.queryByText('Available')).toBeNull()
    expect(screen.queryByText('Excluded')).toBeNull()
    expect(screen.queryByText('Not Scorable')).toBeNull()
    expect(screen.getByText('Audience rating (TMDB)')).toBeTruthy()
    expect(screen.getByText('50% effective (base 40%)')).toBeTruthy()
    expect(screen.getByText('Sources used: TMDB.')).toBeTruthy()
    expect(screen.queryByText(/via OMDb/)).toBeNull()
    expect(screen.queryByText('Critical reception (Metacritic)')).toBeNull()
    expect(screen.queryByText(/Item B: No rating available/)).toBeNull()
    expect(screen.queryByText('Awards / recognition')).toBeNull()

    // Scores and verdict remain intact
    expect(screen.getAllByText('85.4').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('73.1').length).toBeGreaterThanOrEqual(1)

    // Complete descriptive rows show; incomplete row (Awards only on A) is hidden with no em-dash placeholder
    expect(screen.getByText('Release Year')).toBeTruthy()
    expect(screen.getByText('Runtime')).toBeTruthy()
    expect(screen.getByText('TMDB Popularity')).toBeTruthy()
    expect(screen.queryByText('Awards & Nominations')).toBeNull()
    expect(screen.queryByText('—')).toBeNull()

    // Personal choice never preselected
    const prefGroup = screen.getByRole('group', { name: /personal preference choice/i })
    for (const btn of within(prefGroup).getAllByRole('button')) {
      expect(btn.getAttribute('aria-pressed')).toBe('false')
    }

    fireEvent.click(within(prefGroup).getByRole('button', { name: /Inception/i }))
    await waitFor(() => expect(mockComparison.setPersonalChoice).toHaveBeenCalledWith('cmp-uuid-1', 'b'))
    expect(within(prefGroup).getByRole('button', { name: /Inception/i }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: /clear preference/i }))
    await waitFor(() => expect(mockComparison.setPersonalChoice).toHaveBeenCalledWith('cmp-uuid-1', null))

    // Replay triggers animation without another backend call
    fireEvent.click(screen.getAllByRole('button', { name: /replay battle/i })[0])
    expect(mockComparison.run).toHaveBeenCalledTimes(1)

    // Skip & New comparison resets workspace
    fireEvent.click(await screen.findByRole('button', { name: /skip/i }))
    await waitFor(() => expect(screen.getByRole('button', { name: /new comparison/i })).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: /new comparison/i }))
    expect(screen.getByRole('button', { name: /^battle$/i }).disabled).toBe(true)
  })

  it('supports Season vs Season with Season 0 Specials and displays parent TV series on both season cards', async () => {
    mockTmdb.search.mockResolvedValue({
      data: [{ tmdb_id: 1396, content_type: 'tv', title: 'Breaking Bad', release_date: '2008-01-20', tmdb_rating: 8.9 }]
    })
    mockTmdb.tvDetails.mockResolvedValue({
      data: {
        tmdb_id: 1396,
        content_type: 'tv',
        title: 'Breaking Bad',
        release_date: '2008-01-20',
        seasons: [
          { id: 's0', season_number: 0, name: 'Specials', episode_count: 8, tmdb_rating: 7.5 },
          { id: 's4', season_number: 4, name: 'Season 4', episode_count: 13, tmdb_rating: 9.2 }
        ]
      }
    })
    mockComparison.run.mockResolvedValue(
      makeServerResult({ mode: 'season_vs_season', calculatedResult: 'insufficient_data', scoreA: null, scoreB: null, reason: 'Coverage below 40%' })
    )

    renderComparePage()
    fireEvent.click(screen.getByRole('tab', { name: /season vs season/i }))

    fireEvent.change(screen.getByLabelText('Search TV series'), { target: { value: 'Breaking' } })
    await waitFor(() => expect(mockTmdb.search).toHaveBeenCalledTimes(1))
    const seriesList = await screen.findByRole('list', { name: /TV series results/i })
    fireEvent.click(within(seriesList).getByRole('button', { name: /Breaking Bad/i }))

    await waitFor(() => expect(mockTmdb.tvDetails).toHaveBeenCalledWith(1396, expect.any(AbortSignal)))

    const listSeasonA = await screen.findByRole('list', { name: /Season A options for Breaking Bad/i })
    const listSeasonB = await screen.findByRole('list', { name: /Season B options for Breaking Bad/i })

    fireEvent.click(within(listSeasonA).getByRole('button', { name: /Specials/i }))
    expect(within(listSeasonB).getByRole('button', { name: /Specials/i }).disabled).toBe(true)
    fireEvent.click(within(listSeasonB).getByRole('button', { name: /Season 4/i }))

    // Parent series name appears visibly on both Season A and Season B cards
    expect(screen.getAllByText('Breaking Bad').length).toBeGreaterThanOrEqual(3)

    fireEvent.click(screen.getByRole('button', { name: /^battle$/i }))
    await waitFor(() =>
      expect(mockComparison.run).toHaveBeenCalledWith({
        comparison_type: 'season_vs_season',
        first: { content_type: 'tv', tmdb_id: 1396 },
        second: { content_type: 'tv', tmdb_id: 1396 },
        first_season_number: 0,
        second_season_number: 4
      })
    )

    fireEvent.click(await screen.findByRole('button', { name: /skip/i }))
    await waitFor(() => expect(screen.getByText('NO CONTEST')).toBeTruthy())
    expect(screen.getByText(/No Contest — Insufficient Data/i)).toBeTruthy()
    expect(screen.queryByText('Excluded')).toBeNull()
    expect(screen.queryByText('Not Scorable')).toBeNull()
    expect(screen.queryByText('Critical reception (Metacritic)')).toBeNull()
    expect(screen.queryByText('Awards / recognition')).toBeNull()
    expect(screen.queryByText('Score A')).toBeNull()
    expect(screen.queryByText('—')).toBeNull()
  })

  it('shows ErrorState and re-enables Battle with no winner UI when the comparison API rejects', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.compareSelection,
      JSON.stringify([
        { uid: 'movie:603', id: '603', contentType: 'Movie', title: 'The Matrix', year: 1999 },
        { uid: 'movie:27205', id: '27205', contentType: 'Movie', title: 'Inception', year: 2010 }
      ])
    )
    mockComparison.run.mockRejectedValue(new Error('Backend comparison error'))

    renderComparePage()
    fireEvent.click(screen.getByRole('button', { name: /^battle$/i }))

    await waitFor(() => expect(screen.getByRole('alert')).toBeTruthy())
    expect(screen.getByText(/Comparison failed/i)).toBeTruthy()
    expect(screen.queryByText('VICTORY')).toBeNull()
    expect(screen.getByRole('button', { name: /^battle$/i }).disabled).toBe(false)
  })

  it('in TV Series vs TV Series hides unavailable factors and incomplete metadata while keeping complete rows and scores', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.compareSelection,
      JSON.stringify([
        { uid: 'tv:1396', id: '1396', contentType: 'TV Series', title: 'Breaking Bad', year: 2008 },
        { uid: 'tv:1399', id: '1399', contentType: 'TV Series', title: 'Game of Thrones', year: 2011 }
      ])
    )
    mockComparison.run.mockResolvedValue({
      comparison: {
        id: 'cmp-tv-1',
        comparison_type: 'tv_vs_tv',
        calculated_result: 'a_wins',
        first_score: 91.2,
        second_score: 84.5,
        scoring_profile_version: 'tv_v1',
        user_choice: null,
        factor_breakdown: {
          coverage: { available_weight: 80, total_weight: 100, percent: 80 },
          thresholds: { min_coverage_percent: 40, tie_points: 1 },
          reason: null,
          attribution: ['Ratings data: TMDB.', 'IMDb ratings via OMDb.'],
          descriptive: {
            a: { release_year: 2008, runtime: 47, seasons_count: 5, episodes_count: 62, awards: 'Won 2 Golden Globes' },
            b: { release_year: 2011, runtime: null, seasons_count: 8, episodes_count: 73, awards: 'Won 1 Golden Globe' }
          },
          factors: [
            {
              id: 'audience_tmdb',
              name: 'Audience rating (TMDB)',
              source: 'TMDB',
              weight: 50,
              status: 'available',
              score_a: 8.9,
              score_b: 8.4,
              detail_a: { raw: 8.9, adjusted: 8.85, votes: 14000 },
              detail_b: { raw: 8.4, adjusted: 8.38, votes: 23000 }
            },
            {
              id: 'audience_imdb',
              name: 'Audience rating (IMDb)',
              source: 'IMDb via OMDb',
              weight: 30,
              status: 'available',
              score_a: 9.5,
              score_b: 9.2,
              detail_a: { raw: 9.5, adjusted: 9.48, votes: 2100000 },
              detail_b: { raw: 9.2, adjusted: 9.18, votes: 2300000 }
            },
            {
              id: 'critics_metascore',
              name: 'Critical reception (Metacritic)',
              source: 'Metacritic via OMDb',
              weight: 20,
              status: 'excluded',
              score_a: null,
              score_b: null,
              reason: 'Item B: No rating available'
            },
            {
              id: 'series_craft',
              name: 'Writing, acting and production quality',
              source: null,
              weight: 0,
              status: 'not_scorable',
              score_a: null,
              score_b: null,
              reason: 'No reliable structured public data source is available for this category.'
            },
            {
              id: 'awards',
              name: 'Awards / recognition',
              source: null,
              weight: 0,
              status: 'not_scorable',
              score_a: null,
              score_b: null,
              reason: 'No reliable structured public data source is available for this category.'
            }
          ]
        }
      },
      items: [
        { title: 'Breaking Bad', year: 2008, contentType: 'TV Series', posterPath: '/bb.jpg', tmdbId: 1396 },
        { title: 'Game of Thrones', year: 2011, contentType: 'TV Series', posterPath: '/got.jpg', tmdbId: 1399 }
      ]
    })

    renderComparePage()
    fireEvent.click(screen.getByRole('button', { name: /^battle$/i }))
    fireEvent.click(await screen.findByRole('button', { name: /skip/i }))

    await waitFor(() => expect(screen.getByText(/Factor Breakdown/i)).toBeTruthy())
    expect(screen.getAllByText('91.2').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('84.5').length).toBeGreaterThanOrEqual(1)
    expect(screen.queryByText('Available')).toBeNull()
    expect(screen.getByText('Audience rating (TMDB)')).toBeTruthy()
    expect(screen.getByText('Audience rating (IMDb)')).toBeTruthy()
    expect(screen.getByText('Sources used: TMDB; IMDb via OMDb.')).toBeTruthy()
    expect(screen.queryByText('Critical reception (Metacritic)')).toBeNull()
    expect(screen.queryByText('Writing, acting and production quality')).toBeNull()
    expect(screen.queryByText('Awards / recognition')).toBeNull()
    expect(screen.queryByText('Excluded')).toBeNull()
    expect(screen.queryByText('Not Scorable')).toBeNull()

    // Complete descriptive rows show; Runtime (missing on Game of Thrones) is hidden
    expect(screen.getByText('Release Year')).toBeTruthy()
    expect(screen.getByText('Seasons')).toBeTruthy()
    expect(screen.getByText('Episodes')).toBeTruthy()
    expect(screen.getByText('Awards & Nominations')).toBeTruthy()
    expect(screen.queryByText('Runtime')).toBeNull()
    expect(screen.queryByText('—')).toBeNull()
  })

  it('shows concise fallback message and keeps insufficient_data verdict when zero factors are available and all descriptive rows are incomplete', async () => {
    sessionStorage.setItem(
      STORAGE_KEYS.compareSelection,
      JSON.stringify([
        { uid: 'movie:603', id: '603', contentType: 'Movie', title: 'The Matrix', year: 1999 },
        { uid: 'movie:27205', id: '27205', contentType: 'Movie', title: 'Inception', year: 2010 }
      ])
    )
    mockComparison.run.mockResolvedValue({
      comparison: {
        id: 'cmp-empty-1',
        comparison_type: 'movie_vs_movie',
        calculated_result: 'insufficient_data',
        first_score: null,
        second_score: null,
        scoring_profile_version: 'movie_v1',
        user_choice: null,
        factor_breakdown: {
          coverage: { available_weight: 0, total_weight: 100, percent: 0 },
          thresholds: { min_coverage_percent: 40, tie_points: 1 },
          reason: 'Only 0% of the scoring weight has reliable data for both titles (minimum 40%).',
          attribution: ['Ratings data: TMDB.'],
          descriptive: {
            a: { release_year: 1999, runtime: null, popularity: null, awards: null },
            b: { release_year: null, runtime: 148, popularity: null, awards: 'Won 4 Oscars' }
          },
          factors: [
            {
              id: 'audience_tmdb',
              name: 'Audience rating (TMDB)',
              source: 'TMDB',
              weight: 40,
              status: 'excluded',
              score_a: null,
              score_b: null,
              reason: 'Item A: Too few votes to be reliable'
            },
            {
              id: 'awards',
              name: 'Awards / recognition',
              source: null,
              weight: 0,
              status: 'not_scorable',
              score_a: null,
              score_b: null,
              reason: 'No reliable structured public data source is available for this category.'
            }
          ]
        }
      },
      items: [
        { title: 'The Matrix', year: 1999, contentType: 'Movie', posterPath: '/matrix.jpg', tmdbId: 603 },
        { title: 'Inception', year: 2010, contentType: 'Movie', posterPath: '/inception.jpg', tmdbId: 27205 }
      ]
    })

    renderComparePage()
    fireEvent.click(screen.getByRole('button', { name: /^battle$/i }))
    fireEvent.click(await screen.findByRole('button', { name: /skip/i }))

    await waitFor(() => expect(screen.getByText('NO CONTEST')).toBeTruthy())
    expect(screen.getByText(/No Contest — Insufficient Data/i)).toBeTruthy()
    expect(screen.getAllByText(/Only 0% of the scoring weight has reliable data/i).length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText('No scoring factors have reliable data for both titles.')).toBeTruthy()

    expect(screen.queryByText('Audience rating (TMDB)')).toBeNull()
    expect(screen.queryByText('Awards / recognition')).toBeNull()
    expect(screen.queryByText('Excluded')).toBeNull()
    expect(screen.queryByText('Not Scorable')).toBeNull()
    expect(screen.queryByText('Descriptive Metadata (Not Scored)')).toBeNull()
    expect(screen.queryByText('Score A')).toBeNull()
    expect(screen.queryByText('—')).toBeNull()
  })
})
