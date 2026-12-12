import { memo } from 'react'
import { useNavigate } from 'react-router-dom'
import { Star, Film, Tv, Bookmark, Scale, Check, Flame, Trash2, CheckCircle2, Clock } from 'lucide-react'
import { ContentPoster } from './ContentPoster'
import { Badge } from '@/components/ui/badge'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { buildDetailRoute, WATCHLIST_API_STATUS } from '@/config/constants'
import { cn, formatReleaseYear } from '@/lib/utils'

/**
 * Reusable Movie & TV Series ContentCard.
 */
export const ContentCard = memo(function ContentCard({
  item,
  onSelect,
  onQuickWatchlist,
  onWatchlistChange,
  onQuickCompare,
  showCompletedBadge = true,
  showPlanBadge = false,
  alwaysShowActions = false,
  showPopularity = false,
  isCompareSelected = false,
  disableMotion = false,
  posterSize = 'md',
  posterSizes,
  className
}) {
  const navigate = useNavigate()
  const isSeries = item.contentType === 'TV Series'
  const canShowCompleted = showCompletedBadge && item.watchlistStatus === 'Completed'
  const canShowPlan = showPlanBadge && item.watchlistStatus === 'Plan to Watch'
  const isBusy = Boolean(item.watchlistBusy)
  const hasActions = Boolean(onWatchlistChange || onQuickWatchlist || onQuickCompare)

  const handleOpenDetails = () => {
    if (onSelect) {
      onSelect(item)
      return
    }
    const targetRoute = isSeries ? buildDetailRoute.tv(item.id) : buildDetailRoute.movie(item.id)
    navigate(targetRoute)
  }

  const bookmarkButtonClass = cn(
    'flex h-8 w-8 items-center justify-center rounded-lg border bg-[#080912]/90 transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-60',
    item.watchlistStatus
      ? 'border-[#8B5CF6] text-[#8B5CF6]'
      : 'border-white/15 text-[#F8FAFC] hover:border-[#8B5CF6] hover:text-[#8B5CF6]'
  )

  return (
    <article
      className={cn(
        'group relative flex h-full flex-col overflow-hidden rounded-2xl border bg-[#121627] transition-[transform,border-color] duration-200 focus-within:border-[#8B5CF6]/70',
        !disableMotion && 'motion-safe:hover:-translate-y-1',
        isCompareSelected
          ? 'border-[#38BDF8] ring-2 ring-[#38BDF8]/30 bg-[#161C34]'
          : 'border-white/[0.08] hover:border-[#8B5CF6]/55',
        className
      )}
    >
      {/* Strict 2:3 Poster Frame */}
      <ContentPoster
        src={item.posterUrl}
        alt={`${item.title} (${formatReleaseYear(item.year)}) poster`}
        size={posterSize}
        sizes={posterSizes}
        fallbackLabel={item.title}
        className="rounded-none"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#121627] via-transparent to-[#080912]/50"
        />

        {/* Top Row: TMDB Rating & Movie/TV Content Label */}
        <div className="absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
          {typeof item.rating === 'number' ? (
            <span
              title="TMDB Rating"
              className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#080912]/85 px-2 py-0.5 text-xs font-bold text-[#F8FAFC]"
            >
              <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
              <span>{item.rating.toFixed(1)}</span>
            </span>
          ) : (
            <span />
          )}

          <span className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#080912]/85 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-[#38BDF8]">
            {isSeries ? <Tv className="h-3 w-3" aria-hidden="true" /> : <Film className="h-3 w-3" aria-hidden="true" />}
            <span>{isSeries ? 'TV Series' : 'Movie'}</span>
          </span>
        </div>

        {/* Bottom Left: Strictly Completed Badge OR Compare Selection Indicator */}
        <div
          className={cn(
            'absolute left-2.5 flex flex-wrap gap-1.5',
            // Lift status badges above the action buttons wherever those buttons are always visible
            // (touch screens and the Watchlist page) so narrow cards never overlap them.
            !hasActions ? 'bottom-2.5' : alwaysShowActions ? 'bottom-12' : 'bottom-12 sm:bottom-2.5'
          )}
        >
          {canShowCompleted && (
            <Badge variant="completed" showDefaultIcon>
              Completed
            </Badge>
          )}
          {canShowPlan && (
            <Badge variant="plan" showDefaultIcon>
              Plan to Watch
            </Badge>
          )}
          {isCompareSelected && (
            <Badge variant="secondary">
              <Check className="h-3 w-3" aria-hidden="true" />
              <span>Compare Selected</span>
            </Badge>
          )}
        </div>

        {/* Bottom Right Quick Actions */}
        {hasActions && (
          <div
            className={cn(
              'absolute bottom-2.5 right-2.5 z-10 flex items-center gap-1.5 transition-opacity duration-200',
              alwaysShowActions
                ? 'opacity-100'
                : 'opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100'
            )}
          >
            {onWatchlistChange ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    onClick={(e) => e.stopPropagation()}
                    disabled={isBusy}
                    aria-busy={isBusy || undefined}
                    aria-label={`Watchlist action for ${item.title}`}
                    className={bookmarkButtonClass}
                  >
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                  <DropdownMenuItem onSelect={() => onWatchlistChange(item, WATCHLIST_API_STATUS.PLAN)}>
                    <Clock className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                    <span>Plan to Watch</span>
                    {item.watchlistStatus === 'Plan to Watch' && (
                      <Check className="ml-auto h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                    )}
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onWatchlistChange(item, WATCHLIST_API_STATUS.COMPLETED)}>
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    <span>Completed</span>
                    {item.watchlistStatus === 'Completed' && (
                      <Check className="ml-auto h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                    )}
                  </DropdownMenuItem>
                  {item.watchlistStatus && (
                    <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        onSelect={() => onWatchlistChange(item, null)}
                        className="text-red-300 focus:text-red-200"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
                        <span>Remove from Watchlist</span>
                      </DropdownMenuItem>
                    </>
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : (
              onQuickWatchlist && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    onQuickWatchlist(item)
                  }}
                  aria-label={`Watchlist action for ${item.title}`}
                  className={bookmarkButtonClass}
                >
                  <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              )
            )}

            {onQuickCompare && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  onQuickCompare(item)
                }}
                aria-pressed={isCompareSelected}
                aria-label={`${isCompareSelected ? 'Deselect' : 'Select'} ${item.title} for comparison`}
                className={cn(
                  'flex h-8 w-8 items-center justify-center rounded-lg border bg-[#080912]/90 transition-colors cursor-pointer',
                  isCompareSelected
                    ? 'border-[#38BDF8] bg-[#38BDF8]/20 text-[#38BDF8]'
                    : 'border-white/15 text-[#F8FAFC] hover:border-[#38BDF8] hover:text-[#38BDF8]'
                )}
              >
                <Scale className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </ContentPoster>

      {/* Card Metadata Button */}
      <button
        type="button"
        onClick={handleOpenDetails}
        className="flex flex-1 flex-col justify-between p-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8B5CF6] cursor-pointer"
      >
        <div>
          <h3 className="line-clamp-1 text-sm font-bold text-[#F8FAFC] group-hover:text-[#38BDF8] transition-colors">
            {item.title}
          </h3>
          <div className="mt-1 flex items-center justify-between gap-2 text-xs text-[#A1A1AA]">
            <span>{formatReleaseYear(item.year)}</span>
            <span className="truncate text-[11px] text-[#9CA3AF]">
              {item.genres?.slice(0, 2).join(' · ') || item.contentType}
            </span>
          </div>
        </div>

        {showPopularity && typeof item.popularity === 'number' && (
          <div className="mt-2.5 flex items-center gap-1 border-t border-white/[0.06] pt-2 text-[11px] font-medium text-[#A1A1AA]">
            <Flame className="h-3 w-3 text-[#EC4899]" aria-hidden="true" />
            <span>Popularity {item.popularity}</span>
          </div>
        )}
      </button>
    </article>
  )
})
