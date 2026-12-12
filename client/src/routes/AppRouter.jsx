import { lazy, Suspense } from 'react'
import { Routes, Route } from 'react-router-dom'
import { MainLayout } from '@/layouts/MainLayout'
import { AuthLayout } from '@/layouts/AuthLayout'
import { PageLoader } from '@/components/feedback/PageLoader'
import { ErrorBoundary } from '@/components/feedback/ErrorBoundary'
import {
  RootRoute,
  ProtectedRoute,
  PublicOnlyRoute,
  AuthReadyRoute
} from './RouteGuard'
import { ROUTES } from '@/config/constants'

const DiscoverPage = lazy(() => import('@/pages/DiscoverPage'))
const SearchPage = lazy(() => import('@/pages/SearchPage'))
const ComparePage = lazy(() => import('@/pages/ComparePage'))
const WatchlistPage = lazy(() => import('@/pages/WatchlistPage'))
const RecommendationsPage = lazy(() => import('@/pages/RecommendationsPage'))
const ProfilePage = lazy(() => import('@/pages/ProfilePage'))
const MovieDetailsPage = lazy(() => import('@/pages/MovieDetailsPage'))
const TvDetailsPage = lazy(() => import('@/pages/TvDetailsPage'))
const LoginPage = lazy(() => import('@/pages/LoginPage'))
const SignupPage = lazy(() => import('@/pages/SignupPage'))
const ForgotPasswordPage = lazy(() => import('@/pages/ForgotPasswordPage'))
const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage'))
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'))

/**
 * Centralized routing tree enforcing mandatory authentication on all private routes.
 */
export function AppRouter() {
  return (
    <ErrorBoundary>
      <Suspense fallback={<PageLoader />}>
        <Routes>
          <Route path={ROUTES.ROOT} element={<RootRoute />} />

          <Route element={<PublicOnlyRoute />}>
            <Route element={<AuthLayout />}>
              <Route path={ROUTES.LOGIN} element={<LoginPage />} />
              <Route path={ROUTES.SIGNUP} element={<SignupPage />} />
              <Route path={ROUTES.FORGOT_PASSWORD} element={<ForgotPasswordPage />} />
            </Route>
          </Route>

          <Route element={<AuthReadyRoute />}>
            <Route element={<AuthLayout />}>
              <Route path={ROUTES.RESET_PASSWORD} element={<ResetPasswordPage />} />
            </Route>
          </Route>

          <Route element={<ProtectedRoute />}>
            <Route element={<MainLayout />}>
              <Route path={ROUTES.DISCOVER} element={<DiscoverPage />} />
              <Route path={ROUTES.SEARCH} element={<SearchPage />} />
              <Route path={ROUTES.COMPARE} element={<ComparePage />} />
              <Route path={ROUTES.WATCHLIST} element={<WatchlistPage />} />
              <Route path={ROUTES.RECOMMENDATIONS} element={<RecommendationsPage />} />
              <Route path={ROUTES.PROFILE} element={<ProfilePage />} />
              <Route path={ROUTES.MOVIE_DETAILS} element={<MovieDetailsPage />} />
              <Route path={ROUTES.TV_DETAILS} element={<TvDetailsPage />} />
              <Route path="*" element={<NotFoundPage />} />
            </Route>
          </Route>
        </Routes>
      </Suspense>
    </ErrorBoundary>
  )
}
