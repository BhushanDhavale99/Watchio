import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search as SearchIcon, SlidersHorizontal, Film, Tv, RefreshCw } from 'lucide-react'
import { PageContainer } from '@/components/layout/PageContainer'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { SearchInput } from '@/components/ui/input'
import { SegmentedControl, FilterChip, RemovableChip } from '@/components/ui/tabs'
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select'
import { ContentGrid } from '@/components/cards/ContentGrid'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Spinner } from '@/components/feedback/Spinner'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useBrowseResults } from '@/hooks/useBrowseResults'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useDecoratedItems } from '@/hooks/useWatchlist'
import { useCardActions } from '@/hooks/useCardActions'
import { tmdbService } from '@/services/tmdbService'
import { mapApiItemToMedia } from '@/lib/mediaMapper'
import { describeApiError } from '@/lib/apiErrors'
import { SORT_OPTIONS } from '@/config/constants'

const TYPE_OPTIONS = [
  { id: 'all', label: 'All Titles' },
  { id: 'movie', label: 'Movies', icon: <Film className="h-3.5 w-3.5" aria-hidden="true" /> },
  { id: 'tv', label: 'TV Series', icon: <Tv className="h-3.5 w-3.5" aria-hidden="true" /> }
]

const TYPE_LABEL_MAP = { movie: 'Movies', tv: 'TV Series' }
const SORT_LABEL_MAP = Object.fromEntries(SORT_OPTIONS.map((o) => [o.id, o.label]))
const VALID_TYPES = new Set(['all', 'movie', 'tv'])
const VALID_SORTS = new Set(SORT_OPTIONS.map((o) => o.id))
const VALID_RATINGS = new Set(['6', '7', '8', '9'])
const GENRE_SLUG_REGEX = /^[a-z0-9-]{2,30}$/
const LANGUAGE_CODES = ['en', 'hi', 'ta', 'te', 'ml', 'bn', 'es', 'fr', 'de', 'it', 'pt', 'ru', 'ja', 'ko', 'zh', 'tr', 'ar', 'th']

const currentYear = new Date().getUTCFullYear()
const YEAR_OPTIONS = Array.from({ length: currentYear + 1 - 1960 + 1 }, (_, i) => String(currentYear + 1 - i))

let langNames = null
function getLanguageLabel(code) {
  try {
    if (!langNames && typeof Intl?.DisplayNames === 'function') {
      langNames = new Intl.DisplayNames(['en'], { type: 'language' })
    }
    return langNames?.of(code) || code.toUpperCase()
  } catch {
    return code.toUpperCase()
  }
}

const LANGUAGE_OPTIONS = LANGUAGE_CODES.map((code) => ({
  code,
  label: getLanguageLabel(code)
})).sort((a, b) => a.label.localeCompare(b.label))

