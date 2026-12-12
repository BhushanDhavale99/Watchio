import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { AuthContext } from '@/context/authContext'
import ProfilePage from './ProfilePage'

const { counts, toastMock, avatarSvc, reqReset } = vi.hoisted(() => ({
  counts: vi.fn(),
  toastMock: { success: vi.fn(), info: vi.fn(), error: vi.fn() },
  avatarSvc: { upload: vi.fn(), removePath: vi.fn() },
  reqReset: vi.fn()
}))
vi.mock('@/lib/supabase', () => ({ SUPABASE_URL: 'https://abc.supabase.co', supabase: { storage: { from: vi.fn() } } }))
vi.mock('@/services/avatarService', async (orig) => ({ ...(await orig()), avatarService: avatarSvc }))
vi.mock('@/services/authService', () => ({ authService: { requestPasswordReset: reqReset } }))
vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('@/services/watchlistService', () => ({ watchlistService: { counts } }))
vi.mock('@/components/top-picks/TopPicksSection', () => ({ TopPicksSection: () => <section aria-label="Top 3 Picks" /> }))

const baseAuth = (over = {}) => ({
  status: 'authenticated',
  isAuthenticated: true,
  user: { id: 'u1', email: 'fan@example.com' },
  profile: { id: 'u1', username: 'cinema_fan', avatar_url: null, created_at: '2026-01-15T00:00:00Z' },
  profileStatus: 'ready',
  profileError: '',
  reloadProfile: vi.fn(),
  updateProfile: vi.fn().mockResolvedValue({}),
  ...over
})
const renderProfile = (auth = baseAuth()) =>
  render(
    <AuthContext.Provider value={auth}>
      <MemoryRouter>
        <ProfilePage />
      </MemoryRouter>
    </AuthContext.Provider>
  )

