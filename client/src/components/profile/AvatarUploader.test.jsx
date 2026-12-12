import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { AuthContext } from '@/context/authContext'
import { AvatarUploader } from './AvatarUploader'

const { mockSvc, mockImg, toastMock } = vi.hoisted(() => ({
  mockSvc: { upload: vi.fn(), removePath: vi.fn() },
  mockImg: { process: vi.fn() },
  toastMock: { success: vi.fn(), error: vi.fn(), info: vi.fn() }
}))
vi.mock('sonner', () => ({ toast: toastMock }))
vi.mock('@/lib/supabase', () => ({ SUPABASE_URL: 'https://abc.supabase.co', supabase: null }))
vi.mock('@/services/avatarService', async (orig) => ({ ...(await orig()), avatarService: mockSvc }))
vi.mock('@/lib/avatarImage', async (orig) => {
  const actual = await orig()
  return { ...actual, processAvatarFile: (...a) => mockImg.process(...a) }
})

const UID = '11111111-1111-4111-8111-111111111111'
const OLD_URL = `https://abc.supabase.co/storage/v1/object/public/avatars/${UID}/old.webp`
const NEW_URL = `https://abc.supabase.co/storage/v1/object/public/avatars/${UID}/new.webp`
const png = (over = {}) => new File(['x'], 'me.png', { type: 'image/png', ...over })

let updateProfile
function renderUploader(props = {}) {
  updateProfile = vi.fn().mockResolvedValue({})
  return render(
    <AuthContext.Provider value={{ user: { id: UID }, updateProfile }}>
      <AvatarUploader profile={{ avatar_url: OLD_URL }} userId={UID} {...props} />
    </AuthContext.Provider>
  )
}
const pick = (file) => fireEvent.change(screen.getByTestId('avatar-file-input'), { target: { files: [file] } })

beforeEach(() => {
  vi.clearAllMocks()
  mockImg.process.mockResolvedValue({ blob: new Blob(['b']), contentType: 'image/webp', ext: 'webp' })
  mockSvc.upload.mockResolvedValue({ path: `${UID}/new.webp`, publicUrl: NEW_URL })
  mockSvc.removePath.mockResolvedValue(true)
})
afterEach(() => cleanup())

