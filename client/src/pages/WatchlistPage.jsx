import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Bookmark, CheckCircle2, Clock } from 'lucide-react'
import { PageContainer } from '@/components/layout/PageContainer'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/tabs'
import { ContentGrid } from '@/components/cards/ContentGrid'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useAuth } from '@/hooks/useAuth'
import { useAsyncData } from '@/hooks/useAsyncData'
import { useWatchlist } from '@/hooks/useWatchlist'
import { useCardActions } from '@/hooks/useCardActions'
import { watchlistService } from '@/services/watchlistService'
import { API_STATUS_TO_UI, mapApiItemToMedia } from '@/lib/mediaMapper'
import { describeApiError } from '@/lib/apiErrors'
import { ROUTES, WATCHLIST_API_STATUS } from '@/config/constants'

const PAGE_SIZE = 48
const TAB_PLAN = 'plan-to-watch'
const TAB_COMPLETED = 'completed'

const EMPTY_COPY = {
  [TAB_COMPLETED]: {
    title: 'Nothing marked Completed yet',
    description:
      "Mark the movies and TV series you've finished watching and they'll be collected here."
  },
  [TAB_PLAN]: {
    title: 'Your Plan to Watch list is empty',
    description: 'Discover movies and TV series, then save the ones you want to watch next.'
  }
}

export default function WatchlistPage() {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') === TAB_COMPLETED ? TAB_COMPLETED : TAB_PLAN
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE)

  const { getStatus, hydrate, busy } = useWatchlist()
  const cardActions = useCardActions()

  // One authoritative read per visit. Seeding the shared cache happens BEFORE the result is exposed,
  // so the page never renders a frame where the rows exist but their statuses are still unknown.
  const fetcher = useCallback(
    async (signal) => {
      const rows = await watchlistService.list(undefined, signal)
      if (!signal.aborted) {
        hydrate(
          (rows || [])
            .filter((r) => r?.content)
            .map((r) => ({ uid: `${r.content.content_type}:${r.content.tmdb_id}`, status: r.status }))
        )
      }
      return rows
    },
    [hydrate]
  )
  const state = useAsyncData(fetcher, `watchlist:${userId}`, { enabled: Boolean(userId) })

  const baseItems = useMemo(
    () =>
      (Array.isArray(state.data) ? state.data : [])
        .filter((row) => row?.content)
        .map((row) => mapApiItemToMedia({ ...row.content, content_id: row.content_id })),
    [state.data]
  )

  // Status is ALWAYS read from the shared cache, so changes made here (or undone) move cards instantly.
  const decorated = useMemo(
    () =>
      baseItems.map((item) => {
        const apiStatus = getStatus(item.uid)
        return {
          ...item,
          apiStatus,
          watchlistStatus: API_STATUS_TO_UI[apiStatus] || null,
          watchlistBusy: busy.has(item.uid)
        }
      }),
    [baseItems, getStatus, busy]
  )

  const completedItems = useMemo(
    () => decorated.filter((i) => i.apiStatus === WATCHLIST_API_STATUS.COMPLETED),
    [decorated]
  )
  const planItems = useMemo(
    () => decorated.filter((i) => i.apiStatus === WATCHLIST_API_STATUS.PLAN),
    [decorated]
  )

  const loaded = state.status === 'success'
  const totalCount = completedItems.length + planItems.length
  const currentItems = tab === TAB_COMPLETED ? completedItems : planItems
  const shownItems = currentItems.slice(0, visibleCount)

  const handleTabChange = (next) => {
    setVisibleCount(PAGE_SIZE)
    setSearchParams(next === TAB_COMPLETED ? { tab: TAB_COMPLETED } : {}, { replace: true })
  }

  const countBadge = (count, variant) =>
    loaded ? (
      <Badge variant={variant}>{count}</Badge>
    ) : (
      <Skeleton className="h-5 w-6 rounded-md" aria-hidden="true" />
    )

  return (
    <PageContainer className="py-10 sm:py-14 space-y-8">
      <div className="space-y-2">
        <Badge variant="primary" icon={<Bookmark className="h-3 w-3 shrink-0" aria-hidden="true" />}>
          {loaded ? `${totalCount} ${totalCount === 1 ? 'title' : 'titles'} saved` : 'Loading your titles'}
        </Badge>
        <h1 className="text-3xl font-extrabold tracking-tight text-[#F8FAFC] sm:text-4xl">
          My Watchlist
        </h1>
        <p className="max-w-xl text-sm text-[#A1A1AA]">
          Everything you've finished and everything you plan to watch, in one place.
        </p>
      </div>

      {state.status === 'error' ? (
        <ErrorState
          title="Unable to load your watchlist"
          message={describeApiError(state.error)}
          onRetry={state.reload}
        />
      ) : (
        <Tabs value={tab} onValueChange={handleTabChange} className="w-full">
          <TabsList className="w-full sm:w-auto">
            <TabsTrigger value={TAB_PLAN} className="flex-1 sm:flex-initial">
              <Clock className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
              <span>Plan to Watch</span>
              {countBadge(planItems.length, 'plan')}
            </TabsTrigger>
            <TabsTrigger value={TAB_COMPLETED} className="flex-1 sm:flex-initial">
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span>Completed</span>
              {countBadge(completedItems.length, 'completed')}
            </TabsTrigger>
          </TabsList>

          <TabsContent value={tab} className="pt-4">
            {!loaded ? (
              <ContentGrid isLoading skeletonCount={10} />
            ) : currentItems.length === 0 ? (
              <EmptyState
                icon={
                  tab === TAB_COMPLETED ? (
                    <CheckCircle2 className="h-6 w-6 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <Clock className="h-6 w-6 text-[#38BDF8]" aria-hidden="true" />
                  )
                }
                title={EMPTY_COPY[tab].title}
                description={EMPTY_COPY[tab].description}
                actionLabel="Browse Discover"
                actionTo={ROUTES.DISCOVER}
              />
            ) : (
              <div className="space-y-6">
                <ContentGrid
                  key={tab}
                  items={shownItems}
                  showCompletedBadge
                  showPlanBadge
                  alwaysShowActions
                  compareSelectedIds={cardActions.compareSelectedIds}
                  onWatchlistChange={cardActions.onWatchlistChange}
                  onQuickCompare={cardActions.onQuickCompare}
                />
                {currentItems.length > shownItems.length && (
                  <div className="flex justify-center">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setVisibleCount((n) => n + PAGE_SIZE)}
                    >
                      Show more ({currentItems.length - shownItems.length} remaining)
                    </Button>
                  </div>
                )}
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}
    </PageContainer>
  )
}
