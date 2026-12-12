import { Compass } from 'lucide-react'
import { PageContainer } from '@/components/layout/PageContainer'
import { EmptyState } from '@/components/feedback/EmptyState'
import { ROUTES } from '@/config/constants'

export default function NotFoundPage() {
  return (
    <PageContainer className="flex min-h-[70vh] items-center justify-center py-12">
      <EmptyState
        icon={<Compass className="h-6 w-6" aria-hidden="true" />}
        title="Page Not Found"
        description="The Watchio route you requested isn't available yet or may have moved."
        actionLabel="Return to Discover"
        actionTo={ROUTES.DISCOVER}
      />
    </PageContainer>
  )
}
