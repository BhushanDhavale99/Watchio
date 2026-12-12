import { motion } from 'motion/react'
import { ContentCard } from './ContentCard'
import { ContentCardSkeleton } from './ContentCardSkeleton'
import { WATCHIO_EASE } from '@/lib/motion'
import { cn } from '@/lib/utils'

const GRID_POSTER_SIZES = '(max-width: 639px) 46vw, (max-width: 1023px) 24vw, 230px'

export function ContentGrid({
  items = [],
  isLoading = false,
  skeletonCount = 8,
  showCompletedBadge = true,
  showPlanBadge = false,
  alwaysShowActions = false,
  showPopularity = false,
  compareSelectedIds = [],
  onSelectItem,
  onQuickWatchlist,
  onWatchlistChange,
  onQuickCompare,
  className
}) {
  const gridClass = cn(
    'grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 sm:gap-5',
    className
  )

  if (isLoading) {
    return (
      <div className={gridClass}>
        {Array.from({ length: skeletonCount }).map((_, idx) => (
          <ContentCardSkeleton key={idx} showPopularity={showPopularity} />
        ))}
      </div>
    )
  }

  return (
    <motion.div
      key="loaded"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2, ease: WATCHIO_EASE }}
      className={gridClass}
    >
      {items.map((item) => {
        const key = item.uid ?? item.id
        return (
          <ContentCard
            key={key}
            item={item}
            posterSize="md"
            posterSizes={GRID_POSTER_SIZES}
            showCompletedBadge={showCompletedBadge}
            showPlanBadge={showPlanBadge}
            alwaysShowActions={alwaysShowActions}
            showPopularity={showPopularity}
            isCompareSelected={compareSelectedIds.includes(key)}
            onSelect={onSelectItem}
            onQuickWatchlist={onQuickWatchlist}
            onWatchlistChange={onWatchlistChange}
            onQuickCompare={onQuickCompare}
          />
        )
      })}
    </motion.div>
  )
}
