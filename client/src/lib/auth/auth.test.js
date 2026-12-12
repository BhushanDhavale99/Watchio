import { test } from 'vitest'
import assert from 'node:assert/strict'
import { getSafeRedirectPath, locationToPath } from './redirect.js'
import * as v from './validation.js'
import { parseAuthUrl } from './authUrl.js'
import { mapAuthError, isObfuscatedExistingUser } from './authErrors.js'

const O = 'http://localhost:5173'

test('redirect safety', () => {
  const bad = [
    '//evil.com',
    'https://evil.com',
    'javascript:alert(1)',
    '/\\evil.com',
    '/\t/evil.com',
    '/\n/evil.com',
    '///evil.com',
    '/login',
    '/signup',
    '/reset-password',
    '/',
    '',
    null,
    undefined,
    {},
    'discover',
    '/a\\b',
    '/' + 'a'.repeat(3000)
  ]
  for (const b of bad) assert.equal(getSafeRedirectPath(b, O), '/discover', String(b).slice(0, 30))
  assert.equal(getSafeRedirectPath('/movie/603?x=1#cast', O), '/movie/603?x=1#cast')
  assert.equal(getSafeRedirectPath('/search?q=a%20b', O), '/search?q=a%20b')
  assert.equal(getSafeRedirectPath('/x', ''), '/discover')
  assert.equal(locationToPath({ pathname: '/tv/1', search: '?a=1', hash: '#h' }), '/tv/1?a=1#h')
})

test('validation', () => {
  assert.ok(v.validateEmail(''))
  assert.ok(v.validateEmail('a@b'))
  assert.ok(v.validateEmail('a b@c.com'))
  assert.equal(v.validateEmail(' A@B.io '), '')
  assert.ok(v.validateUsername('a'))
  assert.ok(v.validateUsername('a b'))
  assert.ok(v.validateUsername('x'.repeat(33)))
  assert.equal(v.validateUsername('alex_v.2-x'), '')
  assert.ok(v.validatePassword('short1'))
  assert.ok(v.validatePassword('onlyletters'))
  assert.ok(v.validatePassword('12345678'))
  assert.ok(v.validatePassword('a1'.repeat(40)))
  assert.equal(v.validatePassword('goodpass1'), '')
  assert.ok(v.validatePasswordConfirmation('a', 'b'))
  assert.ok(v.validatePasswordConfirmation('a', ''))
  assert.equal(v.validatePasswordConfirmation('a', 'a'), '')
  assert.equal(v.getPasswordStrength('').score, 0)
  assert.ok(v.getPasswordStrength('Abcdefgh1234!').score >= 3)
  assert.equal(v.getSafeAvatarSrc('http://example.com/a.png'), null)
  assert.equal(v.getSafeAvatarSrc('javascript:alert(1)'), null)
  assert.equal(v.getSafeAvatarSrc('https://user:pass@example.com/a.png'), null)
  assert.equal(v.getSafeAvatarSrc('https://example.com/a.png'), 'https://example.com/a.png')
})

test('auth url parsing', () => {
  assert.equal(parseAuthUrl({ pathname: '/reset-password', search: '?code=abc' }).isRecoveryLink, true)
  assert.equal(parseAuthUrl({ pathname: '/x', hash: '#access_token=a&type=recovery' }).isRecoveryLink, true)
  assert.equal(parseAuthUrl({ pathname: '/login', search: '?code=abc' }).isRecoveryLink, false)
  const e = parseAuthUrl({
    pathname: '/login',
    hash: '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired'
  })
  assert.equal(e.error.code, 'otp_expired')
  assert.match(e.error.description, /expired/)
  assert.equal(
    parseAuthUrl({ pathname: '/login', search: '?error=access_denied&error_description=User+denied' }).error.code,
    'access_denied'
  )
  assert.equal(parseAuthUrl({ pathname: '/discover' }).error, null)
  assert.equal(parseAuthUrl().hasAuthPayload, false)
})

test('error mapping', () => {
  assert.match(mapAuthError({ code: 'invalid_credentials', status: 400 }).message, /Incorrect/)
  assert.equal(mapAuthError({ message: 'Invalid login credentials', status: 400 }).code, 'invalid_credentials')
  assert.equal(mapAuthError({ message: 'User already registered' }).code, 'user_already_exists')
  assert.equal(mapAuthError({ name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' }).code, 'network')
  assert.equal(mapAuthError({ status: 429, message: 'x' }).code, 'over_request_rate_limit')
  assert.equal(mapAuthError({ code: 'over_email_send_rate_limit' }).code, 'over_email_send_rate_limit')
  assert.equal(mapAuthError(null).code, 'unknown')
  assert.equal(mapAuthError({ message: 'secret internal stack' }).message, 'Something went wrong. Please try again.')
  assert.equal(isObfuscatedExistingUser({ user: { identities: [] } }), true)
  assert.equal(isObfuscatedExistingUser({ user: { identities: [{}] } }), false)
  assert.equal(isObfuscatedExistingUser({ user: null }), false)
})
