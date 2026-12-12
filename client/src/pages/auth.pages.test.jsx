import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import { TopPicksProvider } from '@/context/TopPicksProvider'
import LoginPage from './LoginPage'
import SignupPage from './SignupPage'
import ForgotPasswordPage from './ForgotPasswordPage'
import ResetPasswordPage from './ResetPasswordPage'

import ProfilePage from './ProfilePage'

const { mockNavigate, mockAuthService } = vi.hoisted(() => ({
  mockNavigate: vi.fn(),
  mockAuthService: {
    signInWithPassword: vi.fn(),
    signUpWithEmail: vi.fn(),
    requestPasswordReset: vi.fn(),
    updatePassword: vi.fn()
  }
}))

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual('react-router-dom')
  return {
    ...actual,
    useNavigate: () => mockNavigate
  }
})

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), info: vi.fn(), error: vi.fn() }
}))

vi.mock('@/services/authService', () => ({
  authService: mockAuthService
}))

// ProfilePage reads real watchlist counts; never hit the network from this suite.
vi.mock('@/services/watchlistService', () => ({
  watchlistService: { counts: vi.fn().mockResolvedValue({ completed: 0, plan_to_watch: 0, total: 0 }) }
}))
vi.mock('@/services/topPicksService', () => ({
  topPicksService: { list: vi.fn().mockResolvedValue([]) }
}))

function renderPage(ui, authOverrides = {}) {
  const value = {
    status: 'unauthenticated',
    isAuthenticated: false,
    isRecovery: false,
    urlError: null,
    clearUrlError: vi.fn(),
    finishRecovery: vi.fn().mockResolvedValue(undefined),
    ...authOverrides
  }
  return render(
    <AuthContext.Provider value={value}>
      <TopPicksProvider>
        <MemoryRouter>{ui}</MemoryRouter>
      </TopPicksProvider>
    </AuthContext.Provider>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
})

afterEach(() => {
  cleanup()
})

