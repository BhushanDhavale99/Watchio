import { beforeEach, describe, expect, it, vi } from 'vitest'

const mockAuth = {
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  signOut: vi.fn()
}

vi.mock('@/lib/supabase', () => ({
  SUPABASE_URL: 'https://proj.supabase.co',
  SUPABASE_ANON_KEY: 'anon-key',
  supabase: { auth: mockAuth }
}))

const { authService } = await import('./authService')

describe('authService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
  })

  it('handles signUpWithEmail success, confirmation needed, and obfuscated duplicates', async () => {
    mockAuth.signUp.mockResolvedValueOnce({
      data: { user: { id: 'u1', identities: [{}] }, session: null },
      error: null
    })
    const res1 = await authService.signUpWithEmail({
      email: ' User@Example.com ',
      password: 'Password1',
      username: ' alex '
    })
    expect(res1).toEqual({ ok: true, data: { needsEmailConfirmation: true } })
    expect(mockAuth.signUp).toHaveBeenCalledWith({
      email: 'user@example.com',
      password: 'Password1',
      options: { data: { username: 'alex' }, emailRedirectTo: `${window.location.origin}/login` }
    })

    // Obfuscated existing email (empty identities)
    mockAuth.signUp.mockResolvedValueOnce({
      data: { user: { id: 'u1', identities: [] }, session: null },
      error: null
    })
    const dup1 = await authService.signUpWithEmail({
      email: 'dup@example.com',
      password: 'Password1',
      username: 'alex'
    })
    expect(dup1.ok).toBe(false)
    expect(dup1.error.code).toBe('user_already_exists')

    // Explicit error.code duplicate
    mockAuth.signUp.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { code: 'user_already_exists', message: 'User already registered' }
    })
    const dup2 = await authService.signUpWithEmail({
      email: 'dup@example.com',
      password: 'Password1',
      username: 'alex'
    })
    expect(dup2.ok).toBe(false)
    expect(dup2.error.code).toBe('user_already_exists')
  })

  it('maps signInWithPassword invalid credentials and network errors cleanly', async () => {
    mockAuth.signInWithPassword.mockResolvedValueOnce({
      error: { code: 'invalid_credentials', message: 'Invalid login credentials' }
    })
    const bad = await authService.signInWithPassword({ email: 'a@b.com', password: 'wrong' })
    expect(bad.ok).toBe(false)
    expect(bad.error.message).toMatch(/Incorrect/)

    mockAuth.signInWithPassword.mockRejectedValueOnce({
      name: 'AuthRetryableFetchError',
      status: 0,
      message: 'Failed to fetch'
    })
    const net = await authService.signInWithPassword({ email: 'a@b.com', password: 'Password1' })
    expect(net.ok).toBe(false)
    expect(net.error.code).toBe('network')
  })

  it('handles password reset requests and updatePassword errors', async () => {
    mockAuth.resetPasswordForEmail.mockResolvedValueOnce({ error: null })
    const resetRes = await authService.requestPasswordReset(' User@Test.io ')
    expect(resetRes).toEqual({ ok: true })
    expect(mockAuth.resetPasswordForEmail).toHaveBeenCalledWith('user@test.io', {
      redirectTo: `${window.location.origin}/reset-password`
    })

    mockAuth.updateUser.mockResolvedValueOnce({
      error: { code: 'same_password', message: 'Same password' }
    })
    const updRes = await authService.updatePassword('Password1')
    expect(updRes.ok).toBe(false)
    expect(updRes.error.code).toBe('same_password')
  })
})
