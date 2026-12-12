import { cn } from '@/lib/utils'

/**
 * Aceternity UI-inspired restrained ambient lighting effect.
 * Adds quiet depth behind hero and showcase bands without visual clutter.
 */
export function SpotlightGlow({ className, variant = 'violet' }) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'pointer-events-none absolute rounded-full opacity-80',
        variant === 'blue' ? 'watchio-glow-blue' : 'watchio-glow-violet',
        className
      )}
    />
  )
}
