import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

/**
 * Matching skeleton placeholder for `ContentCard` preserving exact 2:3 geometry.
 */
export function ContentCardSkeleton({ className, pulse = true, showPopularity = false }) {
  const animClass = pulse ? undefined : 'animate-none'
  return (
    <div
      aria-hidden="true"
      className={cn(
        'flex flex-col overflow-hidden rounded-2xl border border-white/[0.06] bg-[#121627]',
        className
      )}
    >
      <Skeleton className={cn('aspect-[2/3] w-full rounded-none', animClass)} />
      <div className="space-y-2 p-3.5">
        <Skeleton className={cn('h-4 w-4/5 rounded-md', animClass)} />
        <div className="flex items-center justify-between gap-2">
          <Skeleton className={cn('h-3 w-10 rounded-md', animClass)} />
          <Skeleton className={cn('h-3 w-16 rounded-md', animClass)} />
        </div>
        {showPopularity && (
          <div className="mt-2.5 border-t border-white/[0.06] pt-2">
            <Skeleton className={cn('h-3 w-20 rounded-md', animClass)} />
          </div>
        )}
      </div>
    </div>
  )
}
