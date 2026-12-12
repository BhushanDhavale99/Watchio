import { useEffect, useState } from 'react'
import { Search, Tv, RefreshCw, AlertCircle, X } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ContentPoster } from '@/components/cards/ContentPoster'
import { MediaImage } from '@/components/common/MediaImage'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { tmdbService } from '@/services/tmdbService'
import { mapApiItemToMedia } from '@/lib/mediaMapper'
import { describeApiError } from '@/lib/apiErrors'

/**
 * Step 1 of Season vs Season mode: selects a single TV Series before picking two seasons.
 */
export function SeasonSeriesSelector({
  series,
  loadingSeasons = false,
  loadError = null,
  disabled = false,
  onSelectSeries,
  onRetrySeasons,
  onClearSeries
}) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState(null)

  const debouncedQuery = useDebouncedValue(query.trim(), 280)

  useEffect(() => {
    if (series || debouncedQuery.length < 1) {
      setResults([])
      setSearching(false)
      setSearchError(null)
      return undefined
    }

    const controller = new AbortController()
    setSearching(true)
    setSearchError(null)

    tmdbService
      .search({ q: debouncedQuery, type: 'tv', page: 1 }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        const mapped = (Array.isArray(res?.data) ? res.data : []).map((row) => mapApiItemToMedia(row))
        setResults(mapped.slice(0, 8))
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError') return
        setSearchError(describeApiError(err))
        setResults([])
      })
      .finally(() => {
        if (!controller.signal.aborted) setSearching(false)
      })

    return () => controller.abort()
  }, [debouncedQuery, series])

  return (
    <Card variant="elevated" className="p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <Tv className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
          <h2 className="text-sm font-bold text-[#F8FAFC]">Step 1 — Select Parent TV Series</h2>
        </div>
        <Badge variant="secondary">Same-Series Seasons Only</Badge>
      </div>

      {series ? (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4 min-w-0">
            <div className="w-16 shrink-0">
              <ContentPoster src={series.posterUrl} alt={series.title} size="sm" zoomOnHover={false} />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg font-bold text-[#F8FAFC] truncate">{series.title}</h3>
              <p className="text-xs text-[#A1A1AA]">
                TV Series
                {series.year ? ` · ${series.year}` : ''}
                {Array.isArray(series.seasons) ? ` · ${series.seasons.length} seasons loaded` : ''}
              </p>
              {loadingSeasons && (
                <p className="mt-1 text-xs text-[#38BDF8]">Loading seasons…</p>
              )}
              {loadError && (
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-red-300" role="alert">
                  <span>{loadError}</span>
                  <Button type="button" size="sm" variant="outline" onClick={onRetrySeasons}>
                    Retry
                  </Button>
                </div>
              )}
            </div>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled}
            onClick={onClearSeries}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            Change TV Series
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              disabled={disabled}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search for a TV series to compare its seasons..."
              aria-label="Search TV series"
              className="pl-9 pr-8"
            />
            {query && !disabled && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear TV series search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {searchError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{searchError}</span>
            </div>
          )}

          {searching ? (
            <div className="space-y-2 py-1" aria-label="Searching TV series">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : debouncedQuery.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/[0.1] bg-[#0D1020]/50 px-3 py-4 text-center text-xs text-[#A1A1AA]">
              Pick a TV series above to load its seasons (including Specials when available).
            </p>
          ) : results.length === 0 && !searchError ? (
            <p className="rounded-xl border border-white/[0.08] bg-[#0D1020]/50 px-3 py-4 text-center text-xs text-[#A1A1AA]">
              No matching TV series found for &ldquo;{debouncedQuery}&rdquo;.
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1" aria-label="TV series results">
              {results.map((opt) => (
                <li key={opt.uid}>
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setQuery('')
                      setResults([])
                      onSelectSeries(opt)
                    }}
                    className="flex w-full items-center gap-3 rounded-xl border border-white/[0.07] bg-[#0D1020]/80 p-2 text-left transition-colors hover:border-[#8B5CF6]/50 hover:bg-[#191E32] disabled:opacity-50 cursor-pointer"
                  >
                    <div className="h-12 w-8 shrink-0 overflow-hidden rounded-md bg-[#121627]">
                      <MediaImage src={opt.posterUrl} alt={opt.title} size="xs" fallbackLabel={opt.title} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-[#F8FAFC]">{opt.title}</p>
                      <p className="text-xs text-[#A1A1AA]">
                        {opt.year || 'Year N/A'}
                        {typeof opt.rating === 'number' ? ` · ★ ${opt.rating.toFixed(1)}` : ''}
                      </p>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Card>
  )
}
