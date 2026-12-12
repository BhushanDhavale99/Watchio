import { useEffect, useState } from 'react'
import { Search, X, RefreshCw, AlertCircle, Star } from 'lucide-react'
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
 * Interactive search & selection card for a Movie or TV Series comparison contender.
 */
export function ComparisonSlot({
  slotLabel,
  mode,
  item,
  otherItem,
  disabled = false,
  onSelect,
  onClear
}) {
  const isSeriesMode = mode === 'series-vs-series'
  const apiType = isSeriesMode ? 'tv' : 'movie'
  const noun = isSeriesMode ? 'TV series' : 'movie'

  const [query, setQuery] = useState('')
  const [replacing, setReplacing] = useState(false)
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState(null)

  const debouncedQuery = useDebouncedValue(query.trim(), 280)
  const showSearch = !item || replacing

  useEffect(() => {
    if (!showSearch || debouncedQuery.length < 1) {
      setResults([])
      setLoading(false)
      setSearchError(null)
      return undefined
    }

    const controller = new AbortController()
    setLoading(true)
    setSearchError(null)

    tmdbService
      .search({ q: debouncedQuery, type: apiType, page: 1 }, controller.signal)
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
        if (!controller.signal.aborted) setLoading(false)
      })

    return () => controller.abort()
  }, [apiType, debouncedQuery, noun, showSearch])

  const handleChoose = (chosen) => {
    setQuery('')
    setResults([])
    setReplacing(false)
    onSelect(chosen)
  }

  return (
    <Card variant="elevated" className="flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <Badge variant={isSeriesMode ? 'secondary' : 'primary'}>
          {isSeriesMode ? 'TV Series' : 'Movie'}
        </Badge>
        {item && !replacing && (
          <button
            type="button"
            disabled={disabled}
            onClick={onClear}
            aria-label={`Remove ${slotLabel}`}
            className="rounded-lg p-1 text-[#A1A1AA] hover:bg-white/10 hover:text-white transition-colors disabled:opacity-40 cursor-pointer disabled:cursor-not-allowed"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        )}
      </div>

      {item && !replacing ? (
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="w-24 sm:w-28 shrink-0">
            <ContentPoster src={item.posterUrl} alt={item.title} size="md" zoomOnHover={false} />
          </div>
          <div className="flex flex-1 flex-col justify-between gap-3 min-w-0">
            <div>
              <h3 className="text-lg font-bold text-[#F8FAFC] leading-snug">{item.title}</h3>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                {item.contentType}
                {item.year ? ` · ${item.year}` : ''}
              </p>
              <div className="mt-2.5 flex flex-wrap items-center gap-2">
                {typeof item.rating === 'number' ? (
                  <Badge variant="default" className="gap-1">
                    <Star className="h-3 w-3 text-[#8B5CF6] fill-[#8B5CF6]" aria-hidden="true" />
                    TMDB {item.rating.toFixed(1)}
                  </Badge>
                ) : (
                  <Badge variant="default">Unrated on TMDB</Badge>
                )}
              </div>
              {item.genres?.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {item.genres.slice(0, 3).map((genre) => (
                    <span
                      key={genre}
                      className="rounded-md border border-white/[0.08] bg-white/[0.03] px-2 py-0.5 text-[11px] text-[#A1A1AA]"
                    >
                      {genre}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() => setReplacing(true)}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Replace
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                onClick={onClear}
              >
                Remove
              </Button>
            </div>
          </div>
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
              placeholder={`Search for a ${noun}...`}
              aria-label={`Search ${slotLabel}`}
              className="pl-9 pr-8"
            />
            {query && !disabled && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label={`Clear ${slotLabel} search`}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {item && replacing && (
            <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
              <span>Current: {item.title}</span>
              <button
                type="button"
                onClick={() => {
                  setReplacing(false)
                  setQuery('')
                }}
                className="text-[#38BDF8] hover:underline cursor-pointer"
              >
                Cancel replace
              </button>
            </div>
          )}

          {searchError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{searchError}</span>
            </div>
          )}

          {loading ? (
            <div className="space-y-2 py-1" aria-label={`Searching ${noun} results`}>
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : debouncedQuery.length === 0 ? (
            <p className="rounded-xl border border-dashed border-white/[0.1] bg-[#0D1020]/50 px-3 py-5 text-center text-xs text-[#A1A1AA]">
              Type a {noun} title to search and select.
            </p>
          ) : results.length === 0 && !searchError ? (
            <p className="rounded-xl border border-white/[0.08] bg-[#0D1020]/50 px-3 py-5 text-center text-xs text-[#A1A1AA]">
              No matching {noun}s found for &ldquo;{debouncedQuery}&rdquo;.
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1" aria-label={`${slotLabel} search results`}>
              {results.map((opt) => {
                const isOther =
                  otherItem && Number(otherItem.tmdbId ?? otherItem.id) === Number(opt.tmdbId ?? opt.id)
                return (
                  <li key={opt.uid}>
                    <button
                      type="button"
                      disabled={disabled || isOther}
                      onClick={() => handleChoose(opt)}
                      className="flex w-full items-center gap-3 rounded-xl border border-white/[0.07] bg-[#0D1020]/80 p-2 text-left transition-colors hover:border-[#8B5CF6]/50 hover:bg-[#191E32] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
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
                      {isOther && (
                        <Badge variant="default" className="shrink-0">
                          Already selected
                        </Badge>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}
    </Card>
  )
}
