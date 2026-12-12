import { useCallback, useMemo } from 'react'
import { Link } from 'react-router-dom'
import {
  Compass,
  Flame,
  Film,
  Tv,
  Award,
  Clock,
  Scale,
  Star,
  Calendar,
  Search
} from 'lucide-react'
import { PageContainer } from '@/components/layout/PageContainer'
import { MediaImage } from '@/components/common/MediaImage'
import { ContentPoster } from '@/components/cards/ContentPoster'
import { ContentCarousel } from '@/components/cards/ContentCarousel'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { SpotlightGlow } from '@/components/effects/SpotlightGlow'
import { BorderBeam } from '@/components/effects/BorderBeam'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useInViewOnce } from '@/hooks/useInViewOnce'
import { useDecoratedItems } from '@/hooks/useWatchlist'
import { useCardActions } from '@/hooks/useCardActions'
import { tmdbService } from '@/services/tmdbService'
import { mapApiItemToMedia } from '@/lib/mediaMapper'
import { describeApiError } from '@/lib/apiErrors'
import { BRAND, ROUTES, buildDetailRoute } from '@/config/constants'

function DiscoverHero({ trendingState }) {
  const heroItem = useMemo(() => {
    const rawItems = trendingState.data?.data || []
    const withBackdrop = rawItems.find((item) => Boolean(item.backdrop_path))
    return withBackdrop ? mapApiItemToMedia(withBackdrop) : null
  }, [trendingState.data])

  if (trendingState.isLoading) {
    return (
      <section aria-label="Featured spotlight loading" className="relative overflow-hidden border-b border-white/[0.06]">
        <PageContainer className="py-14 sm:py-20 lg:py-24">
          <div className="grid grid-cols-1 items-end gap-8 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-8">
              <div className="flex gap-2">
                <Skeleton className="h-6 w-24 rounded-full" />
                <Skeleton className="h-6 w-20 rounded-full" />
              </div>
              <Skeleton className="h-12 w-3/4 rounded-xl" />
              <Skeleton className="h-20 w-full max-w-2xl rounded-xl" />
              <div className="flex gap-3 pt-2">
                <Skeleton className="h-11 w-36 rounded-xl" />
                <Skeleton className="h-11 w-36 rounded-xl" />
              </div>
            </div>
            <div className="hidden lg:block lg:col-span-4">
              <Skeleton className="ml-auto aspect-[2/3] w-56 rounded-2xl" />
            </div>
          </div>
        </PageContainer>
      </section>
    )
  }

  if (!heroItem) {
    return (
      <section aria-label="Discover Watchio" className="relative overflow-hidden border-b border-white/[0.06]">
        <SpotlightGlow className="-top-24 left-10 h-96 w-96" />
        <PageContainer className="relative z-10 py-14 sm:py-20">
          <div className="max-w-2xl space-y-5">
            <Badge variant="new" showDefaultIcon>
              Movies &amp; TV Series
            </Badge>
            <h1 className="text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-5xl">
              {BRAND.tagline}
            </h1>
            <p className="text-sm leading-relaxed text-[#A1A1AA] sm:text-base">
              Explore trending cinema and television, filter across unified genres, curate your watchlist, and select contenders for comparison.
            </p>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Button asChild variant="brand" size="lg">
                <Link to={ROUTES.SEARCH}>
                  <Search className="h-4 w-4" aria-hidden="true" />
                  <span>Search titles</span>
                </Link>
              </Button>
            </div>
          </div>
        </PageContainer>
      </section>
    )
  }

  const detailRoute =
    heroItem.apiType === 'tv'
      ? buildDetailRoute.tv(heroItem.id)
      : buildDetailRoute.movie(heroItem.id)

  return (
    <section
      aria-label="Featured Title Spotlight"
      className="watchio-featured-hero border-b border-white/[0.06]"
    >
      <div className="absolute inset-0">
        <MediaImage
          src={heroItem.backdropUrl}
          alt={`${heroItem.title} backdrop`}
          kind="backdrop"
          size="original"
          loading="eager"
          fetchPriority="high"
          sizes="100vw"
          className="watchio-featured-backdrop object-contain opacity-70"
        />
        <div
          aria-hidden="true"
          className="watchio-featured-overlay"
        />
      </div>

      <SpotlightGlow className="-top-24 left-10 h-96 w-96" />

      <PageContainer className="relative z-10 py-14 sm:py-20 lg:py-24">
        <div className="grid grid-cols-1 items-end gap-8 lg:grid-cols-12">
          <div className="space-y-5 lg:col-span-8">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="new" showDefaultIcon>
                Trending Today
              </Badge>
              <Badge variant="default">
                {heroItem.apiType === 'tv' ? (
                  <Tv className="h-3 w-3 text-[#38BDF8]" aria-hidden="true" />
                ) : (
                  <Film className="h-3 w-3 text-[#8B5CF6]" aria-hidden="true" />
                )}
                <span>{heroItem.contentType}</span>
              </Badge>
              {heroItem.year && (
                <Badge variant="default">
                  <Calendar className="h-3 w-3 text-[#8B5CF6]" aria-hidden="true" />
                  <span>{heroItem.year}</span>
                </Badge>
              )}
              {typeof heroItem.rating === 'number' && (
                <Badge variant="warning">
                  <Star className="h-3 w-3 fill-amber-400 text-amber-400" aria-hidden="true" />
                  <span>TMDB {heroItem.rating.toFixed(1)}</span>
                </Badge>
              )}
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-5xl lg:text-6xl">
              {heroItem.title}
            </h1>

            {heroItem.overview && (
              <p className="line-clamp-3 max-w-2xl text-sm leading-relaxed text-[#A1A1AA] sm:text-base">
                {heroItem.overview}
              </p>
            )}

            {heroItem.genres.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {heroItem.genres.slice(0, 4).map((genre) => (
                  <span
                    key={genre}
                    className="rounded-lg border border-white/[0.08] bg-[#121627]/80 px-2.5 py-1 text-xs font-medium text-[#A1A1AA]"
                  >
                    {genre}
                  </span>
                ))}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button asChild variant="brand" size="lg">
                <Link to={detailRoute}>
                  <Compass className="h-4 w-4" aria-hidden="true" />
                  <span>View details</span>
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg">
                <Link to={ROUTES.SEARCH}>
                  <Search className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />
                  <span>Search titles</span>
                </Link>
              </Button>
            </div>
          </div>

          <div className="hidden lg:block lg:col-span-4">
            <div className="ml-auto w-56 overflow-hidden rounded-2xl border border-white/15 shadow-[0_24px_60px_rgba(0,0,0,0.8)]">
              <ContentPoster
                src={heroItem.posterUrl}
                alt={heroItem.title}
                size="md"
                sizes="224px"
                loading="eager"
                zoomOnHover={false}
              />
            </div>
          </div>
        </div>
      </PageContainer>
    </section>
  )
}

function DiscoverSectionView({
  title,
  description,
  icon,
  badge,
  viewAllTo,
  showPopularity = false,
  state,
  isWaitingForScroll = false
}) {
  const cardActions = useCardActions()
  const mappedItems = useMemo(
    () => (state.data?.data || []).map((item) => mapApiItemToMedia(item)),
    [state.data]
  )
  const decoratedItems = useDecoratedItems(mappedItems)

  let customContent = null
  if (state.status === 'error') {
    customContent = (
      <ErrorState
        title={`${title} unavailable`}
        message={describeApiError(state.error)}
        onRetry={state.reload}
      />
    )
  } else if (state.status === 'success' && decoratedItems.length === 0) {
    customContent = (
      <EmptyState
        title={`No ${title.toLowerCase()} found`}
        description="Check back shortly or browse our full catalog."
        actionLabel="Browse catalog"
        actionTo={viewAllTo}
      />
    )
  }

  return (
    <ContentCarousel
      title={title}
      description={description}
      icon={icon}
      badge={badge}
      viewAllTo={viewAllTo}
      items={decoratedItems}
      isLoading={isWaitingForScroll || state.isLoading}
      skeletonCount={isWaitingForScroll ? 3 : 5}
      pulseSkeletons={!isWaitingForScroll}
      showPopularity={showPopularity}
      compareSelectedIds={cardActions.compareSelectedIds}
      onWatchlistChange={cardActions.onWatchlistChange}
      onQuickCompare={cardActions.onQuickCompare}
    >
      {customContent}
    </ContentCarousel>
  )
}

function LazyDiscoverSection({ requestKey, fetcher, ...props }) {
  const [ref, inView] = useInViewOnce('700px')
  const state = useAsyncData(fetcher, requestKey, { enabled: inView })

  return (
    <div ref={ref}>
      <DiscoverSectionView {...props} state={state} isWaitingForScroll={!inView} />
    </div>
  )
}

export default function DiscoverPage() {
  const fetchTrending = useCallback((sig) => tmdbService.trending({ window: 'day' }, sig), [])
  const trendingState = useAsyncData(fetchTrending, 'trending:day')

  const fetchPopularMovies = useCallback(
    (sig) => tmdbService.discover({ type: 'movie', sort: 'popularity' }, sig),
    []
  )
  const popularMoviesState = useAsyncData(fetchPopularMovies, 'discover:movie:popularity')

  const fetchPopularTv = useCallback(
    (sig) => tmdbService.discover({ type: 'tv', sort: 'popularity' }, sig),
    []
  )
  const popularTvState = useAsyncData(fetchPopularTv, 'discover:tv:popularity')

  const fetchRatedMovies = useCallback(
    (sig) => tmdbService.discover({ type: 'movie', sort: 'rating' }, sig),
    []
  )
  const fetchRatedTv = useCallback(
    (sig) => tmdbService.discover({ type: 'tv', sort: 'rating' }, sig),
    []
  )
  const fetchRecentMovies = useCallback(
    (sig) => tmdbService.discover({ type: 'movie', sort: 'newest' }, sig),
    []
  )
  const fetchRecentTv = useCallback(
    (sig) => tmdbService.discover({ type: 'tv', sort: 'newest' }, sig),
    []
  )

  return (
    <div className="pb-16">
      <DiscoverHero trendingState={trendingState} />

      <PageContainer className="pt-4">
        <DiscoverSectionView
          title="Trending Movies & TV"
          description="Movies and TV series leading current discovery velocity."
          icon={<Flame className="h-4 w-4 text-[#EC4899]" aria-hidden="true" />}
          badge="Trending"
          viewAllTo={`${ROUTES.SEARCH}?sort=popularity`}
          showPopularity
          state={trendingState}
        />

        <DiscoverSectionView
          title="Popular Movies"
          description="Feature films drawing the largest audience attention right now."
          icon={<Film className="h-4 w-4" aria-hidden="true" />}
          badge="Movies"
          viewAllTo={`${ROUTES.SEARCH}?type=movie&sort=popularity`}
          state={popularMoviesState}
        />

        <DiscoverSectionView
          title="Popular TV Series"
          description="Serialized dramas, comedies, and limited series trending globally."
          icon={<Tv className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />}
          badge="TV Series"
          viewAllTo={`${ROUTES.SEARCH}?type=tv&sort=popularity`}
          state={popularTvState}
        />

        {/* Comparison Modes Overview Callout */}
        <section className="my-6" aria-label="Comparison Modes Overview">
          <Card variant="elevated" className="relative overflow-hidden p-6 sm:p-10">
            <BorderBeam duration={10} />
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-12">
              <div className="space-y-4 lg:col-span-7">
                <Badge variant="secondary">Comparison Arena</Badge>
                <h2 className="text-2xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-3xl">
                  Three purposeful comparison modes.
                </h2>
                <p className="max-w-xl text-sm leading-relaxed text-[#A1A1AA]">
                  Select any two Movies or two TV Series while browsing to compare Movie vs Movie, TV Series vs TV Series, or Season vs Season cleanly.
                </p>
                <Button asChild variant="primary" size="md">
                  <Link to={ROUTES.COMPARE}>
                    <Scale className="h-4 w-4" aria-hidden="true" />
                    <span>Open Compare Workspace</span>
                  </Link>
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:col-span-5">
                {['Movie vs Movie', 'TV Series vs TV Series', 'Season vs Season'].map((label, idx) => (
                  <div
                    key={label}
                    className="rounded-xl border border-white/[0.08] bg-[#121627] p-3.5 text-center"
                  >
                    <span className="text-[11px] font-bold text-[#38BDF8]">0{idx + 1}</span>
                    <span className="mt-1.5 block text-xs font-semibold text-[#F8FAFC]">{label}</span>
                  </div>
                ))}
              </div>
            </div>
          </Card>
        </section>

        <LazyDiscoverSection
          title="Highest-Rated Movies"
          description="Critically acclaimed films ordered by TMDB community score."
          icon={<Award className="h-4 w-4 text-amber-400" aria-hidden="true" />}
          badge="Top Rated"
          viewAllTo={`${ROUTES.SEARCH}?type=movie&sort=rating`}
          requestKey="discover:movie:rating"
          fetcher={fetchRatedMovies}
        />

        <LazyDiscoverSection
          title="Highest-Rated TV Series"
          description="Highest-scoring series with established audience consensus."
          icon={<Star className="h-4 w-4 text-amber-400" aria-hidden="true" />}
          badge="Top Rated"
          viewAllTo={`${ROUTES.SEARCH}?type=tv&sort=rating`}
          requestKey="discover:tv:rating"
          fetcher={fetchRatedTv}
        />

        <LazyDiscoverSection
          title="Recently Released Movies"
          description="The newest feature film releases already playing."
          icon={<Clock className="h-4 w-4 text-[#38BDF8]" aria-hidden="true" />}
          badge="Newest"
          viewAllTo={`${ROUTES.SEARCH}?type=movie&sort=newest`}
          requestKey="discover:movie:newest"
          fetcher={fetchRecentMovies}
        />

        <LazyDiscoverSection
          title="Recently Released TV Series"
          description="Fresh television series premieres sorted newest first."
          icon={<Clock className="h-4 w-4 text-[#8B5CF6]" aria-hidden="true" />}
          badge="Newest"
          viewAllTo={`${ROUTES.SEARCH}?type=tv&sort=newest`}
          requestKey="discover:tv:newest"
          fetcher={fetchRecentTv}
        />
      </PageContainer>
    </div>
  )
}
