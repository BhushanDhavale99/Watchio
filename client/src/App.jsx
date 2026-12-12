import { BrowserRouter } from 'react-router-dom'
import { MotionConfig } from 'motion/react'
import { TooltipProvider } from '@/components/ui/tooltip'
import { WatchioToaster } from '@/components/ui/sonner'
import { AuthProvider } from '@/context/AuthProvider'
import { WatchlistProvider } from '@/context/WatchlistProvider'
import { TopPicksProvider } from '@/context/TopPicksProvider'
import { CompareSelectionProvider } from '@/context/CompareSelectionProvider'
import { AppRouter } from '@/routes/AppRouter'

/**
 * Application root shell configuring Router, Auth/Watchlist/Compare providers,
 * reduced-motion accessibility, global tooltips, and Watchio-themed Sonner toast notifications.
 */
export function App() {
  return (
    <MotionConfig reducedMotion="user">
      <TooltipProvider delayDuration={200}>
        <BrowserRouter>
          <AuthProvider>
            <WatchlistProvider>
              <TopPicksProvider>
                <CompareSelectionProvider>
                  <AppRouter />
                  <WatchioToaster />
                </CompareSelectionProvider>
              </TopPicksProvider>
            </WatchlistProvider>
          </AuthProvider>
        </BrowserRouter>
      </TooltipProvider>
    </MotionConfig>
  )
}

export default App
