/**
 * Centralized image & media URL resolution utility.
 * Supports full HTTPS URLs, deterministic inline SVG fallback assets, and TMDB CDN paths.
 */

export const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p'

export const IMAGE_SIZES = {
  poster: {
    xs: 'w92',
    sm: 'w185',
    md: 'w342',
    lg: 'w500',
    xl: 'w780',
    original: 'original'
  },
  backdrop: {
    sm: 'w300',
    md: 'w780',
    lg: 'w1280',
    original: 'original'
  },
  profile: {
    sm: 'w185',
    md: 'h632',
    original: 'original'
  }
}

/**
 * Creates a clean SVG data URI fallback poster or backdrop so broken or missing
 * artwork never renders ugly browser broken-image icons.
 * @param {'poster'|'backdrop'|'profile'} kind
 * @param {string} [label]
 * @returns {string}
 */
export function createFallbackSvg(kind = 'poster', label = 'WATCHIO') {
  const safeLabel = String(label).replace(/[<>&"']/g, '').slice(0, 28)
  const dims =
    kind === 'backdrop'
      ? { w: 1280, h: 720 }
      : kind === 'profile'
        ? { w: 300, h: 300 }
        : { w: 400, h: 600 }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${dims.w}" height="${dims.h}" viewBox="0 0 ${dims.w} ${dims.h}">
    <defs>
      <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#0D1020"/>
        <stop offset="55%" stop-color="#121627"/>
        <stop offset="100%" stop-color="#191E32"/>
      </linearGradient>
      <radialGradient id="glow" cx="50%" cy="38%" r="55%">
        <stop offset="0%" stop-color="#8B5CF6" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#080912" stop-opacity="0"/>
      </radialGradient>
    </defs>
    <rect width="${dims.w}" height="${dims.h}" fill="url(#bg)"/>
    <rect width="${dims.w}" height="${dims.h}" fill="url(#glow)"/>
    <rect x="16" y="16" width="${dims.w - 32}" height="${dims.h - 32}" rx="12" fill="none" stroke="rgba(255,255,255,0.08)" stroke-width="1.5"/>
    <text x="50%" y="50%" dominant-baseline="middle" text-anchor="middle" fill="#A1A1AA" font-family="sans-serif" font-weight="700" font-size="${kind === 'backdrop' ? 28 : 16}" letter-spacing="3">${safeLabel || 'WATCHIO'}</text>
  </svg>`

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/**
 * Resolves a poster, backdrop, or profile path cleanly.
 * Supports full URLs, data URIs, local assets, or future TMDB `/abc.jpg` relative paths.
 * @param {string|null|undefined} path
 * @param {'poster'|'backdrop'|'profile'} [kind='poster']
 * @param {'xs'|'sm'|'md'|'lg'|'xl'|'original'} [size='lg']
 * @param {string} [fallbackLabel]
 * @returns {string}
 */
export function resolveMediaUrl(path, kind = 'poster', size = 'lg', fallbackLabel = 'WATCHIO') {
  if (!path) {
    return createFallbackSvg(kind, fallbackLabel)
  }

  if (
    path.startsWith('http://') ||
    path.startsWith('https://') ||
    path.startsWith('data:') ||
    path.startsWith('/placeholders/')
  ) {
    return path
  }

  // Ready for future TMDB relative image paths (e.g. "/kqjL17yufvn9OVLyXYpvtyrFfak.jpg")
  if (path.startsWith('/')) {
    const sizeToken = IMAGE_SIZES[kind]?.[size] || 'w500'
    return `${TMDB_IMAGE_BASE}/${sizeToken}${path}`
  }

  return path
}

/**
 * Builds responsive `srcSet` candidates for TMDB relative `/path.jpg` assets.
 * Returns undefined for local placeholders, full URLs, or data URIs.
 * @param {string|null|undefined} path
 * @param {'poster'|'backdrop'|'profile'} [kind='poster']
 * @returns {string|undefined}
 */
export function buildSrcSet(path, kind = 'poster') {
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.startsWith('/placeholders/')
  ) {
    return undefined
  }

  if (kind === 'backdrop') {
    return `${TMDB_IMAGE_BASE}/w300${path} 300w, ${TMDB_IMAGE_BASE}/w780${path} 780w, ${TMDB_IMAGE_BASE}/w1280${path} 1280w`
  }

  if (kind === 'profile') {
    return `${TMDB_IMAGE_BASE}/w185${path} 185w`
  }

  return `${TMDB_IMAGE_BASE}/w185${path} 185w, ${TMDB_IMAGE_BASE}/w342${path} 342w, ${TMDB_IMAGE_BASE}/w500${path} 500w`
}
