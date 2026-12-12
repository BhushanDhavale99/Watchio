import { Link } from 'react-router-dom'
import { AlertCircle, Bookmark, CheckCircle2, Clock, Layers, RotateCcw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { ROUTES } from '@/config/constants'

function Stat({ icon: Icon, iconClass, label, value, loading, badge, testId }) {
  return (
    <Card className="flex items-center justify-between gap-3 p-5" data-testid={testId}>
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#A1A1AA]">
          <Icon className={`h-4 w-4 ${iconClass}`} aria-hidden="true" />
          <span>{label}</span>
        </div>
        {loading ? (
          <Skeleton className="h-9 w-14 rounded-lg" aria-label={`Loading ${label} count`} />
        ) : (
          <div className="text-3xl font-extrabold text-[#F8FAFC]">{value}</div>
        )}
      </div>
      {badge}
    </Card>
  )
}

/** Completed / Plan to Watch / Total. Numbers only ever come from a successful count response. */
export function ProfileStats({ status, data, onRetry }) {
  const loading = status === 'loading' || status === 'idle'
  const failed = status === 'error'
  const empty = status === 'ready' && data?.total === 0

  return (
    <section aria-label="Watchlist Summary" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-bold text-[#F8FAFC]">Watchlist Summary</h2>
        <Button asChild variant="ghost" size="sm">
          <Link to={ROUTES.WATCHLIST}>
            <Bookmark className="h-3.5 w-3.5 text-[#8B5CF6]" aria-hidden="true" />
            <span>Manage Watchlist</span>
          </Link>
        </Button>
      </div>

      {failed ? (
        <Card role="alert" className="flex flex-col items-center gap-3 border-red-500/25 p-6 text-center">
          <AlertCircle className="h-5 w-5 text-red-400" aria-hidden="true" />
          <p className="text-sm font-semibold text-[#F8FAFC]">Watchlist counts are unavailable right now</p>
          <p className="text-xs text-[#A1A1AA]">We couldn&apos;t load your numbers, so we aren&apos;t showing any.</p>
          <Button type="button" variant="outline" size="sm" onClick={onRetry} aria-label="Retry loading watchlist counts">
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Retry</span>
          </Button>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-busy={loading || undefined}>
          <Stat
            testId="stat-completed"
            icon={CheckCircle2}
            iconClass="text-emerald-400"
            label="Completed"
            value={data?.completed}
            loading={loading}
            badge={<Badge variant="completed" showDefaultIcon>Completed</Badge>}
          />
          <Stat
            testId="stat-plan"
            icon={Clock}
            iconClass="text-[#38BDF8]"
            label="Plan to Watch"
            value={data?.planToWatch}
            loading={loading}
            badge={<Badge variant="plan" showDefaultIcon>Plan to Watch</Badge>}
          />
          <Stat testId="stat-total" icon={Layers} iconClass="text-[#8B5CF6]" label="Total Watchlist" value={data?.total} loading={loading} />
        </div>
      )}

      {empty && (
        <p className="text-sm text-[#A1A1AA]">
          Your watchlist is empty.{' '}
          <Link to={ROUTES.DISCOVER} className="font-semibold text-[#38BDF8] hover:underline">
            Discover something to watch
          </Link>
          .
        </p>
      )}
    </section>
  )
}
