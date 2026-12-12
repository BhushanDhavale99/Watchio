export const USERNAME_REGEX = /^[a-zA-Z0-9_.-]{2,32}$/ // MUST stay identical to server/validators/profile.validator.js
export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_BYTES = 72 // bcrypt limit used by Supabase Auth

export const normalizeEmail = (v) => String(v ?? '').trim().toLowerCase()

export function validateEmail(value) {
  const email = normalizeEmail(value)
  if (!email) return 'Email is required.'
  if (email.length > 254 || !EMAIL_REGEX.test(email)) return 'Enter a valid email address.'
  return ''
}

export function validateUsername(value) {
  const username = String(value ?? '').trim()
  if (!username) return 'Username is required.'
  if (!USERNAME_REGEX.test(username)) return 'Use 2–32 letters, numbers, dots, underscores or hyphens.'
  return ''
}

export function validatePassword(value) {
  const password = String(value ?? '')
  if (!password) return 'Password is required.'
  if (password.length < PASSWORD_MIN_LENGTH) return `Use at least ${PASSWORD_MIN_LENGTH} characters.`
  if (new TextEncoder().encode(password).length > PASSWORD_MAX_BYTES) return 'Password is too long (72 bytes maximum).'
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) return 'Include at least one letter and one number.'
  return ''
}

export function validatePasswordConfirmation(password, confirmation) {
  if (!confirmation) return 'Confirm your password.'
  if (password !== confirmation) return 'Passwords do not match.'
  return ''
}

/** Guidance only. Score 0–4. */
export function getPasswordStrength(value) {
  const password = String(value ?? '')
  if (!password) return { score: 0, label: '' }
  let score = 0
  if (password.length >= 8) score += 1
  if (password.length >= 12) score += 1
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score += 1
  if (/[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password)) score += 1
  return { score, label: ['Weak', 'Fair', 'Good', 'Strong', 'Excellent'][score] }
}

export function getSafeAvatarSrc(url) {
  if (typeof url !== 'string') return null
  const trimmed = url.trim()
  if (!trimmed || trimmed.length > 500) return null
  try {
    const u = new URL(trimmed)
    if (u.protocol !== 'https:' || u.username || u.password) return null
    return u.toString()
  } catch {
    return null
  }
}