function parseUrlParams(searchParams) {
  const q = (searchParams.get('q') || '').trim()
  const rawType = searchParams.get('type')
  const type = VALID_TYPES.has(rawType) ? rawType : 'all'
  const rawSort = searchParams.get('sort')
  const sort = VALID_SORTS.has(rawSort) ? rawSort : 'popularity'

  const rawGenres = searchParams.get('genres') || ''
  const genres = Array.from(
    new Set(
      rawGenres
        .split(',')
        .map((g) => g.trim().toLowerCase())
        .filter((g) => GENRE_SLUG_REGEX.test(g))
    )
  ).slice(0, 8)

  const rawYear = searchParams.get('year') || ''
  const parsedYear = Number(rawYear)
  const year =
    /^\d{4}$/.test(rawYear) && parsedYear >= 1874 && parsedYear <= currentYear + 2 ? rawYear : ''

  const rawLang = (searchParams.get('lang') || '').trim().toLowerCase()
  const lang = /^[a-z]{2}$/.test(rawLang) ? rawLang : ''

  const rawRating = searchParams.get('rating') || ''
  const rating = VALID_RATINGS.has(rawRating) ? rawRating : ''

  return { q, type, genres, year, lang, rating, sort }
}

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const urlState = useMemo(() => parseUrlParams(searchParams), [searchParams])
  const { q: urlQ, type, genres, year, lang, rating, sort } = urlState

  const [inputQuery, setInputQuery] = useState(() => urlQ)
  const prevUrlQRef = useRef(urlQ)
  const pushedQRef = useRef(null) // the q this page itself wrote to the URL (never copy it back into the input)
  useEffect(() => {
    if (urlQ !== prevUrlQRef.current) {
      prevUrlQRef.current = urlQ
      if (pushedQRef.current !== null && urlQ === pushedQRef.current) {
        pushedQRef.current = null // our own debounced update: keep whatever the user has typed since
        return
      }
      pushedQRef.current = null
      setInputQuery(urlQ) // external change (back/forward, a link): sync the input
    }
  }, [urlQ])

  const debouncedInput = useDebouncedValue(inputQuery, 400)

  const updateUrl = useCallback(
    (patch) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          for (const [k, v] of Object.entries(patch)) {
            if (
              v === undefined ||
              v === null ||
              v === '' ||
              (Array.isArray(v) && v.length === 0) ||
              (k === 'type' && v === 'all') ||
              (k === 'sort' && v === 'popularity')
            ) {
              next.delete(k)
            } else {
              next.set(k, Array.isArray(v) ? v.join(',') : String(v))
            }
          }
          return next
        },
        { replace: true }
      )
    },
    [setSearchParams]
  )

  useEffect(() => {
    const trimmed = debouncedInput.trim()
    if (trimmed.length === 1) return
    if (trimmed !== urlQ) {
      pushedQRef.current = trimmed
      updateUrl({ q: trimmed })
    }
  }, [debouncedInput, urlQ, updateUrl])

  // Load unified genres once
  const fetchGenres = useCallback((sig) => tmdbService.genres(sig), [])
  const genresState = useAsyncData(fetchGenres, 'genres:all')
  const allGenres = useMemo(() => genresState.data?.data || [], [genresState.data])

  const visibleGenres = useMemo(() => {
    if (type === 'movie') return allGenres.filter((g) => g.movie)
    if (type === 'tv') return allGenres.filter((g) => g.tv)
    return allGenres
  }, [allGenres, type])

  const genreNameMap = useMemo(
    () => new Map(allGenres.map((g) => [g.key, g.name])),
    [allGenres]
  )

  // Drop incompatible genres when type changes
  useEffect(() => {
    if (allGenres.length === 0 || genres.length === 0) return
    const allowedKeys = new Set(visibleGenres.map((g) => g.key))
    const compatible = genres.filter((key) => allowedKeys.has(key))
    if (compatible.length !== genres.length) {
      updateUrl({ genres: compatible })
    }
  }, [allGenres.length, genres, visibleGenres, updateUrl])

  const trimmedLiveInput = inputQuery.trim()
  const isTooShortQuery = trimmedLiveInput.length === 1
  const isSearchMode = urlQ.length >= 2 && trimmedLiveInput.length >= 2

  const requestKey = JSON.stringify({
    mode: isSearchMode ? 'search' : 'browse',
    q: isSearchMode ? urlQ : '',
    type,
    genres: isSearchMode ? [] : genres,
    year: isSearchMode ? '' : year,
    lang: isSearchMode ? '' : lang,
    rating: isSearchMode ? '' : rating,
    sort: isSearchMode ? 'popularity' : sort
  })

  const fetchPage = useCallback(
    (page, signal) => {
      if (isSearchMode) {
        return tmdbService.search({ q: urlQ, type, page }, signal)
      }
      return tmdbService.discover(
        {
          type,
          sort,
          genres: genres.join(','),
          year,
          with_original_language: lang,
          vote_average_gte: rating,
          page
        },
        signal
      )
    },
    [isSearchMode, urlQ, type, sort, genres, year, lang, rating]
  )

  const browse = useBrowseResults(fetchPage, requestKey, { enabled: !isTooShortQuery })
  const mappedItems = useMemo(
    () => browse.items.map((item) => mapApiItemToMedia(item)),
    [browse.items]
  )
  const decoratedItems = useDecoratedItems(mappedItems)
  const cardActions = useCardActions()

  const toggleGenre = (key) => {
    if (isSearchMode) return
    const next = genres.includes(key) ? genres.filter((k) => k !== key) : [...genres, key]
    updateUrl({ genres: next })
  }

  const resetAllFilters = () => {
    prevUrlQRef.current = ''
    setInputQuery('')
    setSearchParams(new URLSearchParams(), { replace: true })
  }

  const activeChips = [
    ...(urlQ
      ? [
          {
            id: 'q',
            label: `"${urlQ}"`,
            onRemove: () => {
              prevUrlQRef.current = ''
              setInputQuery('')
              updateUrl({ q: '' })
            }
          }
        ]
      : []),
    ...(type !== 'all'
      ? [{ id: 'type', label: `Type: ${TYPE_LABEL_MAP[type] || type}`, onRemove: () => updateUrl({ type: 'all' }) }]
      : []),
    ...(!isSearchMode
      ? [
          ...genres.map((key) => ({
            id: `genre:${key}`,
            label: genreNameMap.get(key) || key,
            onRemove: () => updateUrl({ genres: genres.filter((g) => g !== key) })
          })),
          ...(year ? [{ id: 'year', label: `Year: ${year}`, onRemove: () => updateUrl({ year: '' }) }] : []),
          ...(lang
            ? [{ id: 'lang', label: `Language: ${getLanguageLabel(lang)}`, onRemove: () => updateUrl({ lang: '' }) }]
            : []),
          ...(rating
            ? [{ id: 'rating', label: `${rating}+ TMDB`, onRemove: () => updateUrl({ rating: '' }) }]
            : []),
          ...(sort !== 'popularity'
            ? [{ id: 'sort', label: `Sort: ${SORT_LABEL_MAP[sort] || sort}`, onRemove: () => updateUrl({ sort: 'popularity' }) }]
            : [])
        ]
      : [])
  ]

  return (
    <PageContainer className="py-10 sm:py-14 space-y-8">
      <div className="mx-auto max-w-2xl space-y-3 text-center">
        <Badge variant="secondary">
          <SearchIcon className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Catalog Search &amp; Filters</span>
        </Badge>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-4xl">
          Search Movies &amp; TV Series
        </h1>
        <p className="text-sm text-[#A1A1AA]">
          Search TMDB titles by name or browse with multi-genre OR filters, release year, language, rating, and sort order.
        </p>
      </div>

      {/* Search & Filter Panel */}
      <Card className="p-4 sm:p-6 space-y-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center">
          <SearchInput
            value={inputQuery}
            onChange={(e) => setInputQuery(e.target.value)}
            onClear={() => {
              prevUrlQRef.current = ''
              setInputQuery('')
              updateUrl({ q: '' })
            }}
            placeholder="Search Movies or TV Series titles..."
          />

          <SegmentedControl
            options={TYPE_OPTIONS}
            value={type}
            onChange={(val) => updateUrl({ type: val })}
            className="shrink-0"
          />
        </div>

        {isTooShortQuery && (
          <p className="text-xs font-medium text-[#38BDF8]">Type at least 2 characters</p>
        )}

        {isSearchMode && (
          <p className="text-xs font-medium text-amber-300">
            Filters apply when browsing. Clear the search to use them.
          </p>
        )}

        {/* Genre Chips */}
        <div className="space-y-2 border-t border-white/[0.06] pt-4">
          {/* Animation (genre 16) is a normal genre; only anime-identified titles are excluded server-side. */}
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9CA3AF] shrink-0">
              <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Genres:</span>
            </span>

            {genresState.isLoading && (
              <span className="text-xs text-[#9CA3AF]">Loading genres...</span>
            )}

            {genresState.status === 'error' && (
              <div className="flex items-center gap-2 text-xs text-amber-300">
                <span>Couldn't load genres</span>
                <Button type="button" variant="outline" size="sm" onClick={genresState.reload} className="h-7 px-2 text-xs">
                  <RefreshCw className="h-3 w-3" aria-hidden="true" />
                  <span>Retry</span>
                </Button>
              </div>
            )}

            {visibleGenres.map((genre) => (
              <FilterChip
                key={genre.key}
                label={genre.name}
                active={genres.includes(genre.key)}
                disabled={isSearchMode}
                onClick={() => toggleGenre(genre.key)}
                className={isSearchMode ? 'opacity-50 pointer-events-none' : undefined}
              />
            ))}
          </div>

          {type === 'all' && visibleGenres.length > 0 && (
            <p className="text-[11px] text-[#9CA3AF]">
              Genres match any of your selections (OR). A genre that exists only for movies or only for TV limits results to that type.
            </p>
          )}
        </div>

        {/* Select Controls: Year, Original Language, Min Rating, Sort */}
        <div className="grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <Select
              value={year || 'any'}
              disabled={isSearchMode}
              onValueChange={(val) => updateUrl({ year: val === 'any' ? '' : val })}
            >
              <SelectTrigger aria-label="Release year">
                <SelectValue placeholder="Release year" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any year</SelectItem>
                {YEAR_OPTIONS.map((yr) => (
                  <SelectItem key={yr} value={yr}>
                    {yr}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Select
              value={lang || 'any'}
              disabled={isSearchMode}
              onValueChange={(val) => updateUrl({ lang: val === 'any' ? '' : val })}
            >
              <SelectTrigger aria-label="Original language">
                <SelectValue placeholder="Original language" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any language</SelectItem>
                {LANGUAGE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.code} value={opt.code}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div>
            <Select
              value={rating || 'any'}
              disabled={isSearchMode}
              onValueChange={(val) => updateUrl({ rating: val === 'any' ? '' : val })}
            >
              <SelectTrigger aria-label="Minimum TMDB rating">
                <SelectValue placeholder="Minimum rating" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="any">Any TMDB rating</SelectItem>
                <SelectItem value="9">9+ Acclaimed</SelectItem>
                <SelectItem value="8">8+ Great</SelectItem>
                <SelectItem value="7">7+ Good</SelectItem>
                <SelectItem value="6">6+ Decent</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div>
            <Select
              value={sort}
              disabled={isSearchMode}
              onValueChange={(val) => updateUrl({ sort: val })}
            >
              <SelectTrigger aria-label="Sort by">
                <SelectValue placeholder="Sort by" />
              </SelectTrigger>
              <SelectContent>
                {SORT_OPTIONS.map((opt) => (
                  <SelectItem key={opt.id} value={opt.id}>
                    Sort: {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>

        {/* Active Chips */}
        {activeChips.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.06] pt-3">
            <span className="text-xs font-semibold text-[#9CA3AF]">Active filters:</span>
            {activeChips.map((chip) => (
              <RemovableChip key={chip.id} label={chip.label} onRemove={chip.onRemove} />
            ))}
            <Button type="button" variant="ghost" size="sm" onClick={resetAllFilters}>
              Clear all
            </Button>
          </div>
        )}
      </Card>

      {/* Results Area */}
      {isTooShortQuery ? (
        <EmptyState
          icon={<SearchIcon className="h-6 w-6" aria-hidden="true" />}
          title="Keep typing to search"
          description="Type at least 2 characters to search Movies and TV Series."
          actionLabel="Clear search"
          onAction={resetAllFilters}
        />
      ) : browse.isLoading ? (
        <ContentGrid isLoading skeletonCount={10} />
      ) : browse.status === 'error' ? (
        <ErrorState
          title="Unable to load results"
          message={describeApiError(browse.error)}
          onRetry={browse.retry}
        />
      ) : decoratedItems.length === 0 ? (
        <EmptyState
          icon={<SearchIcon className="h-6 w-6" aria-hidden="true" />}
          title="No Matching Titles Found"
          description="Try removing some filters or searching a different Movies or TV Series title."
          actionLabel="Clear filters"
          onAction={resetAllFilters}
        />
      ) : (
        <div className="space-y-6">
          <div aria-live="polite" className="text-xs font-semibold text-[#A1A1AA]">
            ~{browse.totalResults.toLocaleString()} results (showing {decoratedItems.length})
          </div>

          <ContentGrid
            items={decoratedItems}
            showPopularity
            compareSelectedIds={cardActions.compareSelectedIds}
            onWatchlistChange={cardActions.onWatchlistChange}
            onQuickCompare={cardActions.onQuickCompare}
          />

          {browse.loadMoreError && (
            <div className="flex items-center justify-center gap-3 pt-2 text-xs text-red-300">
              <span>Couldn't load more — {describeApiError(browse.loadMoreError)}</span>
              <Button type="button" variant="outline" size="sm" onClick={browse.loadMore}>
                Retry
              </Button>
            </div>
          )}

          {browse.hasMore && (
            <div className="flex justify-center pt-2">
              <Button
                type="button"
                variant="secondary"
                size="lg"
                onClick={browse.loadMore}
                disabled={browse.loadingMore}
                isLoading={browse.loadingMore}
              >
                {browse.loadingMore ? (
                  <>
                    <Spinner size="sm" label="Loading more titles" />
                    <span>Loading more...</span>
                  </>
                ) : (
                  <span>Load more</span>
                )}
              </Button>
            </div>
          )}
        </div>
      )}
    </PageContainer>
  )
}
