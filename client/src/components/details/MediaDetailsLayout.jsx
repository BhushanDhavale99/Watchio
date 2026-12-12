import { useEffect } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import {
  ArrowLeft,
  Star,
  Calendar,
  Clock,
  Bookmark,
  Scale,
  Film,
  Tv,
  Users,
  CheckCircle2,
  Trash2,
  Globe,
  Tag,
  Clapperboard
} from 'lucide-react'
import { PageContainer } from '@/components/layout/PageContainer'
import { MediaImage } from '@/components/common/MediaImage'
import { ContentPoster } from '@/components/cards/ContentPoster'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useWatchlist } from '@/hooks/useWatchlist'
import { useCompareSelection } from '@/hooks/useCompareSelection'
import { useCardActions } from '@/hooks/useCardActions'
import { API_STATUS_TO_UI } from '@/lib/mediaMapper'
import { ROUTES, WATCHLIST_API_STATUS } from '@/config/constants'

function formatFullDate(isoDate) {
  if (!isoDate) return null
  const d = new Date(`${isoDate}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return isoDate
  return d.toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC'
  })
}

export function MediaDetailsLayout({ item, children }) {
  const navigate = useNavigate()
  const isSeries = item.contentType === 'TV Series'
  const { ensure, getStatus, setStatus, busy } = useWatchlist()
  const { selection } = useCompareSelection()
  const { onQuickCompare, compareSelectedIds } = useCardActions()

  useEffect(() => {
    if (item?.uid) ensure([item])
  }, [item, ensure])

  const apiStatus = getStatus(item.uid)
  const uiStatus = API_STATUS_TO_UI[apiStatus] || null
  const isWatchlistBusy = busy.has(item.uid)
  const isCompareSelected = compareSelectedIds.includes(item.uid)

  const ratingLabel = typeof item.rating === 'number' ? item.rating.toFixed(1) : 'Unrated'
  const formattedRelease = formatFullDate(item.releaseDate)
  const formattedLastAir = formatFullDate(item.lastAirDate)
  const leadLabel = isSeries ? 'Series Creator' : 'Director'
  const leadNames = isSeries ? item.creator : item.director

  return (
    <div className="pb-16">
      {/* Backdrop Hero */}
      <section aria-label={`${item.title} overview`} className="relative overflow-hidden border-b border-white/[0.08]">
        <div className="absolute inset-0">
          <MediaImage
            src={item.backdropUrl}
            alt={`${item.title} backdrop`}
            kind="backdrop"
            className="opacity-65"
          />
          <div className="watchio-hero-overlay absolute inset-0" />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-[#080912] via-[#080912]/80 to-transparent"
          />
        </div>

        <PageContainer className="relative z-10 py-8 sm:py-14">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => navigate(-1)}
            className="mb-6"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </Button>

          <div className="grid grid-cols-1 items-end gap-8 md:grid-cols-12">
            {/* Strict 2:3 Poster */}
            <div className="mx-auto w-44 sm:w-52 md:mx-0 md:col-span-4 lg:col-span-3">
              <div className="overflow-hidden rounded-2xl border border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.85)]">
                <ContentPoster
                  src={item.posterUrl}
                  alt={item.title}
                  fallbackLabel={item.title}
                  zoomOnHover={false}
                />
              </div>
            </div>

            {/* Metadata Summary */}
            <div className="space-y-4 text-center md:col-span-8 md:text-left lg:col-span-9">
              <div className="flex flex-wrap items-center justify-center gap-2 md:justify-start">
                <Badge variant={isSeries ? 'secondary' : 'primary'}>
                  {isSeries ? <Tv className="h-3 w-3" aria-hidden="true" /> : <Film className="h-3 w-3" aria-hidden="true" />}
                  <span>{item.contentType}</span>
                </Badge>

                <Badge variant="default">
                  <Calendar className="h-3 w-3 text-[#8B5CF6]" aria-hidden="true" />
                  <span>{formattedRelease || item.year || 'TBA'}</span>
                </Badge>

                {item.durationOrSeasons && (
                  <Badge variant="default">
                    <Clock className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                    <span>{item.durationOrSeasons}</span>
                  </Badge>
                )}

                <Badge variant="warning">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                  <span>
                    TMDB {ratingLabel}
                    {item.voteCount > 0 ? ` (${item.voteCount.toLocaleString()} votes)` : ''}
                  </span>
                </Badge>

                {item.languageName && (
                  <Badge variant="default">
                    <Globe className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                    <span>{item.languageName}</span>
                  </Badge>
                )}

                {uiStatus === 'Completed' && (
                  <Badge variant="completed" showDefaultIcon>
                    Completed
                  </Badge>
                )}
                {uiStatus === 'Plan to Watch' && (
                  <Badge variant="plan" showDefaultIcon>
                    Plan to Watch
                  </Badge>
                )}
              </div>

              <div>
                <h1 className="text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-4xl lg:text-5xl">
                  {item.title}
                </h1>
                {item.tagline && (
                  <p className="mt-1.5 text-sm italic text-[#38BDF8]">"{item.tagline}"</p>
                )}
              </div>

              {item.genres?.length > 0 && (
                <div className="flex flex-wrap justify-center gap-2 md:justify-start">
                  {item.genres.map((genre) => (
                    <span
                      key={genre}
                      className="rounded-lg border border-white/[0.08] bg-[#121627]/85 px-2.5 py-1 text-xs font-medium text-[#A1A1AA]"
                    >
                      {genre}
                    </span>
                  ))}
                </div>
              )}

              <p className="mx-auto max-w-2xl text-sm leading-relaxed text-[#A1A1AA] md:mx-0 sm:text-base">
                {item.overview || 'No overview available.'}
              </p>

              {/* Watchlist Two-Status Controls & Compare Toggle */}
              <div className="flex flex-wrap items-center justify-center gap-3 pt-2 md:justify-start">
                <Button
                  type="button"
                  variant={apiStatus === WATCHLIST_API_STATUS.PLAN ? 'primary' : 'secondary'}
                  size="md"
                  aria-pressed={apiStatus === WATCHLIST_API_STATUS.PLAN}
                  disabled={isWatchlistBusy}
                  onClick={() => setStatus(item, WATCHLIST_API_STATUS.PLAN)}
                >
                  <Bookmark className="h-4 w-4" aria-hidden="true" />
                  <span>Plan to Watch</span>
                </Button>

                <Button
                  type="button"
                  variant={apiStatus === WATCHLIST_API_STATUS.COMPLETED ? 'primary' : 'outline'}
                  size="md"
                  aria-pressed={apiStatus === WATCHLIST_API_STATUS.COMPLETED}
                  disabled={isWatchlistBusy}
                  onClick={() => setStatus(item, WATCHLIST_API_STATUS.COMPLETED)}
                >
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span>Completed</span>
                </Button>

                {apiStatus !== null && (
                  <Button
                    type="button"
                    variant="destructive"
                    size="md"
                    disabled={isWatchlistBusy}
                    onClick={() => setStatus(item, null)}
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    <span>Remove from Watchlist</span>
                  </Button>
                )}

                <Button
                  type="button"
                  variant={isCompareSelected ? 'primary' : 'outline'}
                  size="md"
                  aria-pressed={isCompareSelected}
                  onClick={() => onQuickCompare(item)}
                >
                  <Scale className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                  <span>
                    {isCompareSelected ? 'Selected for Compare (remove)' : 'Select for Compare'}
                  </span>
                </Button>

                {selection.length > 0 && (
                  <Button asChild variant="ghost" size="md">
                    <Link to={ROUTES.COMPARE}>Open Compare</Link>
                  </Button>
                )}
              </div>
            </div>
          </div>
        </PageContainer>
      </section>

      {/* Main Details Content Body */}
      <PageContainer className="space-y-10 pt-10">
        {/* Credits & Technical Facts */}
        <section aria-label="Details and Credits" className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Card className="space-y-4 p-5 lg:col-span-4">
            <div>
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#9CA3AF]">
                {leadLabel}
              </span>
              <p className="mt-1 text-base font-bold text-[#F8FAFC]">
                {leadNames || 'Unavailable'}
              </p>
            </div>

            <dl className="space-y-2.5 border-t border-white/[0.06] pt-3 text-xs">
              <div className="flex justify-between gap-2">
                <dt className="text-[#9CA3AF]">{isSeries ? 'First air date' : 'Release date'}</dt>
                <dd className="font-semibold text-[#F8FAFC]">{formattedRelease || 'TBA'}</dd>
              </div>
              {isSeries && (
                <>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#9CA3AF]">Last air date</dt>
                    <dd className="font-semibold text-[#F8FAFC]">{formattedLastAir || 'Ongoing / Unknown'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-[#9CA3AF]">Seasons / Episodes</dt>
                    <dd className="font-semibold text-[#F8FAFC]">
                      {item.numberOfSeasons ?? 0} Seasons · {item.numberOfEpisodes ?? 0} Episodes
                    </dd>
                  </div>
                </>
              )}
              {!isSeries && item.runtimeMinutes && (
                <div className="flex justify-between gap-2">
                  <dt className="text-[#9CA3AF]">Runtime</dt>
                  <dd className="font-semibold text-[#F8FAFC]">
                    {item.durationOrSeasons} ({item.runtimeMinutes} min)
                  </dd>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <dt className="text-[#9CA3AF]">Original language</dt>
                <dd className="font-semibold text-[#F8FAFC]">{item.languageName || 'Unknown'}</dd>
              </div>
              {item.status && (
                <div className="flex justify-between gap-2">
                  <dt className="text-[#9CA3AF]">Status</dt>
                  <dd className="font-semibold text-[#F8FAFC]">{item.status}</dd>
                </div>
              )}
            </dl>
          </Card>

          <Card className="space-y-4 p-5 lg:col-span-8">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
              <Users className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />
              <span>Cast</span>
            </div>

            {item.cast?.length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5">
                {item.cast.map((member) => (
                  <div
                    key={member.id || member.name}
                    className="rounded-xl border border-white/[0.06] bg-[#0D1020] p-3 text-center"
                  >
                    <div className="mx-auto mb-2 h-14 w-14 overflow-hidden rounded-full border border-white/10 bg-[#191E32]">
                      <MediaImage
                        src={member.profile_path}
                        alt={member.name}
                        kind="profile"
                        size="sm"
                        fallbackLabel={member.name}
                      />
                    </div>
                    <p className="truncate text-xs font-semibold text-[#F8FAFC]">{member.name}</p>
                    {member.character && (
                      <p className="mt-0.5 truncate text-[11px] text-[#9CA3AF]">
                        {member.character}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-[#9CA3AF]">Cast information isn't available.</p>
            )}
          </Card>
        </section>

        {/* Crew */}
        <section aria-label="Crew" className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
            <Clapperboard className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
            <span>Crew</span>
          </div>

          {item.crew?.length > 0 ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
              {item.crew.map((member) => (
                <Card key={`${member.id}:${member.job}`} className="p-3.5">
                  <p className="truncate text-xs font-bold text-[#F8FAFC]">{member.name}</p>
                  <p className="mt-0.5 truncate text-[11px] text-[#A1A1AA]">{member.job}</p>
                </Card>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[#9CA3AF]">Crew information isn't available.</p>
          )}
        </section>

        {/* Keywords (hidden when empty) */}
        {item.keywords?.length > 0 && (
          <section aria-label="Keywords" className="space-y-3">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
              <Tag className="h-4 w-4 text-[#EC4899]" aria-hidden="true" />
              <span>Keywords</span>
            </div>
            <div className="flex flex-wrap gap-2">
              {item.keywords.map((kw) => (
                <Badge key={kw} variant="default">
                  {kw}
                </Badge>
              ))}
            </div>
          </section>
        )}

        {/* Slot for TV Season Information */}
        {children}
      </PageContainer>
    </div>
  )
}
