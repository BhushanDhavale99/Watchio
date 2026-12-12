import { MediaImage } from '@/components/common/MediaImage'
import { cn } from '@/lib/utils'

/**
 * Reusable 2:3 content poster frame with fallback support and optional overlay slot.
 * Keeps poster geometry consistent across cards, carousels, compare slots, and detail pages.
 *
 * @param {object} props
 * @param {string|null|undefined} props.src
 * @param {string} props.alt
 * @param {'sm'|'md'|'lg'|'original'} [props.size='md']
 * @param {string} [props.sizes]
 * @param {'lazy'|'eager'} [props.loading='lazy']
 * @param {'high'|'low'|'auto'} [props.fetchPriority]
 * @param {string} [props.fallbackLabel]
 * @param {boolean} [props.zoomOnHover=true]
 * @param {import('react').ReactNode} [props.children]
 * @param {string} [props.className]
 */
export function ContentPoster({
  src,
  alt,
  size = 'md',
  sizes,
  loading = 'lazy',
  fetchPriority,
  fallbackLabel,
  zoomOnHover = true,
  children,
  className
}) {
  return (
    <div
      className={cn(
        'relative aspect-[2/3] w-full overflow-hidden rounded-2xl bg-[#0D1020]',
        className
      )}
    >
      <MediaImage
        src={src}
        alt={alt}
        kind="poster"
        size={size}
        sizes={sizes}
        loading={loading}
        fetchPriority={fetchPriority}
        fallbackLabel={fallbackLabel}
        className={cn(
          'transition-transform duration-300 ease-out',
          zoomOnHover && 'group-hover:scale-[1.04]'
        )}
      />
      {children}
    </div>
  )
}
