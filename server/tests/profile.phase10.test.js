import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { validateProfileUpdatePayload } from '../validators/profile.validator.js'

const UID = '11111111-1111-4111-8111-111111111111'
const storageUrl = `https://abcdefgh.supabase.co/storage/v1/object/public/avatars/${UID}/0b9f2a1e-5d3c-4c2e-9d8a-1f6f3a7c2b11.webp`

describe('Phase 10 profile update validation', () => {
  it('accepts a Supabase Storage avatar URL produced by the upload flow (length well under the 500 cap)', () => {
    assert.ok(storageUrl.length < 200)
    assert.deepEqual(validateProfileUpdatePayload({ avatar_url: storageUrl }), { avatar_url: storageUrl })
  })

  it('only ever returns username / avatar_url: protected fields sent by a client are ignored, never applied', () => {
    const out = validateProfileUpdatePayload({
      username: '  new_name  ',
      id: 'someone-else',
      user_id: 'someone-else',
      role: 'admin',
      created_at: '2000-01-01',
      email: 'x@y.z'
    })
    assert.deepEqual(out, { username: 'new_name' })
    assert.throws(() => validateProfileUpdatePayload({ id: 'x', role: 'admin' }), (e) => e.statusCode === 400)
  })

  it('rejects empty/invalid usernames and unsafe avatar URLs', () => {
    for (const bad of ['', '   ', 'a', 'x'.repeat(33), 'has space', 'emoji😀', '<script>']) {
      assert.throws(() => validateProfileUpdatePayload({ username: bad }), (e) => e.statusCode === 400, JSON.stringify(bad))
    }
    for (const bad of ['http://example.com/a.png', 'javascript:alert(1)', 'https://user:pw@example.com/a.png', 'not a url', `https://example.com/${'a'.repeat(500)}`]) {
      assert.throws(() => validateProfileUpdatePayload({ avatar_url: bad }), (e) => e.statusCode === 400, bad.slice(0, 40))
    }
  })

  it('lets the user clear the avatar and rejects non-object bodies', () => {
    assert.deepEqual(validateProfileUpdatePayload({ avatar_url: null }), { avatar_url: null })
    assert.deepEqual(validateProfileUpdatePayload({ avatar_url: '' }), { avatar_url: null })
    for (const body of [null, 'x', 5, [], undefined]) assert.throws(() => validateProfileUpdatePayload(body), (e) => e.statusCode === 400)
  })
})
