import { useState, useEffect } from 'react'
import { cn } from '@/lib/utils'
import { buildSrcSet, createFallbackSvg, resolveMediaUrl } from '@/lib/image'

/**
 * Reusable image component prepared for TMDB posters, backdrops, and profile photos.
 * Automatically falls back to deterministic SVG visuals on missing/broken URLs.
 *
 * @param {object} props
 * @param {string|null|undefined} props.src
 * @param {string} props.alt
 * @param {'poster'|'backdrop'|'profile'} [props.kind='poster']
 * @param {'xs'|'sm'|'md'|'lg'|'xl'|'original'} [props.size='lg']
 * @param {string} [props.fallbackLabel]
 * @param {string} [props.srcSet]
 * @param {string} [props.sizes]
 * @param {'async'|'sync'|'auto'} [props.decoding='async']
 * @param {'lazy'|'eager'} [props.loading='lazy']
 * @param {string} [props.className]
 */
export function MediaImage({
  src,
  alt,
  kind = 'poster',
  size = 'lg',
  fallbackLabel,
  srcSet,
  sizes,
  decoding = 'async',
  loading = 'lazy',
  className,
  ...props
}) {
  const resolved = resolveMediaUrl(src, kind, size, fallbackLabel || alt)
  const [imgSrc, setImgSrc] = useState(resolved)

  useEffect(() => {
    setImgSrc((prev) => (prev === resolved ? prev : resolved))
  }, [resolved])

  const handleError = () => {
    const fallback = createFallbackSvg(kind, fallbackLabel || alt)
    if (imgSrc !== fallback) {
      setImgSrc(fallback)
    }
  }

  const isInlineSvgFallback = typeof imgSrc === 'string' && imgSrc.startsWith('data:image/svg+xml')
  const computedSrcSet = isInlineSvgFallback
    ? undefined
    : srcSet !== undefined
      ? srcSet
      : buildSrcSet(src, kind)

  return (
    <img
      src={imgSrc}
      srcSet={computedSrcSet}
      sizes={computedSrcSet ? sizes : undefined}
      alt={alt}
      loading={loading}
      decoding={decoding}
      onError={handleError}
      className={cn(
        'block h-full w-full object-cover',
        className
      )}
      {...props}
    />
  )
}
