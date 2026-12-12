import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'motion/react'
import { RefreshCw } from 'lucide-react'
import { Navbar } from '@/components/navigation/Navbar'
import { Footer } from '@/components/layout/Footer'
import { CompareTray } from '@/components/compare/CompareTray'
import { SpotlightGlow } from '@/components/effects/SpotlightGlow'
import { Button } from '@/components/ui/button'
import { useAuth } from '@/hooks/useAuth'
import { useCompareSelection } from '@/hooks/useCompareSelection'
import { pageTransitionVariants } from '@/lib/motion'

export function MainLayout() {
  const { pathname } = useLocation()
  const { profileStatus, profileError, reloadProfile } = useAuth()
  const { selection } = useCompareSelection()

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [pathname])

  return (
    <div className="relative flex min-h-screen flex-col bg-[#080912] text-[#F8FAFC] overflow-x-clip">
      {/* Accessible Skip Link */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-xl focus:bg-[#8B5CF6] focus:px-4 focus:py-2 focus:text-sm focus:font-semibold focus:text-white"
      >
        Skip to main content
      </a>

      {/* Restrained Ambient Lighting */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <SpotlightGlow className="-top-48 left-1/2 h-[34rem] w-[54rem] -translate-x-1/2" />
        <SpotlightGlow variant="blue" className="bottom-0 -right-40 h-[26rem] w-[26rem]" />
      </div>

      {/* Main Application Header & Navigation */}
      <Navbar />

      {/* Non-blocking profile fetch failure banner */}
      {profileStatus === 'error' && (
        <div
          role="status"
          className="relative z-30 border-b border-amber-500/25 bg-amber-500/10 px-4 py-2 text-xs text-amber-200"
        >
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-3">
            <span>{profileError || "We couldn't load your profile."}</span>
            <Button type="button" variant="outline" size="sm" onClick={reloadProfile} className="h-7 px-2.5 text-xs">
              <RefreshCw className="h-3 w-3" aria-hidden="true" />
              <span>Retry</span>
            </Button>
          </div>
        </div>
      )}

      {/* Main Content Area with Smooth Route Transitions */}
      <main id="main-content" className={`relative z-10 flex-1${selection.length > 0 ? ' pb-24' : ''}`}>
        <AnimatePresence mode="wait">
          <motion.div
            key={pathname}
            variants={pageTransitionVariants}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>

      <CompareTray />

      {/* Main Application Footer */}
      <Footer />
    </div>
  )
}
