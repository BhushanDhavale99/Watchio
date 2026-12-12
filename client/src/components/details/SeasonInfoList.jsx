import { useState } from 'react'
import { Layers, Star, Calendar } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { ContentPoster } from '@/components/cards/ContentPoster'
import { cn } from '@/lib/utils'

/**
 * Reusable informational TV Season Breakdown section for TV Series details.
 * Strictly informational — omits episode-wise progress tracking per product rules.
 */
export function SeasonInfoList({ seasons = [] }) {
  const [selectedIndex, setSelectedIndex] = useState(0)

  if (!seasons.length) return null

  const activeSeason = seasons[selectedIndex] || seasons[0]

  return (
    <section aria-label="TV Season Information" className="space-y-5">
      <div>
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#38BDF8]">
          <Layers className="h-4 w-4" aria-hidden="true" />
          <span>Season Breakdown</span>
        </div>
        <h2 className="mt-1 text-2xl font-bold text-[#F8FAFC]">Seasons Overview</h2>
      </div>

      {/* Season Selector Strip */}
      <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
        {seasons.map((season, index) => {
          const active = index === selectedIndex
          const seasonRating =
            typeof season.rating === 'number' ? season.rating.toFixed(1) : 'Unrated'

          return (
            <button
              key={season.seasonNumber}
              type="button"
              onClick={() => setSelectedIndex(index)}
              aria-pressed={active}
              className={cn(
                'min-w-[180px] shrink-0 rounded-2xl border p-3.5 text-left transition-colors cursor-pointer',
                active
                  ? 'border-[#38BDF8]/65 bg-[#191E32]'
                  : 'border-white/[0.08] bg-[#121627] hover:border-white/20'
              )}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#38BDF8]">
                  {season.seasonNumber === 0 ? 'Specials' : `Season ${season.seasonNumber}`}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-bold text-amber-300">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                  <span>{seasonRating}</span>
                </span>
              </div>
              <p className="mt-1 truncate text-sm font-bold text-[#F8FAFC]">{season.title}</p>
              <p className="mt-0.5 text-xs text-[#A1A1AA]">
                {season.episodeCount} Episodes · {season.year ?? 'TBA'}
              </p>
            </button>
          )
        })}
      </div>

      {/* Selected Season Detail Card */}
      <Card variant="elevated" className="p-5 sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
          <div className="mx-auto w-28 shrink-0 sm:mx-0">
            <ContentPoster
              src={activeSeason.posterUrl}
              alt={activeSeason.title}
              fallbackLabel={activeSeason.title}
              zoomOnHover={false}
            />
          </div>
          <div className="space-y-3 text-center sm:text-left">
            <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              <Badge variant="secondary">
                {activeSeason.seasonNumber === 0 ? 'Specials' : `Season ${activeSeason.seasonNumber}`}
              </Badge>
              <Badge variant="default">
                <Calendar className="h-3 w-3" aria-hidden="true" />
                <span>{activeSeason.airDate || activeSeason.year || 'TBA'}</span>
              </Badge>
              <Badge variant="default">{activeSeason.episodeCount} Episodes</Badge>
              <Badge variant="warning">
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                <span>
                  {typeof activeSeason.rating === 'number'
                    ? `TMDB ${activeSeason.rating.toFixed(1)}`
                    : 'Unrated'}
                </span>
              </Badge>
            </div>
            <h3 className="text-xl font-bold text-[#F8FAFC]">{activeSeason.title}</h3>
            <p className="max-w-2xl text-sm leading-relaxed text-[#A1A1AA]">
              {activeSeason.overview || 'No season overview available.'}
            </p>
          </div>
        </div>
      </Card>
    </section>
  )
}
