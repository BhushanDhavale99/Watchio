import { useRef } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { motion } from 'motion/react'
import { ContentCard } from './ContentCard'
import { ContentCardSkeleton } from './ContentCardSkeleton'
import { SectionHeading } from './SectionHeading'
import { WATCHIO_EASE } from '@/lib/motion'

const CAROUSEL_POSTER_SIZES = '(max-width: 639px) 160px, (max-width: 767px) 192px, 208px'

export function ContentCarousel({
  title,
  description,
  icon,
  badge,
  viewAllTo,
  items = [],
  isLoading = false,
  skeletonCount = 5,
  pulseSkeletons = true,
  showPopularity = false,
  showCompletedBadge = true,
  compareSelectedIds = [],
  onSelectItem,
  onQuickWatchlist,
  onWatchlistChange,
  onQuickCompare,
  children
}) {
  const trackRef = useRef(null)

  const handleScroll = (direction) => {
    if (!trackRef.current) return
    const delta = direction === 'left' ? -440 : 440
    trackRef.current.scrollBy({ left: delta, behavior: 'smooth' })
  }

  const trackClass = 'no-scrollbar flex gap-4 overflow-x-auto pb-2 snap-x snap-mandatory scroll-smooth'

  return (
    <section className="py-7" aria-label={title}>
      <SectionHeading
        title={title}
        description={description}
        icon={icon}
        badge={badge}
        viewAllTo={viewAllTo}
        action={
          <div className="hidden sm:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => handleScroll('left')}
              aria-label={`Scroll ${title} left`}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#121627] text-[#A1A1AA] hover:border-white/25 hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => handleScroll('right')}
              aria-label={`Scroll ${title} right`}
              className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/10 bg-[#121627] text-[#A1A1AA] hover:border-white/25 hover:text-[#F8FAFC] transition-colors cursor-pointer"
            >
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        }
      />

      {children ??
        (isLoading ? (
          <div ref={trackRef} className={trackClass}>
            {Array.from({ length: skeletonCount }).map((_, index) => (
              <ContentCardSkeleton
                key={index}
                pulse={pulseSkeletons}
                showPopularity={showPopularity}
                className="w-40 sm:w-48 md:w-52 shrink-0 snap-start"
              />
            ))}
          </div>
        ) : (
          <motion.div
            key="loaded"
            ref={trackRef}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: WATCHIO_EASE }}
            className={trackClass}
          >
            {items.map((item) => {
              const key = item.uid ?? item.id
              return (
                <div key={key} className="w-40 sm:w-48 md:w-52 shrink-0 snap-start">
                  <ContentCard
                    item={item}
                    posterSize="md"
                    posterSizes={CAROUSEL_POSTER_SIZES}
                    showPopularity={showPopularity}
                    showCompletedBadge={showCompletedBadge}
                    isCompareSelected={compareSelectedIds.includes(key)}
                    onSelect={onSelectItem}
                    onQuickWatchlist={onQuickWatchlist}
                    onWatchlistChange={onWatchlistChange}
                    onQuickCompare={onQuickCompare}
                  />
                </div>
              )
            })}
          </motion.div>
        ))}
    </section>
  )
}
