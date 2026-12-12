import { Compass, Search, Scale, Bookmark, Sparkles } from 'lucide-react'
import { ROUTES } from './constants'

/**
 * Primary desktop & mobile navigation items shown inside authenticated/application shells.
 * Hidden on public auth screens (/login, /signup, /forgot-password, /reset-password).
 */
export const PRIMARY_NAV_ITEMS = [
  {
    id: 'discover',
    label: 'Discover',
    to: ROUTES.DISCOVER,
    matchPaths: [ROUTES.ROOT, ROUTES.DISCOVER],
    icon: Compass
  },
  {
    id: 'search',
    label: 'Search',
    to: ROUTES.SEARCH,
    matchPaths: [ROUTES.SEARCH],
    icon: Search
  },
  {
    id: 'compare',
    label: 'Compare',
    to: ROUTES.COMPARE,
    matchPaths: [ROUTES.COMPARE],
    icon: Scale
  },
  {
    id: 'watchlist',
    label: 'Watchlist',
    to: ROUTES.WATCHLIST,
    matchPaths: [ROUTES.WATCHLIST],
    icon: Bookmark
  },
  {
    id: 'recommendations',
    label: 'Recommendations',
    to: ROUTES.RECOMMENDATIONS,
    matchPaths: [ROUTES.RECOMMENDATIONS],
    icon: Sparkles
  }
]

export const FOOTER_LINKS = {
  application: [
    { label: 'Discover', to: ROUTES.DISCOVER },
    { label: 'Search', to: ROUTES.SEARCH },
    { label: 'Compare Arena', to: ROUTES.COMPARE },
    { label: 'Watchlist', to: ROUTES.WATCHLIST },
    { label: 'Recommendations', to: ROUTES.RECOMMENDATIONS }
  ],
  account: [
    { label: 'Profile & Top 3 Picks', to: ROUTES.PROFILE }
  ]
}
