import { useState, useEffect } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { motion } from 'motion/react'
import { User, LogOut, ChevronDown, Settings } from 'lucide-react'
import { WatchioLogo } from '@/components/common/WatchioLogo'
import { UserAvatar } from '@/components/common/UserAvatar'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator
} from '@/components/ui/dropdown-menu'
import { MobileNav } from './MobileNav'
import { useAuth } from '@/hooks/useAuth'
import { PRIMARY_NAV_ITEMS } from '@/config/navigation'
import { ROUTES } from '@/config/constants'
import { cn } from '@/lib/utils'

export function Navbar() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const { profile, signOut } = useAuth()
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 18)
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  const isRouteActive = (matchPaths) => matchPaths.includes(pathname)
  const accountLabel = profile?.username ? `@${profile.username}` : 'Account'

  return (
    <header
      className={cn(
        'sticky top-0 z-40 w-full transition-colors duration-200',
        scrolled
          ? 'border-b border-white/[0.08] bg-[#080912]/90 backdrop-blur-md'
          : 'border-b border-transparent bg-[#080912]/75 backdrop-blur-sm'
      )}
    >
      <div className="flex h-16 w-full items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        {/* Brand Monogram & Wordmark */}
        <Link
          to={ROUTES.DISCOVER}
          aria-label="Watchio Discover"
          className="rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-[#8B5CF6] focus-visible:outline-offset-2 shrink-0"
        >
          <WatchioLogo variant="full" size="md" />
        </Link>

        {/* Desktop Primary Navigation (Discover, Search, Compare, Watchlist, Recommendations) */}
        <nav aria-label="Primary Navigation" className="hidden lg:flex items-center gap-1">
          {PRIMARY_NAV_ITEMS.map((item) => {
            const active = isRouteActive(item.matchPaths)
            const Icon = item.icon
            return (
              <Link
                key={item.id}
                to={item.to}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap',
                  active ? 'text-[#F8FAFC]' : 'text-[#A1A1AA] hover:text-[#F8FAFC] hover:bg-white/[0.04]'
                )}
              >
                {active && (
                  <motion.span
                    layoutId="watchio-desktop-nav-pill"
                    transition={{ type: 'spring', bounce: 0.18, duration: 0.4 }}
                    className="absolute inset-0 rounded-xl border border-[#8B5CF6]/40 bg-[#191E32]"
                  />
                )}
                <Icon
                  className={cn('relative z-10 h-4 w-4 shrink-0', active ? 'text-[#38BDF8]' : 'text-[#A1A1AA]')}
                  aria-hidden="true"
                />
                <span className="relative z-10">{item.label}</span>
              </Link>
            )
          })}
        </nav>

        {/* Right Area: Profile/Avatar Area & Mobile Menu */}
        <div className="flex items-center gap-2 shrink-0">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label="Profile and account menu"
                className={cn(
                  'hidden sm:inline-flex h-10 items-center gap-2 rounded-xl border px-2.5 text-xs font-semibold transition-colors cursor-pointer',
                  pathname === ROUTES.PROFILE
                    ? 'border-[#8B5CF6]/55 bg-[#191E32] text-[#F8FAFC]'
                    : 'border-white/10 bg-[#121627] text-[#A1A1AA] hover:border-white/25 hover:text-[#F8FAFC]'
                )}
              >
                <UserAvatar profile={profile} size="sm" />
                <span className="hidden md:inline max-w-[140px] truncate text-[#F8FAFC]">
                  {accountLabel}
                </span>
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="max-w-[180px] truncate">{accountLabel}</DropdownMenuLabel>
              <DropdownMenuItem onSelect={() => navigate(ROUTES.PROFILE)}>
                <User className="h-3.5 w-3.5 text-[#8B5CF6]" aria-hidden="true" />
                <span>Profile &amp; Top 3 Picks</span>
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => navigate(`${ROUTES.PROFILE}#settings`)}>
                <Settings className="h-3.5 w-3.5 text-[#38BDF8]" aria-hidden="true" />
                <span>Account Settings</span>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => signOut()} className="text-red-300 focus:text-red-200">
                <LogOut className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />
                <span>Sign out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          {/* Mobile Drawer Trigger */}
          <MobileNav />
        </div>
      </div>
    </header>
  )
}
