import { Layers, Star, X, RefreshCw } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ContentPoster } from '@/components/cards/ContentPoster'

function formatSeasonLabel(season) {
  if (!season) return ''
  return Number(season.seasonNumber) === 0 ? 'Specials' : season.title || `Season ${season.seasonNumber}`
}

/**
 * Step 2 of Season vs Season mode: renders a Season slot belonging to the selected TV Series.
 */
export function SeasonSlot({
  slotLabel,
  accentColor,
  series,
  seasons = [],
  selectedSeason,
  otherSeason,
  loading = false,
  disabled = false,
  onSelectSeason,
  onClear
}) {
  const displayName = formatSeasonLabel(selectedSeason)

  return (
    <Card variant="elevated" className="flex flex-col gap-4 p-5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <span className="text-xs font-bold uppercase tracking-wider" style={{ color: accentColor }}>
            {slotLabel}
          </span>
          <p className="text-xs text-[#A1A1AA] truncate">{series.title}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge variant="default">
            <Layers className="h-3 w-3" aria-hidden="true" />
            Season
          </Badge>
          {selectedSeason && (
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
      </div>

      {loading ? (
        <div className="space-y-2 py-2" aria-label={`Loading ${slotLabel} options`}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="h-12 animate-pulse rounded-xl bg-white/[0.04]" />
          ))}
        </div>
      ) : selectedSeason ? (
        <div className="flex flex-col sm:flex-row gap-4">
          <div className="w-24 sm:w-28 shrink-0">
            <ContentPoster
              src={selectedSeason.posterUrl || series.posterUrl}
              alt={`${series.title} ${displayName}`}
              size="md"
              fallbackLabel={displayName}
              zoomOnHover={false}
            />
          </div>
          <div className="flex flex-1 flex-col justify-between gap-3 min-w-0">
            <div>
              <p className="text-xs font-semibold text-[#38BDF8] truncate">{series.title}</p>
              <h3 className="text-lg font-bold text-[#F8FAFC] leading-snug">{displayName}</h3>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                {selectedSeason.year || 'Air year N/A'}
                {typeof selectedSeason.episodeCount === 'number'
                  ? ` · ${selectedSeason.episodeCount} episodes`
                  : ''}
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {typeof selectedSeason.rating === 'number' && selectedSeason.rating > 0 ? (
                  <Badge variant="default" className="gap-1">
                    <Star className="h-3 w-3 text-[#8B5CF6] fill-[#8B5CF6]" aria-hidden="true" />
                    TMDB {selectedSeason.rating.toFixed(1)}
                  </Badge>
                ) : (
                  <Badge variant="default">No season rating yet</Badge>
                )}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={onClear}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Change season
              </Button>
            </div>
          </div>
        </div>
      ) : seasons.length === 0 ? (
        <p className="rounded-xl border border-white/[0.08] bg-[#0D1020]/50 px-3 py-6 text-center text-xs text-[#A1A1AA]">
          No seasons available for {series.title}.
        </p>
      ) : (
        <ul className="max-h-72 space-y-1.5 overflow-y-auto pr-1" aria-label={`${slotLabel} options for ${series.title}`}>
          {seasons.map((season) => {
            const label = formatSeasonLabel(season)
            const isOther =
              otherSeason && Number(otherSeason.seasonNumber) === Number(season.seasonNumber)
            return (
              <li key={`${series.tmdbId}:s${season.seasonNumber}`}>
                <button
                  type="button"
                  disabled={disabled || isOther}
                  onClick={() => onSelectSeason(season)}
                  className="flex w-full items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0D1020]/80 px-3 py-2.5 text-left transition-colors hover:border-[#8B5CF6]/50 hover:bg-[#191E32] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#F8FAFC]">{label}</p>
                    <p className="text-xs text-[#A1A1AA]">
                      {season.year || 'Air date N/A'}
                      {typeof season.episodeCount === 'number' ? ` · ${season.episodeCount} episodes` : ''}
                      {typeof season.rating === 'number' && season.rating > 0
                        ? ` · ★ ${season.rating.toFixed(1)}`
                        : ''}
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
    </Card>
  )
}
