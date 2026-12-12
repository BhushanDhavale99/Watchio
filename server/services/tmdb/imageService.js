import { env } from '../../config/env.js'

export const TMDB_IMAGE_BASE = env.TMDB_IMAGE_BASE_URL || 'https://image.tmdb.org/t/p'

export const IMAGE_SIZES = Object.freeze({
  poster: Object.freeze({
    xs: 'w92',
    sm: 'w185',
    md: 'w342',
    lg: 'w500',
    xl: 'w780',
    original: 'original'
  }),
  backdrop: Object.freeze({
    sm: 'w300',
    md: 'w780',
    lg: 'w1280',
    original: 'original'
  }),
  profile: Object.freeze({
    sm: 'w185',
    md: 'h632',
    original: 'original'
  })
})

/**
 * Constructs a public TMDB image URL from a relative TMDB `/path.jpg` path.
 *
 * @param {string|null|undefined} path
 * @param {'poster'|'backdrop'|'profile'} [kind='poster']
 * @param {string} [size='lg']
 * @param {string} [baseUrl]
 * @returns {string|null}
 */
export function buildImageUrl(path, kind = 'poster', size = 'lg', baseUrl = TMDB_IMAGE_BASE) {
  if (typeof path !== 'string' || !path.startsWith('/')) return null
  const sizeToken = IMAGE_SIZES[kind]?.[size] || IMAGE_SIZES.poster.lg
  return `${baseUrl}/${sizeToken}${path}`
}

/**
 * Builds responsive srcSet entries for relative TMDB image paths.
 *
 * @param {string|null|undefined} path
 * @param {'poster'|'backdrop'|'profile'} [kind='poster']
 * @param {string} [baseUrl]
 * @returns {string|undefined}
 */
export function buildSrcSet(path, kind = 'poster', baseUrl = TMDB_IMAGE_BASE) {
  if (typeof path !== 'string' || !path.startsWith('/')) return undefined
  if (kind === 'backdrop') {
    return `${baseUrl}/w300${path} 300w, ${baseUrl}/w780${path} 780w, ${baseUrl}/w1280${path} 1280w`
  }
  if (kind === 'profile') {
    return `${baseUrl}/w185${path} 185w`
  }
  return `${baseUrl}/w185${path} 185w, ${baseUrl}/w342${path} 342w, ${baseUrl}/w500${path} 500w`
}