describe('Auth Pages', () => {
  it('LoginPage validates empty/invalid inputs, disables while submitting, and shows error without navigating', async () => {
    const user = userEvent.setup()
    renderPage(<LoginPage />)

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByText('Email is required.')).toBeTruthy()
    expect(screen.getByText('Password is required.')).toBeTruthy()

    await user.type(screen.getByLabelText(/Email address/), 'bad-email')
    await user.type(screen.getByLabelText(/^Password/, { selector: 'input' }), 'Password1')
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy()

    await user.clear(screen.getByLabelText(/Email address/))
    await user.type(screen.getByLabelText(/Email address/), 'user@example.com')

    let resolvePending
    mockAuthService.signInWithPassword.mockReturnValueOnce(
      new Promise((resolve) => {
        resolvePending = resolve
      })
    )

    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(screen.getByRole('button', { name: 'Sign in' }).disabled).toBe(true)

    resolvePending({ ok: false, error: { code: 'invalid_credentials', message: 'Incorrect email or password.' } })
    await waitFor(() => {
      expect(screen.getByText('Incorrect email or password.')).toBeTruthy()
    })

    mockAuthService.signInWithPassword.mockResolvedValueOnce({ ok: true })
    await user.click(screen.getByRole('button', { name: 'Sign in' }))
    await waitFor(() => expect(mockAuthService.signInWithPassword).toHaveBeenCalledTimes(2))
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('SignupPage validates fields, handles duplicate emails, and shows confirmation screen without navigating', async () => {
    const user = userEvent.setup()
    renderPage(<SignupPage />)

    await user.type(screen.getByLabelText(/Username/), 'a')
    await user.type(screen.getByLabelText(/Email address/), 'user@example.com')
    await user.type(screen.getByLabelText(/^Password/, { selector: 'input' }), 'weak')
    await user.type(screen.getByLabelText(/^Confirm password/, { selector: 'input' }), 'different')
    await user.click(screen.getByRole('button', { name: 'Create account' }))

    expect(screen.getByText(/Use 2–32 letters/)).toBeTruthy()
    expect(screen.getByText(/Use at least 8 characters/)).toBeTruthy()
    expect(screen.getByText('Passwords do not match.')).toBeTruthy()

    await user.clear(screen.getByLabelText(/Username/))
    await user.type(screen.getByLabelText(/Username/), 'cinema_fan')
    await user.clear(screen.getByLabelText(/^Password/, { selector: 'input' }))
    await user.type(screen.getByLabelText(/^Password/, { selector: 'input' }), 'GoodPass1')
    await user.clear(screen.getByLabelText(/^Confirm password/, { selector: 'input' }))
    await user.type(screen.getByLabelText(/^Confirm password/, { selector: 'input' }), 'GoodPass1')

    mockAuthService.signUpWithEmail.mockResolvedValueOnce({
      ok: false,
      error: { code: 'user_already_exists', message: 'An account with this email already exists. Try signing in instead.' }
    })
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => {
      expect(screen.getByText(/An account with this email already exists/)).toBeTruthy()
    })

    mockAuthService.signUpWithEmail.mockResolvedValueOnce({
      ok: true,
      data: { needsEmailConfirmation: true }
    })
    await user.click(screen.getByRole('button', { name: 'Create account' }))
    await waitFor(() => {
      expect(screen.getByText('Check your email')).toBeTruthy()
      expect(screen.getByText('user@example.com')).toBeTruthy()
    })
    expect(mockNavigate).not.toHaveBeenCalled()
  })

  it('ForgotPasswordPage validates email and displays generic confirmation message', async () => {
    const user = userEvent.setup()
    renderPage(<ForgotPasswordPage />)

    await user.type(screen.getByLabelText(/Email address/), 'not-an-email')
    await user.click(screen.getByRole('button', { name: 'Send reset link' }))
    expect(screen.getByText('Enter a valid email address.')).toBeTruthy()

    await user.clear(screen.getByLabelText(/Email address/))
    await user.type(screen.getByLabelText(/Email address/), 'user@example.com')
    mockAuthService.requestPasswordReset.mockResolvedValueOnce({ ok: true })

    await user.click(screen.getByRole('button', { name: 'Send reset link' }))
    await waitFor(() => {
      expect(screen.getByText('If an account exists for that email, a reset link is on its way.')).toBeTruthy()
    })
  })

  it('ResetPasswordPage blocks form without recovery session and handles update and cancel cleanly', async () => {
    const user = userEvent.setup()
    renderPage(<ResetPasswordPage />, { status: 'authenticated', isAuthenticated: true, isRecovery: false })
    expect(screen.getByText('Invalid or expired reset link')).toBeTruthy()
    expect(screen.queryByLabelText(/^New password/, { selector: 'input' })).toBeNull()

    cleanup()
    let resolveFinish
    const finishRecovery = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveFinish = resolve
        })
    )
    renderPage(<ResetPasswordPage />, { status: 'authenticated', isAuthenticated: true, isRecovery: true, finishRecovery })

    await user.type(screen.getByLabelText(/^New password/, { selector: 'input' }), 'NewPass123')
    await user.type(screen.getByLabelText(/^Confirm new password/, { selector: 'input' }), 'Mismatch123')
    await user.click(screen.getByRole('button', { name: 'Update password' }))
    expect(screen.getByText('Passwords do not match.')).toBeTruthy()

    await user.clear(screen.getByLabelText(/^Confirm new password/, { selector: 'input' }))
    await user.type(screen.getByLabelText(/^Confirm new password/, { selector: 'input' }), 'NewPass123')
    mockAuthService.updatePassword.mockResolvedValueOnce({ ok: true })

    await user.click(screen.getByRole('button', { name: 'Update password' }))
    await waitFor(() => {
      expect(screen.getByText('Password updated. Redirecting to sign in…')).toBeTruthy()
    })
    expect(screen.queryByText(/Invalid or expired/)).toBeNull()
    resolveFinish()
    await waitFor(() => {
      expect(finishRecovery).toHaveBeenCalledTimes(1)
      expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true })
    })

    // Cancel and sign out flow
    cleanup()
    vi.clearAllMocks()
    let resolveCancel
    const cancelFinish = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveCancel = resolve
        })
    )
    renderPage(<ResetPasswordPage />, {
      status: 'authenticated',
      isAuthenticated: true,
      isRecovery: true,
      finishRecovery: cancelFinish
    })

    await user.click(screen.getByRole('button', { name: 'Cancel and sign out' }))
    await waitFor(() => {
      expect(screen.getByText('Signing you out…')).toBeTruthy()
    })
    expect(screen.queryByText(/Invalid or expired/)).toBeNull()
    resolveCancel()
    await waitFor(() => {
      expect(cancelFinish).toHaveBeenCalledTimes(1)
      expect(mockNavigate).toHaveBeenCalledWith('/login', { replace: true })
    })
  })

  it('ProfilePage displays real profile, surfaces 409 username collisions, and removes avatar cleanly', async () => {
    const user = userEvent.setup()
    const updateProfile = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Username conflict'), { status: 409 }))
      .mockResolvedValueOnce({
        id: 'u1',
        username: 'cinema_fan',
        avatar_url: null,
        created_at: '2026-01-15T00:00:00Z'
      })

    renderPage(<ProfilePage />, {
      status: 'authenticated',
      isAuthenticated: true,
      user: { id: 'u1', email: 'fan@example.com' },
      profile: {
        id: 'u1',
        username: 'cinema_fan',
        avatar_url: 'https://example.com/a.jpg',
        created_at: '2026-01-15T00:00:00Z'
      },
      profileStatus: 'ready',
      profileError: '',
      reloadProfile: vi.fn(),
      updateProfile
    })

    expect(screen.getAllByText('@cinema_fan').length).toBeGreaterThan(0)
    expect(screen.getByText('fan@example.com')).toBeTruthy()

    const usernameInput = screen.getByLabelText(/Username/)
    await user.clear(usernameInput)
    await user.type(usernameInput, 'taken_name')
    await user.click(screen.getByRole('button', { name: 'Save changes' }))

    await waitFor(() => {
      expect(screen.getByText('Username is already taken.')).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Remove avatar' }))
    await waitFor(() => {
      expect(updateProfile).toHaveBeenCalledWith({ avatar_url: null })
    })
  })

  it('LoginPage exposes autofill name/autoComplete attributes and submits DOM-autofilled values', async () => {
    mockAuthService.signInWithPassword.mockResolvedValue({ ok: true, data: {} })
    renderPage(<LoginPage />)

    const emailInput = screen.getByLabelText(/Email address/i)
    const passwordInput = document.getElementById('login-password')

    expect(emailInput.getAttribute('type')).toBe('email')
    expect(emailInput.getAttribute('name')).toBe('email')
    expect(emailInput.getAttribute('autocomplete')).toBe('email')
    expect(passwordInput.getAttribute('name')).toBe('password')
    expect(passwordInput.getAttribute('autocomplete')).toBe('current-password')

    const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    nativeValueSetter.call(emailInput, 'autofill@example.com')
    nativeValueSetter.call(passwordInput, 'Secret123!')

    fireEvent.submit(emailInput.closest('form'))

    await waitFor(() => {
      expect(mockAuthService.signInWithPassword).toHaveBeenCalledWith({
        email: 'autofill@example.com',
        password: 'Secret123!'
      })
    })
  })

  it('SignupPage exposes autofill name/autoComplete attributes and submits DOM-autofilled values', async () => {
    mockAuthService.signUpWithEmail.mockResolvedValue({
      ok: true,
      data: { needsEmailConfirmation: true }
    })
    renderPage(<SignupPage />)

    const usernameInput = screen.getByLabelText(/Username/i)
    const emailInput = screen.getByLabelText(/Email address/i)
    const passwordInput = document.getElementById('signup-password')
    const confirmInput = document.getElementById('signup-confirm-password')

    expect(usernameInput.getAttribute('name')).toBe('username')
    expect(usernameInput.getAttribute('autocomplete')).toBe('username')
    expect(emailInput.getAttribute('type')).toBe('email')
    expect(emailInput.getAttribute('name')).toBe('email')
    expect(emailInput.getAttribute('autocomplete')).toBe('email')
    expect(passwordInput.getAttribute('name')).toBe('password')
    expect(passwordInput.getAttribute('autocomplete')).toBe('new-password')
    expect(confirmInput.getAttribute('name')).toBe('confirmPassword')
    expect(confirmInput.getAttribute('autocomplete')).toBe('new-password')

    const nativeValueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
    nativeValueSetter.call(usernameInput, 'new_user')
    nativeValueSetter.call(emailInput, 'newuser@example.com')
    nativeValueSetter.call(passwordInput, 'Password123!')
    nativeValueSetter.call(confirmInput, 'Password123!')

    fireEvent.submit(emailInput.closest('form'))

    await waitFor(() => {
      expect(mockAuthService.signUpWithEmail).toHaveBeenCalledWith({
        email: 'newuser@example.com',
        password: 'Password123!',
        username: 'new_user'
      })
    })
  })
})