describe('AvatarUploader', () => {
  it('uploads first, updates the profile only after the upload succeeded, then removes the previous own file', async () => {
    const onSaved = vi.fn()
    const order = []
    mockSvc.upload.mockImplementation(async () => { order.push('upload'); return { path: `${UID}/new.webp`, publicUrl: NEW_URL } })
    renderUploader({ onSaved })
    updateProfile.mockImplementation(async () => { order.push('profile') })
    pick(png())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Avatar updated.'))
    expect(order).toEqual(['upload', 'profile'])
    expect(updateProfile).toHaveBeenCalledWith({ avatar_url: NEW_URL })
    expect(onSaved).toHaveBeenCalledWith(NEW_URL)
    expect(mockSvc.removePath).toHaveBeenCalledWith(UID, `${UID}/old.webp`)
  })

  it('does not delete an external (URL-based) previous avatar or a file that is not the user\'s', async () => {
    renderUploader({ profile: { avatar_url: 'https://example.com/me.png' } })
    pick(png())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalled())
    expect(mockSvc.removePath).not.toHaveBeenCalled()
  })

  it('rejects an invalid file type in the processing step, shows the message, and never uploads', async () => {
    const { AvatarError } = await import('@/lib/avatarImage')
    mockImg.process.mockRejectedValue(new AvatarError('invalid_file', 'Use a JPEG, PNG or WebP image.'))
    renderUploader()
    pick(new File(['x'], 'a.gif', { type: 'image/gif' }))
    expect((await screen.findByRole('alert')).textContent).toMatch(/JPEG, PNG or WebP/)
    expect(mockSvc.upload).not.toHaveBeenCalled()
    expect(updateProfile).not.toHaveBeenCalled()
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it('shows upload failures (e.g. bucket not enabled) and leaves the profile untouched', async () => {
    mockSvc.upload.mockRejectedValue(Object.assign(new Error("Photo upload isn't enabled yet. You can paste an image URL instead."), { code: 'bucket_missing' }))
    renderUploader()
    pick(png())
    expect((await screen.findByRole('alert')).textContent).toMatch(/isn't enabled yet/)
    expect(updateProfile).not.toHaveBeenCalled()
    expect(mockSvc.removePath).not.toHaveBeenCalled()
    expect(screen.getByRole('button', { name: /Upload photo/ }).disabled).toBe(false)
  })

  it('removes the freshly uploaded file when the server rejects the profile update (no orphans)', async () => {
    renderUploader()
    updateProfile.mockRejectedValue(Object.assign(new Error('avatar_url must be a valid https:// URL'), { status: 400 }))
    pick(png())
    expect((await screen.findByRole('alert')).textContent).toMatch(/valid https/)
    expect(mockSvc.removePath).toHaveBeenCalledWith(UID, `${UID}/new.webp`)
    expect(mockSvc.removePath).not.toHaveBeenCalledWith(UID, `${UID}/old.webp`)
    expect(toastMock.success).not.toHaveBeenCalled()
  })

  it('keeps the uploaded file when the profile update failed with no HTTP status (it may have been saved)', async () => {
    renderUploader()
    updateProfile.mockRejectedValue(new Error('Failed to fetch'))
    pick(png())
    await screen.findByRole('alert')
    expect(mockSvc.removePath).not.toHaveBeenCalled()
  })

  it('is busy while working: disabled controls, progress label, parent notified, and a second pick is ignored', async () => {
    const onBusyChange = vi.fn()
    let release
    mockSvc.upload.mockReturnValue(new Promise((r) => (release = r)))
    renderUploader({ onBusyChange })
    pick(png())
    await waitFor(() => expect(screen.getByRole('button', { name: /Uploading/ }).disabled).toBe(true))
    expect(onBusyChange).toHaveBeenCalledWith(true)
    pick(png())
    expect(mockImg.process).toHaveBeenCalledTimes(1)
    await act(async () => release({ path: `${UID}/new.webp`, publicUrl: NEW_URL }))
    await waitFor(() => expect(onBusyChange).toHaveBeenLastCalledWith(false))
    expect(mockSvc.upload).toHaveBeenCalledTimes(1)
  })

  it('does not save an upload if the authenticated account changes during image processing', async () => {
    let finishProcessing
    mockImg.process.mockReturnValueOnce(new Promise((resolve) => { finishProcessing = resolve }))
    updateProfile = vi.fn().mockResolvedValue({})
    const view = render(
      <AuthContext.Provider value={{ user: { id: UID }, updateProfile }}>
        <AvatarUploader profile={{ avatar_url: OLD_URL }} userId={UID} />
      </AuthContext.Provider>
    )
    pick(png())
    view.rerender(
      <AuthContext.Provider value={{ user: { id: '22222222-2222-4222-8222-222222222222' }, updateProfile }}>
        <AvatarUploader profile={{ avatar_url: null }} userId="22222222-2222-4222-8222-222222222222" />
      </AuthContext.Provider>
    )
    await act(async () => finishProcessing({ blob: new Blob(['b']), contentType: 'image/webp', ext: 'webp' }))
    expect(mockSvc.upload).not.toHaveBeenCalled()
    expect(updateProfile).not.toHaveBeenCalled()
  })

  it('cleans up an uploaded object and skips profile save if the account switches mid-upload', async () => {
    let finishUpload
    const OTHER = '22222222-2222-4222-8222-222222222222'
    mockSvc.upload.mockReturnValueOnce(new Promise((resolve) => { finishUpload = resolve }))
    updateProfile = vi.fn().mockResolvedValue({})
    const view = render(
      <AuthContext.Provider value={{ user: { id: UID }, updateProfile }}>
        <AvatarUploader profile={{ avatar_url: OLD_URL }} userId={UID} />
      </AuthContext.Provider>
    )
    pick(png())
    await waitFor(() => expect(mockSvc.upload).toHaveBeenCalledTimes(1))

    view.rerender(
      <AuthContext.Provider value={{ user: { id: OTHER }, updateProfile }}>
        <AvatarUploader profile={{ avatar_url: null }} userId={OTHER} />
      </AuthContext.Provider>
    )
    await act(async () => finishUpload({ path: `${UID}/orphan.webp`, publicUrl: NEW_URL }))
    expect(updateProfile).not.toHaveBeenCalled()
    expect(mockSvc.removePath).toHaveBeenCalledWith(UID, `${UID}/orphan.webp`)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('does not touch UI callbacks or state after unmounting while upload or save is in flight', async () => {
    let finishProfile
    const onSaved = vi.fn()
    const onBusyChange = vi.fn()
    updateProfile = vi.fn().mockReturnValueOnce(new Promise((resolve) => { finishProfile = resolve }))
    const view = render(
      <AuthContext.Provider value={{ user: { id: UID }, updateProfile }}>
        <AvatarUploader profile={{ avatar_url: OLD_URL }} userId={UID} onSaved={onSaved} onBusyChange={onBusyChange} />
      </AuthContext.Provider>
    )
    pick(png())
    await waitFor(() => expect(updateProfile).toHaveBeenCalledTimes(1))
    const busyCallsBeforeUnmount = onBusyChange.mock.calls.length
    view.unmount()

    await act(async () => finishProfile({}))
    expect(onSaved).not.toHaveBeenCalled()
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(onBusyChange).toHaveBeenCalledTimes(busyCallsBeforeUnmount)
  })

  it('keeps the uploaded avatar intact when previous-avatar cleanup fails', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    mockSvc.removePath.mockResolvedValueOnce(false)
    const onSaved = vi.fn()
    renderUploader({ onSaved })
    pick(png())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Avatar updated.'))
    expect(onSaved).toHaveBeenCalledWith(NEW_URL)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(warnSpy).toHaveBeenCalledWith('Watchio: previous avatar cleanup failed.')
    warnSpy.mockRestore()
  })

  it('does nothing when disabled or when no file was chosen', async () => {
    renderUploader({ disabled: true })
    expect(screen.getByRole('button', { name: /Upload photo/ }).disabled).toBe(true)
    pick(png())
    expect(mockImg.process).not.toHaveBeenCalled()
    cleanup()
    renderUploader()
    fireEvent.change(screen.getByTestId('avatar-file-input'), { target: { files: [] } })
    expect(mockImg.process).not.toHaveBeenCalled()
  })
})
