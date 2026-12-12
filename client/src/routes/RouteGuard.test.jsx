import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { AuthReadyRoute, ProtectedRoute, PublicOnlyRoute, RootRoute } from './RouteGuard'
import { ROUTES } from '@/config/constants'

afterEach(() => {
  cleanup()
  sessionStorage.clear()
})

function LocationProbe({ label }) {
  const loc = useLocation()
  return (
    <div>
      <span>{label}</span>
      <span data-testid="pathname">{loc.pathname}</span>
    </div>
  )
}

function renderWithAuth(authValue, initialEntry) {
  const defaultAuth = {
    configError: false,
    status: 'unauthenticated',
    isAuthenticated: false,
    isRecovery: false,
    ...authValue
  }

  return render(
    <AuthContext.Provider value={defaultAuth}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path={ROUTES.ROOT} element={<RootRoute />} />
          <Route element={<PublicOnlyRoute />}>
            <Route path={ROUTES.LOGIN} element={<LocationProbe label="LOGIN_SCREEN" />} />
            <Route path={ROUTES.SIGNUP} element={<LocationProbe label="SIGNUP_SCREEN" />} />
            <Route path={ROUTES.FORGOT_PASSWORD} element={<LocationProbe label="FORGOT_SCREEN" />} />
          </Route>
          <Route element={<AuthReadyRoute />}>
            <Route path={ROUTES.RESET_PASSWORD} element={<LocationProbe label="RESET_SCREEN" />} />
          </Route>
          <Route element={<ProtectedRoute />}>
            <Route path={ROUTES.DISCOVER} element={<LocationProbe label="PRIVATE_DISCOVER" />} />
            <Route path={ROUTES.SEARCH} element={<LocationProbe label="PRIVATE_SEARCH" />} />
            <Route path={ROUTES.COMPARE} element={<LocationProbe label="PRIVATE_COMPARE" />} />
            <Route path={ROUTES.WATCHLIST} element={<LocationProbe label="PRIVATE_WATCHLIST" />} />
            <Route path={ROUTES.RECOMMENDATIONS} element={<LocationProbe label="PRIVATE_RECOMMENDATIONS" />} />
            <Route path={ROUTES.PROFILE} element={<LocationProbe label="PRIVATE_PROFILE" />} />
            <Route path={ROUTES.MOVIE_DETAILS} element={<LocationProbe label="PRIVATE_MOVIE" />} />
            <Route path={ROUTES.TV_DETAILS} element={<LocationProbe label="PRIVATE_TV" />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>
  )
}

describe('RouteGuard', () => {
  it('shows loader and renders zero private content while loading', () => {
    renderWithAuth({ status: 'loading' }, '/discover')
    expect(screen.getAllByText('Checking your session...').length).toBeGreaterThan(0)
    expect(screen.queryByText(/PRIVATE_/)).toBeNull()
  })

  it('redirects unauthenticated requests on all private routes to /login without rendering private content', () => {
    const privateRoutes = [
      '/discover',
      '/search',
      '/compare',
      '/watchlist',
      '/recommendations',
      '/profile',
      '/movie/603',
      '/tv/1399'
    ]

    for (const path of privateRoutes) {
      cleanup()
      renderWithAuth({ status: 'unauthenticated' }, path)
      expect(screen.getByText('LOGIN_SCREEN')).toBeTruthy()
      expect(screen.getByTestId('pathname').textContent).toBe('/login')
      expect(screen.queryByText(/PRIVATE_/)).toBeNull()
    }
  })

  it('allows authenticated access to private routes and redirects /login and /signup to /discover', () => {
    renderWithAuth({ status: 'authenticated', isAuthenticated: true }, '/profile')
    expect(screen.getByText('PRIVATE_PROFILE')).toBeTruthy()

    cleanup()
    renderWithAuth({ status: 'authenticated', isAuthenticated: true }, '/login')
    expect(screen.getByText('PRIVATE_DISCOVER')).toBeTruthy()
    expect(screen.getByTestId('pathname').textContent).toBe('/discover')

    cleanup()
    renderWithAuth({ status: 'authenticated', isAuthenticated: true }, '/signup')
    expect(screen.getByText('PRIVATE_DISCOVER')).toBeTruthy()
    expect(screen.getByTestId('pathname').textContent).toBe('/discover')
  })

  it('honours safe internal `from` state and rejects external open redirects', () => {
    renderWithAuth(
      { status: 'authenticated', isAuthenticated: true },
      { pathname: '/login', state: { from: '/movie/603' } }
    )
    expect(screen.getByText('PRIVATE_MOVIE')).toBeTruthy()
    expect(screen.getByTestId('pathname').textContent).toBe('/movie/603')

    cleanup()
    renderWithAuth(
      { status: 'authenticated', isAuthenticated: true },
      { pathname: '/login', state: { from: '//evil.com' } }
    )
    expect(screen.getByText('PRIVATE_DISCOVER')).toBeTruthy()
    expect(screen.getByTestId('pathname').textContent).toBe('/discover')
  })

  it('locks recovery sessions strictly to /reset-password and handles / entry cleanly', () => {
    renderWithAuth({ status: 'authenticated', isAuthenticated: true, isRecovery: true }, '/discover')
    expect(screen.getByText('RESET_SCREEN')).toBeTruthy()
    expect(screen.getByTestId('pathname').textContent).toBe('/reset-password')

    cleanup()
    renderWithAuth({ status: 'authenticated', isAuthenticated: true, isRecovery: true }, '/login')
    expect(screen.getByText('RESET_SCREEN')).toBeTruthy()

    cleanup()
    renderWithAuth({ status: 'unauthenticated' }, '/')
    expect(screen.getByTestId('pathname').textContent).toBe('/login')

    cleanup()
    renderWithAuth({ status: 'authenticated', isAuthenticated: true }, '/')
    expect(screen.getByTestId('pathname').textContent).toBe('/discover')

    cleanup()
    renderWithAuth({ status: 'authenticated', isAuthenticated: true, isRecovery: true }, '/')
    expect(screen.getByTestId('pathname').textContent).toBe('/reset-password')
  })
})
