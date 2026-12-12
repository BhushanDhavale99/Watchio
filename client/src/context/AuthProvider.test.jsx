import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import { AuthProvider } from './AuthProvider'
import { useAuth } from '@/hooks/useAuth'
import { AUTH_STORAGE_KEY, STORAGE_KEYS } from '@/config/constants'

let authCallback = null
let activeListeners = 0
let subscribeCalls = 0
let unsubscribeCalls = 0

const mockGetSession = vi.fn()
const mockSignOut = vi.fn()
const mockGetMyProfile = vi.fn()
const mockUpdateMyProfile = vi.fn()

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    info: vi.fn(),
    error: vi.fn()
  }
}))

vi.mock('@/lib/supabase', () => ({
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  isSupabaseConfigured: true,
  INITIAL_AUTH_URL: { isRecoveryLink: false, hasAuthPayload: false, error: null },
  supabase: {
    auth: {
      getSession: (...args) => mockGetSession(...args),
      signOut: (...args) => mockSignOut(...args),
      onAuthStateChange: (cb) => {
        subscribeCalls += 1
        activeListeners += 1
        authCallback = cb
        return {
          data: {
            subscription: {
              unsubscribe: () => {
                unsubscribeCalls += 1
                activeListeners -= 1
              }
            }
          }
        }
      }
    }
  }
}))

vi.mock('@/services/profile.service', () => ({
  profileService: {
    getMyProfile: (...args) => mockGetMyProfile(...args),
    updateMyProfile: (...args) => mockUpdateMyProfile(...args)
  }
}))

function AuthConsumer() {
  const auth = useAuth()
  return (
    <div>
      <span data-testid="status">{auth.status}</span>
      <span data-testid="recovery">{String(auth.isRecovery)}</span>
      <span data-testid="profile-status">{auth.profileStatus}</span>
      <span data-testid="profile-error">{auth.profileError}</span>
      <span data-testid="username">{auth.profile?.username || ''}</span>
      <button type="button" onClick={() => auth.signOut()}>
        Sign out
      </button>
      <button type="button" onClick={() => auth.finishRecovery()}>
        Finish recovery
      </button>
    </div>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  authCallback = null
  activeListeners = 0
  subscribeCalls = 0
  unsubscribeCalls = 0
  localStorage.clear()
  sessionStorage.clear()
  mockGetSession.mockResolvedValue({ data: { session: null }, error: null })
  mockSignOut.mockResolvedValue({ error: null })
  mockGetMyProfile.mockResolvedValue({
    id: 'user-1',
    username: 'cinema_fan',
    avatar_url: null
  })
})

afterEach(() => {
  cleanup()
})

describe('AuthProvider', () => {
  it('maintains exactly one live listener under StrictMode and restores session + profile once', async () => {
    const fakeSession = { access_token: 'jwt-1', user: { id: 'user-1', email: 'u@example.com' } }
    mockGetSession.mockResolvedValue({ data: { session: fakeSession }, error: null })

    const { unmount } = render(
      <StrictMode>
        <AuthProvider>
          <AuthConsumer />
        </AuthProvider>
      </StrictMode>
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated')
      expect(screen.getByTestId('profile-status').textContent).toBe('ready')
    })

    expect(subscribeCalls).toBe(2)
    expect(unsubscribeCalls).toBe(1)
    expect(activeListeners).toBe(1)
    expect(screen.getByTestId('username').textContent).toBe('cinema_fan')
    expect(mockGetMyProfile).toHaveBeenCalledTimes(1)

    unmount()
    expect(activeListeners).toBe(0)
  })

  it('tracks PASSWORD_RECOVERY, clears stale flag on SIGNED_OUT, and exposes profile errors', async () => {
    mockGetMyProfile.mockRejectedValueOnce(new Error('Profile lookup failed'))

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
    })

    const recoverySession = { access_token: 'rec-jwt', user: { id: 'user-2', email: 'r@example.com' } }
    act(() => {
      authCallback('PASSWORD_RECOVERY', recoverySession)
    })

    expect(screen.getByTestId('recovery').textContent).toBe('true')
    expect(sessionStorage.getItem(STORAGE_KEYS.recovery)).toBe('1')
    expect(mockGetMyProfile).not.toHaveBeenCalled()

    // Normal sign in triggers profile fetch and shows error cleanly
    act(() => {
      authCallback('SIGNED_OUT', null)
    })
    expect(screen.getByTestId('recovery').textContent).toBe('false')
    expect(sessionStorage.getItem(STORAGE_KEYS.recovery)).toBeNull()

    act(() => {
      authCallback('SIGNED_IN', { access_token: 'jwt-2', user: { id: 'user-3' } })
    })
    await waitFor(() => {
      expect(screen.getByTestId('profile-status').textContent).toBe('error')
    })
    expect(screen.getByTestId('profile-error').textContent).toBe('Profile lookup failed')
  })

  it('clears state and storage on signOut even on network failure and handles bfcache pageshow', async () => {
    const fakeSession = { access_token: 'jwt-1', user: { id: 'user-1', email: 'u@example.com' } }
    mockGetSession.mockResolvedValueOnce({ data: { session: fakeSession }, error: null })
    mockSignOut.mockRejectedValueOnce(new Error('Network offline'))
    localStorage.setItem(AUTH_STORAGE_KEY, '{"token":"secret"}')
    localStorage.setItem('sb-test-auth-token', 'x')
    sessionStorage.setItem(STORAGE_KEYS.recovery, '1')

    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('authenticated')
    })

    await act(async () => {
      screen.getByRole('button', { name: 'Sign out' }).click()
    })

    expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
    expect(screen.getByTestId('username').textContent).toBe('')
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull()
    expect(localStorage.getItem('sb-test-auth-token')).toBeNull()
    expect(sessionStorage.getItem(STORAGE_KEYS.recovery)).toBeNull()

    // Sign back in then trigger bfcache pageshow with expired session
    act(() => {
      authCallback('SIGNED_IN', fakeSession)
    })
    expect(screen.getByTestId('status').textContent).toBe('authenticated')

    mockGetSession.mockResolvedValueOnce({ data: { session: null }, error: null })
    await act(async () => {
      const evt = new Event('pageshow')
      evt.persisted = true
      window.dispatchEvent(evt)
    })

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
    })
  })

  it('finishRecovery preserves isRecovery and authenticated status until signOut finishes', async () => {
    render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>
    )

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
    })

    act(() => {
      authCallback('PASSWORD_RECOVERY', { access_token: 'rec-jwt', user: { id: 'rec-1' } })
    })
    expect(screen.getByTestId('status').textContent).toBe('authenticated')
    expect(screen.getByTestId('recovery').textContent).toBe('true')
    expect(sessionStorage.getItem(STORAGE_KEYS.recovery)).toBe('1')

    let resolveSignOut
    mockSignOut.mockReturnValueOnce(
      new Promise((resolve) => {
        resolveSignOut = () => resolve({ error: null })
      })
    )

    act(() => {
      screen.getByRole('button', { name: 'Finish recovery' }).click()
    })

    // While signOut is still pending, status stays authenticated and isRecovery stays true
    expect(screen.getByTestId('recovery').textContent).toBe('true')
    expect(screen.getByTestId('status').textContent).toBe('authenticated')

    await act(async () => {
      resolveSignOut()
    })

    await waitFor(() => {
      expect(screen.getByTestId('status').textContent).toBe('unauthenticated')
    })
    expect(screen.getByTestId('recovery').textContent).toBe('false')
    expect(sessionStorage.getItem(STORAGE_KEYS.recovery)).toBeNull()
  })
})
