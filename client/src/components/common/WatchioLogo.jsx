import { cn } from '@/lib/utils'

const MARK_RATIO = 1284 / 796
const MARK_HEIGHT = { sm: 24, md: 32, lg: 44 }
const WORDMARK_SIZES = { sm: 'text-base', md: 'text-xl', lg: 'text-2xl' }

/**
 * Reusable Watchio brand logo component.
 * Renders either the W monogram mark alone (`variant="icon"`)
 * or alongside the crisp WATCHIO wordmark (`variant="full"`).
 *
 * @param {object} props
 * @param {'icon'|'full'} [props.variant='full']
 * @param {'sm'|'md'|'lg'} [props.size='md']
 * @param {boolean} [props.showTagline=false]
 * @param {string} [props.className]
 */
export function WatchioLogo({ variant = 'full', size = 'md', showTagline = false, className }) {
  const height = MARK_HEIGHT[size] ?? MARK_HEIGHT.md
  const width = Math.round(height * MARK_RATIO)
  const isFull = variant === 'full'
  return (
    <span className={cn('inline-flex items-center gap-2.5 select-none', className)}>
      <img
        src="/brand/watchio-w.png"
        width={width}
        height={height}
        alt={isFull ? '' : 'Watchio'}
        aria-hidden={isFull ? 'true' : undefined}
        draggable={false}
        decoding="async"
        className="shrink-0 bg-transparent object-contain"
        style={{ width, height }}
      />
      {isFull && (
        <span className="flex flex-col leading-none">
          <span className={cn('font-bold tracking-tight text-[#F8FAFC] font-[var(--font-display)]', WORDMARK_SIZES[size] ?? WORDMARK_SIZES.md)}>
            Watch<span className="watchio-gradient-text">io</span>
          </span>
          {showTagline && (
            <span className="mt-1 text-[10px] font-medium uppercase tracking-[0.2em] text-[#A1A1AA]">
              Discover · Compare · Watch
            </span>
          )}
        </span>
      )}
    </span>
  )
}
