import { Link, useLocation } from 'react-router-dom'
import { Menu, LogOut } from 'lucide-react'
import {
  Sheet,
  SheetTrigger,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
  SheetClose
} from '@/components/ui/sheet'
import { WatchioLogo } from '@/components/common/WatchioLogo'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { PRIMARY_NAV_ITEMS } from '@/config/navigation'
import { ROUTES } from '@/config/constants'
import { cn } from '@/lib/utils'

export function MobileNav() {
  const { pathname } = useLocation()
  const { profile, signOut } = useAuth()

  const isRouteActive = (matchPaths) => matchPaths.includes(pathname)
  const accountLabel = profile?.username ? `@${profile.username}` : 'Account'

  return (
    <Sheet>
      <SheetTrigger asChild>
        <button
          type="button"
          aria-label="Open navigation menu"
          className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/12 bg-[#121627] text-[#F8FAFC] hover:border-white/25 hover:bg-[#191E32] transition-colors lg:hidden cursor-pointer"
        >
          <Menu className="h-5 w-5" aria-hidden="true" />
        </button>
      </SheetTrigger>

      <SheetContent side="right" className="justify-between">
        <div>
          <SheetHeader className="border-b border-white/[0.08] pb-4">
            <SheetTitle className="sr-only">Watchio Navigation</SheetTitle>
            <SheetDescription className="sr-only">
              Navigate between Discover, Search, Compare, Watchlist, Recommendations, and Profile.
            </SheetDescription>
            <SheetClose asChild>
              <Link
                to={ROUTES.DISCOVER}
                className="inline-flex w-fit rounded-xl py-1 focus-visible:outline-2 focus-visible:outline-[#8B5CF6] focus-visible:outline-offset-2"
              >
                <WatchioLogo variant="full" size="sm" showTagline />
              </Link>
            </SheetClose>
          </SheetHeader>

          <nav aria-label="Mobile Navigation" className="mt-6 flex flex-col gap-1.5">
            {PRIMARY_NAV_ITEMS.map((item) => {
              const Icon = item.icon
              const active = isRouteActive(item.matchPaths)
              return (
                <SheetClose asChild key={item.id}>
                  <Link
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors',
                      active
                        ? 'bg-[#191E32] border border-[#8B5CF6]/45 text-[#F8FAFC]'
                        : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F8FAFC]'
                    )}
                  >
                    <Icon
                      className={cn('h-4 w-4 shrink-0', active ? 'text-[#38BDF8]' : 'text-[#8B5CF6]')}
                      aria-hidden="true"
                    />
                    <span>{item.label}</span>
                  </Link>
                </SheetClose>
              )
            })}
          </nav>
        </div>

        {/* Account & Sign Out */}
        <div className="space-y-3 border-t border-white/[0.08] pt-5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#9CA3AF]">
            Account
          </div>

          <SheetClose asChild>
            <Link
              to={ROUTES.PROFILE}
              className={cn(
                'flex min-h-[44px] items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition-colors',
                pathname === ROUTES.PROFILE
                  ? 'bg-[#191E32] border border-[#8B5CF6]/45 text-[#F8FAFC]'
                  : 'text-[#A1A1AA] hover:bg-white/[0.05] hover:text-[#F8FAFC]'
              )}
            >
              <UserAvatar profile={profile} size="sm" />
              <span className="truncate">{accountLabel}</span>
            </Link>
          </SheetClose>

          <SheetClose asChild>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              className="w-full min-h-[42px]"
              onClick={() => signOut()}
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Sign out</span>
            </Button>
          </SheetClose>
        </div>
      </SheetContent>
    </Sheet>
  )
}
