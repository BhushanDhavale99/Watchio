import { badRequest } from '../utils/httpError.js'
import { isPlainObject } from './common.validator.js'

const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{2,32}$/

export function validateProfileUpdatePayload(body) {
  if (!isPlainObject(body)) {
    throw badRequest('Request body must be a JSON object.')
  }

  const updates = {}

  if (body.username !== undefined) {
    // Trim only. Never truncate: an over-long username must be rejected, not silently shortened.
    const username = typeof body.username === 'string' ? body.username.trim() : ''
    if (!username || !USERNAME_REGEX.test(username)) {
      throw badRequest(
        'username must be 2–32 characters using letters, numbers, underscores, dots, or hyphens.'
      )
    }
    updates.username = username
  }

  if (body.avatar_url !== undefined) {
    if (body.avatar_url === null || body.avatar_url === '') {
      updates.avatar_url = null
    } else {
      const urlStr = String(body.avatar_url).trim()
      let parsed = null
      try {
        parsed = new URL(urlStr)
      } catch {
        parsed = null
      }
      if (!parsed || parsed.protocol !== 'https:' || parsed.username || parsed.password || urlStr.length > 500) {
        throw badRequest(
          'avatar_url must be a valid https:// URL (500 characters max) without embedded credentials.'
        )
      }
      updates.avatar_url = urlStr
    }
  }

  if (Object.keys(updates).length === 0) {
    throw badRequest('At least one profile field (username or avatar_url) is required.')
  }

  return updates
}
