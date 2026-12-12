import { useCallback, useEffect, useMemo } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Tv } from 'lucide-react'
import { PageContainer } from '@/components/layout/PageContainer'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ErrorState } from '@/components/feedback/ErrorState'
import { Skeleton } from '@/components/ui/skeleton'
import { MediaDetailsLayout } from '@/components/details/MediaDetailsLayout'
import { SeasonInfoList } from '@/components/details/SeasonInfoList'
import NotFoundPage from '@/pages/NotFoundPage'
import { useAsyncData } from '@/hooks/useAsyncData'
import { tmdbService } from '@/services/tmdbService'
import { mapDetailsToMedia } from '@/lib/mediaMapper'
import { describeApiError } from '@/lib/apiErrors'
import { BRAND } from '@/config/constants'

export default function TvDetailsPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const isValidId = /^\d+$/.test(String(id || ''))

  const fetcher = useCallback((sig) => tmdbService.tvDetails(id, sig), [id])
  const state = useAsyncData(fetcher, `tv:${id}`, { enabled: isValidId })

  const item = useMemo(
    () => (state.data?.data ? mapDetailsToMedia(state.data.data) : null),
    [state.data]
  )

  useEffect(() => {
    if (!item?.title) return undefined
    const previous = document.title
    document.title = `${item.title} — ${BRAND.name}`
    return () => {
      document.title = previous
    }
  }, [item?.title])

  if (!isValidId) return <NotFoundPage />

  if (state.isLoading) {
    return (
      <PageContainer className="py-12 space-y-8">
        <div className="grid grid-cols-1 gap-8 md:grid-cols-12">
          <Skeleton className="aspect-[2/3] w-52 rounded-2xl md:col-span-3" />
          <div className="space-y-4 md:col-span-9">
            <Skeleton className="h-10 w-2/3 rounded-xl" />
            <Skeleton className="h-24 w-full rounded-xl" />
            <div className="flex gap-3">
              <Skeleton className="h-10 w-36 rounded-xl" />
              <Skeleton className="h-10 w-36 rounded-xl" />
            </div>
          </div>
        </div>
      </PageContainer>
    )
  }

  if (state.status === 'error') {
    if (state.error?.status === 404) {
      return (
        <PageContainer className="flex min-h-[65vh] items-center justify-center py-12">
          <EmptyState
            icon={<Tv className="h-6 w-6" aria-hidden="true" />}
            title="This title isn't available"
            description="The requested TV series could not be found in Watchio's catalog."
            actionLabel="Go back"
            onAction={() => navigate(-1)}
          />
        </PageContainer>
      )
    }

    return (
      <PageContainer className="flex min-h-[65vh] items-center justify-center py-12">
        <ErrorState
          title="Unable to load TV series details"
          message={describeApiError(state.error)}
          onRetry={state.reload}
        />
      </PageContainer>
    )
  }

  if (!item) return null

  return (
    <MediaDetailsLayout item={item}>
      <SeasonInfoList seasons={item.seasons} />
    </MediaDetailsLayout>
  )
}
