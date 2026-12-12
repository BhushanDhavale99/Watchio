import { supabase, SUPABASE_URL } from '@/lib/supabase'
import { getSafeAvatarSrc } from '@/lib/auth/validation'

export const AVATAR_BUCKET = 'avatars'

export class AvatarUploadError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AvatarUploadError'
    this.code = code
  }
}

/** Maps Supabase Storage failures to messages a person can act on. */
export function mapStorageError(err) {
  const text = String(err?.message || err?.error || '').toLowerCase()
  const status = Number(err?.statusCode ?? err?.status ?? 0)
  if (text.includes('bucket not found') || (status === 404 && text.includes('bucket'))) {
    return new AvatarUploadError('bucket_missing', "Photo upload isn't enabled yet. You can paste an image URL instead.")
  }
  if (status === 413 || text.includes('exceeded the maximum') || text.includes('too large') || text.includes('payload')) {
    return new AvatarUploadError('too_large', 'That image is too large.')
  }
  if (text.includes('mime') || text.includes('not supported') || status === 415) {
    return new AvatarUploadError('bad_type', 'Use a JPEG, PNG or WebP image.')
  }
  if (status === 401 || status === 403 || text.includes('row-level security') || text.includes('unauthorized') || text.includes('jwt')) {
    return new AvatarUploadError('forbidden', "You're not allowed to upload that. Please sign in again.")
  }
  return new AvatarUploadError('upload_failed', "We couldn't upload your photo. Check your connection and try again.")
}

const randomId = () =>
  typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`

/**
 * If `url` points at one of THIS user's files in the avatars bucket, returns its storage path
 * ("<userId>/<file>"); otherwise null. Used so cleanup can never touch anything else.
 */
export function ownAvatarPathFromUrl(url, userId) {
  if (typeof url !== 'string' || !userId || !SUPABASE_URL) return null

  let candidate
  let project
  try {
    candidate = new URL(url)
    project = new URL(SUPABASE_URL)
  } catch {
    return null
  }

  // Compare the complete origin (scheme, hostname and port), not a substring.
  if (candidate.protocol !== 'https:' || candidate.origin !== project.origin) return null
  if (candidate.username || candidate.password || candidate.hash) return null

  const prefix = `/storage/v1/object/public/${AVATAR_BUCKET}/`
  if (!candidate.pathname.startsWith(prefix)) return null

  const rawObjectPath = candidate.pathname.slice(prefix.length)
  const rawParts = rawObjectPath.split('/')
  // Encoded slashes/backslashes can change path boundaries after decoding.
  if (rawParts.length !== 2 || rawParts.some((part) => /%(?:2f|5c)/i.test(part))) return null

  let parts
  try {
    parts = rawParts.map((part) => decodeURIComponent(part))
  } catch {
    return null
  }

  const [ownerId, filename] = parts
  if (ownerId !== userId || !filename || filename === '.' || filename === '..') return null
  if (filename.includes('..') || filename.includes('/') || filename.includes('\\') || [...filename].some((ch) => ch.charCodeAt(0) < 32)) return null
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(filename)) return null
  return `${ownerId}/${filename}`
}

/** Delete the previous object only after its replacement is saved successfully. */
export async function cleanupPreviousAvatar(previousUrl, nextUrl, userId, storageService = avatarService) {
  const previousPath = ownAvatarPathFromUrl(previousUrl, userId)
  if (!previousPath) return { attempted: false, deleted: false }
  const nextPath = ownAvatarPathFromUrl(nextUrl, userId)
  if (previousPath === nextPath) return { attempted: false, deleted: false }
  try {
    const deleted = Boolean(await storageService.removePath(userId, previousPath))
    return { attempted: true, deleted }
  } catch {
    return { attempted: true, deleted: false }
  }
}

export const avatarService = {
  /** Uploads to avatars/<userId>/<unique>.<ext> and returns { path, publicUrl }. Never overwrites. */
  async upload(userId, blob, { contentType, ext }) {
    if (!supabase) throw new AvatarUploadError('not_configured', 'Photo upload is unavailable right now.')
    if (!userId) throw new AvatarUploadError('forbidden', 'Please sign in again.')
    const path = `${userId}/${randomId()}.${ext}`
    const bucket = supabase.storage.from(AVATAR_BUCKET)
    const { error } = await bucket.upload(path, blob, { contentType, upsert: false, cacheControl: '31536000' })
    if (error) throw mapStorageError(error)
    const publicUrl = bucket.getPublicUrl(path)?.data?.publicUrl
    if (!getSafeAvatarSrc(publicUrl)) {
      await bucket.remove([path]).catch(() => {})
      throw new AvatarUploadError('insecure_url', 'Photo upload needs an https:// Supabase project URL.')
    }
    return { path, publicUrl }
  },

  /** Best-effort delete of one of the user's own avatar objects (failures are ignored). */
  async removePath(userId, path) {
    if (!supabase || !userId || typeof path !== 'string') return false
    const parts = path.split('/')
    if (parts.length !== 2 || parts[0] !== userId || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,180}$/.test(parts[1]) || parts[1].includes('..')) return false
    try {
      const { error } = await supabase.storage.from(AVATAR_BUCKET).remove([path])
      return !error
    } catch {
      return false
    }
  }
}
