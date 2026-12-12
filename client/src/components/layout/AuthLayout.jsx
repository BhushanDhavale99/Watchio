import { useEffect } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { motion, AnimatePresence } from 'motion/react'
import { SpotlightGlow } from '@/components/effects/SpotlightGlow'
import HexPulseBackground from '@/components/backgrounds/HexPulseBackground'
import { BRAND } from '@/config/constants'
import { pageTransitionVariants } from '@/lib/motion'

/**
 * Isolated public authentication layout used by /login, /signup,
 * /forgot-password, and /reset-password.
 * Intentionally excludes private application navigation per spec rules.
 */
export function AuthLayout() {
  const { pathname } = useLocation()

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' })
  }, [pathname])

  return (
    <div className="relative flex min-h-screen flex-col bg-[#080912] text-[#F8FAFC] overflow-x-clip">
      <HexPulseBackground />
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <SpotlightGlow className="-top-36 left-1/2 h-[30rem] w-[44rem] -translate-x-1/2" />
        <SpotlightGlow variant="blue" className="bottom-0 -right-32 h-[22rem] w-[22rem]" />
      </div>

      {/* Main Public Auth Content Viewport */}
      <main id="main-content" className="relative z-10 flex flex-1 items-center justify-center px-4 py-12">
        <AnimatePresence mode="wait">
          <motion.div
            key={pathname}
            variants={pageTransitionVariants}
            initial="initial"
            animate="animate"
            exit="exit"
            className="w-full max-w-md"
          >
            <Outlet />
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Minimal Auth Footer */}
      <footer className="relative z-10 border-t border-white/[0.06] py-5 text-center text-xs text-[#9CA3AF]">
        © {new Date().getFullYear()} {BRAND.name} — {BRAND.tagline}
      </footer>
    </div>
  )
}