beforeEach(() => {
  vi.clearAllMocks()
  counts.mockResolvedValue({ completed: 1, plan_to_watch: 1 })
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(() => cleanup())

describe('ProfilePage (Phase 10)', () => {
  it('has no preview data and shows the real account info (username, email, member since)', () => {
    const src = fs.readFileSync(path.resolve(path.dirname(fileURLToPath(import.meta.url)), './ProfilePage.jsx'), 'utf8')
    expect(src).not.toContain('PREVIEW_')
    renderProfile()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('@cinema_fan')
    expect(screen.getByText('fan@example.com')).toBeTruthy()
    expect(screen.getByText(/Member since Jan 2026/)).toBeTruthy()
    expect(screen.getByRole('region', { name: 'Top 3 Picks' })).toBeTruthy()
  })

  it('shows the initials fallback (never a broken image) when there is no avatar', () => {
    const { container } = renderProfile()
    expect(container.querySelector('img')).toBeNull()
    expect(screen.getAllByText('CI').length).toBeGreaterThan(0)
  })

  it('"Edit profile" scrolls to settings and focuses the username field; "Account settings" scrolls without stealing focus', async () => {
    const user = userEvent.setup()
    renderProfile()
    await user.click(screen.getByRole('button', { name: /Edit profile/ }))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    expect(document.activeElement).toBe(document.getElementById('settings-username'))
    document.activeElement.blur()
    await user.click(screen.getByRole('button', { name: /Account settings/ }))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2)
    expect(document.activeElement).not.toBe(document.getElementById('settings-username'))
    expect(screen.getByRole('link', { name: /Open Watchlist/ }).getAttribute('href')).toBe('/watchlist')
  })

  it('offers photo upload next to the URL fallback and keeps Save disabled for a missing profile', () => {
    renderProfile()
    expect(screen.getByRole('button', { name: /Upload photo/ })).toBeTruthy()
    expect(screen.getByLabelText(/Or use an image URL/)).toBeTruthy()
    cleanup()
    renderProfile(baseAuth({ profile: null, profileStatus: 'loading' }))
    expect(screen.getByRole('button', { name: /Save changes/ }).disabled).toBe(true)
    expect(screen.getByRole('button', { name: /Edit profile/ }).disabled).toBe(true)
    expect(screen.getByText('Loading profile details...')).toBeTruthy()
  })

  it('shows a retry when the profile failed to load and does not display fake profile data', async () => {
    const user = userEvent.setup()
    const reloadProfile = vi.fn()
    renderProfile(baseAuth({ profile: null, profileStatus: 'error', profileError: 'Profile service down', reloadProfile }))
    expect(screen.getByText('Profile service down')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Your Watchio Profile')
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    expect(reloadProfile).toHaveBeenCalled()
  })

  it('username editing validates, trims, blocks empty/invalid values, and reports duplicates', async () => {
    const user = userEvent.setup()
    const updateProfile = vi.fn().mockResolvedValue({})
    renderProfile(baseAuth({ updateProfile }))
    const input = screen.getByLabelText(/Username/)
    await user.clear(input)
    await user.click(screen.getByRole('button', { name: /Save changes/ }))
    expect(await screen.findByText('Username is required.')).toBeTruthy()
    await user.type(input, 'bad name!')
    await user.click(screen.getByRole('button', { name: /Save changes/ }))
    expect(await screen.findByText(/letters, numbers, dots, underscores or hyphens/)).toBeTruthy()
    expect(updateProfile).not.toHaveBeenCalled()

    await user.clear(input)
    await user.type(input, '  new_name  ')
    await user.click(screen.getByRole('button', { name: /Save changes/ }))
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ username: 'new_name' }))

    updateProfile.mockRejectedValueOnce(Object.assign(new Error('dup'), { status: 409 }))
    await user.clear(input)
    await user.type(input, 'taken')
    await user.click(screen.getByRole('button', { name: /Save changes/ }))
    expect(await screen.findByText('Username is already taken.')).toBeTruthy()
  })

  it('removes an uploaded own avatar after DB update succeeds and skips delete on external URLs or DB failures', async () => {
    const user = userEvent.setup()
    const ownUrl = 'https://abc.supabase.co/storage/v1/object/public/avatars/u1/old-photo.webp'
    const order = []
    avatarSvc.removePath.mockImplementation(async () => { order.push('remove'); return true })
    const updateProfile = vi.fn().mockImplementation(async () => { order.push('update'); return {} })

    renderProfile(baseAuth({
      profile: { id: 'u1', username: 'cinema_fan', avatar_url: ownUrl, created_at: '2026-01-15T00:00:00Z' },
      updateProfile
    }))
    await user.click(screen.getByRole('button', { name: /Remove avatar/ }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Avatar removed.'))
    expect(order).toEqual(['update', 'remove'])
    expect(avatarSvc.removePath).toHaveBeenCalledWith('u1', 'u1/old-photo.webp')

    vi.clearAllMocks()
    cleanup()
    const failUpdate = vi.fn().mockRejectedValueOnce(new Error('DB write failed'))
    renderProfile(baseAuth({
      profile: { id: 'u1', username: 'cinema_fan', avatar_url: ownUrl, created_at: '2026-01-15T00:00:00Z' },
      updateProfile: failUpdate
    }))
    await user.click(screen.getByRole('button', { name: /Remove avatar/ }))
    expect(await screen.findByText('DB write failed')).toBeTruthy()
    expect(avatarSvc.removePath).not.toHaveBeenCalled()
  })

  it('replaces an own uploaded avatar with an external URL or clears it cleanly, keeping saved state if cleanup fails', async () => {
    const user = userEvent.setup()
    const ownUrl = 'https://abc.supabase.co/storage/v1/object/public/avatars/u1/pic.webp'
    const updateProfile = vi.fn().mockResolvedValue({})
    avatarSvc.removePath.mockResolvedValueOnce(false)
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

    renderProfile(baseAuth({
      profile: { id: 'u1', username: 'cinema_fan', avatar_url: ownUrl, created_at: '2026-01-15T00:00:00Z' },
      updateProfile
    }))
    const urlInput = screen.getByLabelText(/Or use an image URL/)
    await user.clear(urlInput)
    await user.type(urlInput, 'https://example.com/new-avatar.png')
    await user.click(screen.getByRole('button', { name: /Save changes/ }))

    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Profile updated.'))
    expect(updateProfile).toHaveBeenCalledWith({ avatar_url: 'https://example.com/new-avatar.png' })
    expect(avatarSvc.removePath).toHaveBeenCalledWith('u1', 'u1/pic.webp')
    expect(warnSpy).toHaveBeenCalledWith('Watchio: previous avatar cleanup failed.')

    // External URL replaced with cleared URL does NOT call Storage remove
    vi.clearAllMocks()
    cleanup()
    const extUpdate = vi.fn().mockResolvedValue({})
    renderProfile(baseAuth({
      profile: { id: 'u1', username: 'cinema_fan', avatar_url: 'https://example.com/ext.png', created_at: '2026-01-15T00:00:00Z' },
      updateProfile: extUpdate
    }))
    const urlInput2 = screen.getByLabelText(/Or use an image URL/)
    await user.clear(urlInput2)
    await user.click(screen.getByRole('button', { name: /Save changes/ }))
    await waitFor(() => expect(extUpdate).toHaveBeenCalledWith({ avatar_url: null }))
    expect(avatarSvc.removePath).not.toHaveBeenCalled()
    warnSpy.mockRestore()
  })

  it('sends password reset link on demand and displays errors cleanly when reset fails', async () => {
    const user = userEvent.setup()
    reqReset.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false, error: { message: 'Too many requests.' } })
    renderProfile()

    await user.click(screen.getByRole('button', { name: /Change password/ }))
    await waitFor(() => expect(reqReset).toHaveBeenCalledWith('fan@example.com'))
    expect(toastMock.success).toHaveBeenCalledWith('Reset link sent', expect.objectContaining({ description: expect.stringContaining('fan@example.com') }))

    await user.click(screen.getByRole('button', { name: /Change password/ }))
    expect(await screen.findByText('Too many requests.')).toBeTruthy()
  })
})
