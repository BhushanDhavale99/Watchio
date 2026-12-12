import { useReducedMotion } from 'motion/react'
import { cn } from '@/lib/utils'

/**
 * Magic UI-inspired selective border beam highlight.
 * Uses pure CSS motion path and honors `prefers-reduced-motion`.
 */
export function BorderBeam({
  className,
  duration = 9,
  colorFrom = '#8B5CF6',
  colorTo = '#38BDF8'
}) {
  const shouldReduceMotion = useReducedMotion()

  if (shouldReduceMotion) {
    return null
  }

  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute inset-0 rounded-[inherit] border border-transparent',
        '[mask-clip:padding-box,border-box] [mask-composite:intersect]',
        '[mask-image:linear-gradient(transparent,transparent),linear-gradient(#000,#000)]',
        className
      )}
    >
      <div
        className="animate-watchio-beam absolute aspect-square w-36"
        style={{
          '--beam-duration': `${duration}s`,
          offsetPath: 'rect(0 auto auto 0 round 16px)',
          background: `linear-gradient(to left, ${colorFrom}, ${colorTo}, transparent)`
        }}
      />
    </div>
  )
}
