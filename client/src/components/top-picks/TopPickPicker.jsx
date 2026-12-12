import { useEffect, useRef, useState } from 'react'
import { Search, X, AlertCircle, RotateCcw } from 'lucide-react'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { MediaImage } from '@/components/common/MediaImage'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useTopPicks } from '@/hooks/useTopPicks'
import { tmdbService } from '@/services/tmdbService'
import { mapApiItemToMedia } from '@/lib/mediaMapper'
import { describeApiError } from '@/lib/apiErrors'
import { formatReleaseYear } from '@/lib/utils'

/**
 * Modal picker searching Movies & TV Series together to add or replace a Top 3 slot.
 */
export function TopPickPicker({ open, mode = 'add', rank = 1, onOpenChange }) {
  const { isPicked, add, replace, pendingKey, mutationError, clearMutationError } = useTopPicks()
  const [query, setQuery] = useState('')
  const [results, setResults] = useState([])
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')
  const [retryTick, setRetryTick] = useState(0)

  const latestReqRef = useRef(0)
  const debouncedQuery = useDebouncedValue(query.trim(), 280)
  const isBusy = Boolean(pendingKey)

  useEffect(() => {
    if (!open) {
      setQuery('')
      setResults([])
      setSearching(false)
      setSearchError('')
      clearMutationError()
    }
  }, [open, clearMutationError])

  useEffect(() => {
    if (!open || debouncedQuery.length < 2) {
      setResults([])
      setSearching(false)
      setSearchError('')
      return undefined
    }

    const controller = new AbortController()
    const reqId = (latestReqRef.current += 1)
    setSearching(true)
    setSearchError('')

    tmdbService
      .search({ q: debouncedQuery, type: 'all', page: 1 }, controller.signal)
      .then((res) => {
        if (controller.signal.aborted || reqId !== latestReqRef.current) return
        const mapped = (Array.isArray(res?.data) ? res.data : []).map((row) => mapApiItemToMedia(row))
        setResults(mapped.slice(0, 10))
      })
      .catch((err) => {
        if (controller.signal.aborted || err?.name === 'AbortError' || reqId !== latestReqRef.current) {
          return
        }
        setSearchError(describeApiError(err))
        setResults([])
      })
      .finally(() => {
        if (!controller.signal.aborted && reqId === latestReqRef.current) {
          setSearching(false)
        }
      })

    return () => controller.abort()
  }, [debouncedQuery, open, retryTick])

  const handleSelect = async (chosen) => {
    if (isBusy || isPicked(chosen.uid)) return
    const ok = mode === 'replace' ? await replace(rank, chosen) : await add(chosen)
    if (ok) {
      onOpenChange(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>
            {mode === 'replace' ? `Replace #${rank} Pick` : `Add to Top 3 Picks`}
          </DialogTitle>
          <DialogDescription>
            Search Movies and TV Series together to pick a favorite.
          </DialogDescription>
        </DialogHeader>

        <div className="mt-4 space-y-3">
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#9CA3AF]"
              aria-hidden="true"
            />
            <Input
              type="search"
              value={query}
              disabled={isBusy}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search movies or TV series..."
              aria-label="Search Top 3 titles"
              className="pl-9 pr-8"
            />
            {query && !isBusy && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#A1A1AA] hover:text-white cursor-pointer"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          {mutationError && (
            <div
              role="alert"
              className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              <span>{mutationError}</span>
            </div>
          )}

          {searchError ? (
            <div
              role="alert"
              className="flex items-center justify-between gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-200"
            >
              <span>{searchError}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setRetryTick((t) => t + 1)}
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Retry</span>
              </Button>
            </div>
          ) : searching ? (
            <div className="space-y-2 py-1" aria-label="Searching titles">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-14 animate-pulse rounded-xl bg-white/[0.04]" />
              ))}
            </div>
          ) : debouncedQuery.length < 2 ? (
            <p className="rounded-xl border border-dashed border-white/[0.1] bg-[#0D1020]/50 px-3 py-6 text-center text-xs text-[#A1A1AA]">
              Type at least 2 characters to search Movies and TV Series.
            </p>
          ) : results.length === 0 ? (
            <p className="rounded-xl border border-white/[0.08] bg-[#0D1020]/50 px-3 py-6 text-center text-xs text-[#A1A1AA]">
              No results found for &ldquo;{debouncedQuery}&rdquo;.
            </p>
          ) : (
            <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1" aria-label="Top 3 search results">
              {results.map((opt) => {
                const alreadyPicked = isPicked(opt.uid)
                return (
                  <li key={opt.uid}>
                    <button
                      type="button"
                      disabled={isBusy || alreadyPicked}
                      onClick={() => handleSelect(opt)}
                      className="flex w-full items-center gap-3 rounded-xl border border-white/[0.07] bg-[#0D1020]/80 p-2 text-left transition-colors hover:border-[#8B5CF6]/50 hover:bg-[#191E32] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                    >
                      <div className="h-12 w-8 shrink-0 overflow-hidden rounded-md bg-[#121627]">
                        <MediaImage src={opt.posterUrl} alt={opt.title} size="xs" fallbackLabel={opt.title} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-[#F8FAFC]">{opt.title}</p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-[#A1A1AA]">
                          <Badge variant={opt.apiType === 'tv' ? 'secondary' : 'primary'}>
                            {opt.contentType}
                          </Badge>
                          <span>{formatReleaseYear(opt.year)}</span>
                        </div>
                      </div>
                      {alreadyPicked && (
                        <Badge variant="default" className="shrink-0">
                          Already in your Top 3
                        </Badge>
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
