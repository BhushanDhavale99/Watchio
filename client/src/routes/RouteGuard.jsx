import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { PageLoader } from '@/components/feedback/PageLoader'
import { AuthConfigError } from '@/components/auth/AuthConfigError'
import { useAuth } from '@/hooks/useAuth'
import { ROUTES } from '@/config/constants'
import { getSafeRedirectPath, locationToPath } from '@/lib/auth/redirect'

function AuthLoadingScreen() {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#080912]">
      <PageLoader label="Checking your session..." />
    </div>
  )
}

/** `/` decides between login, reset (recovery) and discover. Never renders private content. */
export function RootRoute() {
  const { status, isRecovery, configError } = useAuth()
  if (configError) return <AuthConfigError />
  if (status === 'loading') return <AuthLoadingScreen />
  if (status === 'authenticated') {
    return <Navigate to={isRecovery ? ROUTES.RESET_PASSWORD : ROUTES.DISCOVER} replace />
  }
  return <Navigate to={ROUTES.LOGIN} replace />
}

/** Every private route lives under this guard => new private routes are protected by default. */
export function ProtectedRoute() {
  const { status, isRecovery, configError } = useAuth()
  const location = useLocation()
  if (configError) return <AuthConfigError />
  if (status === 'loading') return <AuthLoadingScreen />
  if (status !== 'authenticated') {
    return <Navigate to={ROUTES.LOGIN} replace state={{ from: locationToPath(location) }} />
  }
  if (isRecovery) return <Navigate to={ROUTES.RESET_PASSWORD} replace />
  return <Outlet />
}

/** /login, /signup, /forgot-password. Authenticated users are sent onward; recovery sessions go to /reset-password. */
export function PublicOnlyRoute() {
  const { status, isRecovery, configError } = useAuth()
  const location = useLocation()
  const authenticated = status === 'authenticated'

  if (configError) return <AuthConfigError />
  if (status === 'loading') return <AuthLoadingScreen />
  if (authenticated) {
    if (isRecovery) return <Navigate to={ROUTES.RESET_PASSWORD} replace />
    const target = getSafeRedirectPath(location.state?.from)
    return <Navigate to={target} replace />
  }
  return <Outlet />
}

/** /reset-password: waits for auth init, then the PAGE decides valid-recovery vs invalid/expired. */
export function AuthReadyRoute() {
  const { status, configError } = useAuth()
  if (configError) return <AuthConfigError />
  if (status === 'loading') return <AuthLoadingScreen />
  return <Outlet />
}
