/**
 * Application-wide constants, routes, and strict domain rules.
 * Watchio supports Movies and TV Series exclusively (no anime entities or UI).
 */

export const BRAND = {
  name: 'Watchio',
  tagline: 'Discover. Compare. Watch.'
}

export const ROUTES = {
  ROOT: '/',
  LOGIN: '/login',
  SIGNUP: '/signup',
  FORGOT_PASSWORD: '/forgot-password',
  RESET_PASSWORD: '/reset-password',
  DISCOVER: '/discover',
  SEARCH: '/search',
  COMPARE: '/compare',
  WATCHLIST: '/watchlist',
  RECOMMENDATIONS: '/recommendations',
  PROFILE: '/profile',
  MOVIE_DETAILS: '/movie/:id',
  TV_DETAILS: '/tv/:id'
}

/**
 * Helper route builders for dynamic detail links.
 */
export const buildDetailRoute = {
  movie: (id) => `/movie/${id}`,
  tv: (id) => `/tv/${id}`
}

/**
 * Route architecture configuration for Phase 4 mandatory authentication.
 */
export const AUTH_ROUTE_CONFIG = {
  unauthenticatedLanding: ROUTES.LOGIN,
  authenticatedLanding: ROUTES.DISCOVER
}

export const AUTH_STORAGE_KEY = 'watchio-auth'

export const STORAGE_KEYS = {
  recovery: 'watchio:recovery',
  compareSelection: 'watchio:compare-selection'
}

export const WATCHLIST_API_STATUS = {
  PLAN: 'plan_to_watch',
  COMPLETED: 'completed'
}

export const SORT_OPTIONS = [
  { id: 'popularity', label: 'Popularity' },
  { id: 'rating', label: 'Highest Rated' },
  { id: 'newest', label: 'Newest Releases' }
]

/**
 * Strictly supported comparison modes in Watchio.
 * Movie vs TV Series is intentionally unsupported.
 */
export const COMPARISON_MODES = [
  {
    id: 'movie-vs-movie',
    label: 'Movie vs Movie',
    shortLabel: 'Movies',
    description: 'Compare two feature films side by side across direction, pacing, and acclaim.'
  },
  {
    id: 'series-vs-series',
    label: 'TV Series vs TV Series',
    shortLabel: 'TV Series',
    description: 'Compare two television series across storytelling depth, ensemble, and longevity.'
  },
  {
    id: 'season-vs-season',
    label: 'Season vs Season',
    shortLabel: 'Seasons',
    description: 'Compare two seasons selected from the exact same TV series.'
  }
]

/**
 * Strictly supported Watchlist status categories (exactly two).
 */
export const WATCHLIST_STATUSES = [
  { id: 'plan-to-watch', label: 'Plan to Watch' },
  { id: 'completed', label: 'Completed' }
]

/**
 * Strictly supported Recommendation positions (exactly three).
 */
export const RECOMMENDATION_SLOTS = [
  { id: 'perfect-match', label: 'Perfect Match', badge: 'Primary Affinity' },
  { id: 'strong-match', label: 'Strong Match', badge: 'High Alignment' },
  { id: 'wildcard', label: 'Wildcard', badge: 'Exploratory Pick' }
]

export const TOP_PICKS_MAX = 3
