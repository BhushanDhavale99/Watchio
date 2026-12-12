import { beforeEach, describe, expect, it, vi } from 'vitest'

const { storage } = vi.hoisted(() => ({
  storage: { upload: vi.fn(), remove: vi.fn(), getPublicUrl: vi.fn() }
}))
vi.mock('@/lib/supabase', () => ({ SUPABASE_URL: 'https://abc.supabase.co', supabase: { storage: { from: vi.fn(() => storage) } } }))

import { AVATAR_BUCKET, avatarService, cleanupPreviousAvatar, mapStorageError, ownAvatarPathFromUrl } from './avatarService'

const UID = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const pub = (path) => `https://abc.supabase.co/storage/v1/object/public/${AVATAR_BUCKET}/${path}`

beforeEach(() => {
  vi.clearAllMocks()
  storage.upload.mockResolvedValue({ error: null })
  storage.remove.mockResolvedValue({ error: null })
  storage.getPublicUrl.mockImplementation((p) => ({ data: { publicUrl: pub(p) } }))
})

describe('avatarService.upload', () => {
  it('uploads to <uid>/<unique>.<ext> without overwriting and returns the public https URL', async () => {
    const blob = new Blob(['x'], { type: 'image/webp' })
    const out = await avatarService.upload(UID, blob, { contentType: 'image/webp', ext: 'webp' })
    const [path, sentBlob, opts] = storage.upload.mock.calls[0]
    expect(path).toMatch(new RegExp(`^${UID}/[A-Za-z0-9-]+\\.webp$`))
    expect(sentBlob).toBe(blob)
    expect(opts).toMatchObject({ contentType: 'image/webp', upsert: false })
    expect(out).toEqual({ path, publicUrl: pub(path) })
  })

  it('never reuses a file name (cache-busting, no overwrite races)', async () => {
    const b = new Blob(['x'])
    const a1 = await avatarService.upload(UID, b, { contentType: 'image/webp', ext: 'webp' })
    const a2 = await avatarService.upload(UID, b, { contentType: 'image/webp', ext: 'webp' })
    expect(a1.path).not.toBe(a2.path)
  })

  it('maps storage failures to actionable messages', async () => {
    const cases = [
      [{ message: 'Bucket not found', statusCode: '404' }, 'bucket_missing', /isn't enabled yet/],
      [{ message: 'The object exceeded the maximum allowed size', statusCode: '413' }, 'too_large', /too large/],
      [{ message: 'mime type text/plain is not supported' }, 'bad_type', /JPEG, PNG or WebP/],
      [{ message: 'new row violates row-level security policy', statusCode: '403' }, 'forbidden', /sign in again/],
      [{ message: 'fetch failed' }, 'upload_failed', /connection/]
    ]
    for (const [err, code, msg] of cases) {
      storage.upload.mockResolvedValueOnce({ error: err })
      await expect(avatarService.upload(UID, new Blob(['x']), { contentType: 'image/webp', ext: 'webp' })).rejects.toMatchObject({ code })
      expect(mapStorageError(err).message).toMatch(msg)
    }
  })

  it('removes the file and errors if the public URL is not https (e.g. local http Supabase)', async () => {
    storage.getPublicUrl.mockReturnValueOnce({ data: { publicUrl: 'http://127.0.0.1:54321/storage/v1/object/public/avatars/x' } })
    await expect(avatarService.upload(UID, new Blob(['x']), { contentType: 'image/webp', ext: 'webp' })).rejects.toMatchObject({ code: 'insecure_url' })
    expect(storage.remove).toHaveBeenCalledTimes(1)
  })

  it('requires a signed-in user id', async () => {
    await expect(avatarService.upload('', new Blob(['x']), { contentType: 'image/webp', ext: 'webp' })).rejects.toMatchObject({ code: 'forbidden' })
    expect(storage.upload).not.toHaveBeenCalled()
  })
})

describe('ownAvatarPathFromUrl / removePath safety', () => {
  it('only recognises files inside the signed-in user\'s own folder of the avatars bucket', () => {
    expect(ownAvatarPathFromUrl(pub(`${UID}/a.webp`), UID)).toBe(`${UID}/a.webp`)
    expect(ownAvatarPathFromUrl(`${pub(`${UID}/a.webp`)}?t=1`, UID)).toBe(`${UID}/a.webp`)
    expect(ownAvatarPathFromUrl(pub(`${OTHER}/a.webp`), UID)).toBeNull()
    expect(ownAvatarPathFromUrl(pub(`${UID}/nested/a.webp`), UID)).toBeNull()
    expect(ownAvatarPathFromUrl(pub(`${UID}/..%2F${OTHER}%2Fa.webp`), UID)).toBeNull()
    expect(ownAvatarPathFromUrl('https://abc.supabase.co/storage/v1/object/public/other/' + UID + '/a.webp', UID)).toBeNull()
    expect(ownAvatarPathFromUrl('https://example.com/avatar.png', UID)).toBeNull()
    expect(ownAvatarPathFromUrl(`https://evil.example/storage/v1/object/public/avatars/${UID}/a.webp`, UID)).toBeNull()
    expect(ownAvatarPathFromUrl(`https://abc.supabase.co.evil.example/storage/v1/object/public/avatars/${UID}/a.webp`, UID)).toBeNull()
    expect(ownAvatarPathFromUrl(`https://abc.supabase.co/storage/v1/object/public/avatars/${UID}/nested/a.webp`, UID)).toBeNull()
    expect(ownAvatarPathFromUrl(`https://abc.supabase.co/storage/v1/object/public/avatars/${UID}/%2e%2e.webp`, UID)).toBeNull()
    expect(ownAvatarPathFromUrl(`https://abc.supabase.co/storage/v1/object/public/avatars/${UID}/a%2Fb.webp`, UID)).toBeNull()
    expect(ownAvatarPathFromUrl('http://abc.supabase.co/x', UID)).toBeNull()
    expect(ownAvatarPathFromUrl(null, UID)).toBeNull()
    expect(ownAvatarPathFromUrl(pub(`${UID}/a.webp`), '')).toBeNull()
  })

  it('returns null (never throws) for a pasted URL with malformed percent-encoding', () => {
    expect(() => ownAvatarPathFromUrl(pub(`${UID}/%E0%A4%A`), UID)).not.toThrow()
    expect(ownAvatarPathFromUrl(pub(`${UID}/%E0%A4%A`), UID)).toBeNull()
    expect(ownAvatarPathFromUrl(pub('%'), UID)).toBeNull()
  })

  it('refuses to delete anything outside the user\'s folder and swallows delete errors', async () => {
    expect(await avatarService.removePath(UID, `${OTHER}/a.webp`)).toBe(false)
    expect(await avatarService.removePath(UID, `${UID}/nested/a.webp`)).toBe(false)
    expect(await avatarService.removePath(UID, `${UID}/..a.webp`)).toBe(false)
    expect(await avatarService.removePath(UID, '')).toBe(false)
    expect(storage.remove).not.toHaveBeenCalled()
    expect(await avatarService.removePath(UID, `${UID}/a.webp`)).toBe(true)
    storage.remove.mockRejectedValueOnce(new Error('boom'))
    expect(await avatarService.removePath(UID, `${UID}/b.webp`)).toBe(false)
  })
})

describe('cleanupPreviousAvatar', () => {
  it('deletes the previous own Storage object when removed or replaced by an external/new URL', async () => {
    expect(await cleanupPreviousAvatar(pub(`${UID}/old.webp`), null, UID)).toEqual({ attempted: true, deleted: true })
    expect(await cleanupPreviousAvatar(pub(`${UID}/old.webp`), 'https://example.com/pic.png', UID)).toEqual({ attempted: true, deleted: true })
    expect(storage.remove).toHaveBeenCalledTimes(2)
    expect(storage.remove).toHaveBeenNthCalledWith(1, [`${UID}/old.webp`])
    expect(storage.remove).toHaveBeenNthCalledWith(2, [`${UID}/old.webp`])
  })

  it('never deletes external URLs, other users files, lookalike URLs, or matching unchanged files', async () => {
    expect(await cleanupPreviousAvatar('https://example.com/old.png', null, UID)).toEqual({ attempted: false, deleted: false })
    expect(await cleanupPreviousAvatar(`https://evil.example/storage/v1/object/public/avatars/${UID}/a.webp`, null, UID)).toEqual({ attempted: false, deleted: false })
    expect(await cleanupPreviousAvatar(pub(`${OTHER}/old.webp`), null, UID)).toEqual({ attempted: false, deleted: false })
    expect(await cleanupPreviousAvatar(pub(`${UID}/same.webp`), `${pub(`${UID}/same.webp`)}?v=2`, UID)).toEqual({ attempted: false, deleted: false })
    expect(storage.remove).not.toHaveBeenCalled()
  })

  it('returns attempted: true, deleted: false without throwing when Storage cleanup fails', async () => {
    storage.remove.mockResolvedValueOnce({ error: new Error('network down') })
    expect(await cleanupPreviousAvatar(pub(`${UID}/old.webp`), null, UID)).toEqual({ attempted: true, deleted: false })
    const customSvc = { removePath: vi.fn().mockRejectedValueOnce(new Error('boom')) }
    expect(await cleanupPreviousAvatar(pub(`${UID}/old.webp`), null, UID, customSvc)).toEqual({ attempted: true, deleted: false })
  })
})
