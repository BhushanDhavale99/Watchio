import { describe, expect, it, vi } from 'vitest'
import {
  AVATAR_MAX_DECODED_PIXELS,
  AVATAR_MAX_INPUT_BYTES,
  AVATAR_MAX_OUTPUT_BYTES,
  AVATAR_OUTPUT_SIZE,
  AvatarError,
  processAvatarFile,
  validateAvatarFile
} from './avatarImage'

const file = (type = 'image/png', size = 1000) => ({ type, size, name: 'a' })

function makeEnv({ width = 400, height = 200, blobs = [new Blob(['x'], { type: 'image/webp' })], bitmapError = null } = {}) {
  const ctx = { fillRect: vi.fn(), drawImage: vi.fn(), fillStyle: '' }
  const queue = [...blobs]
  const canvas = { width: 0, height: 0, getContext: vi.fn(() => ctx), toBlob: vi.fn((cb, type) => cb(queue.length ? queue.shift() : null, type)) }
  const bitmap = { width, height, close: vi.fn() }
  const createImageBitmap = vi.fn(async () => {
    if (bitmapError) throw bitmapError
    return bitmap
  })
  return { env: { createImageBitmap, createCanvas: vi.fn(() => canvas) }, ctx, canvas, bitmap, createImageBitmap }
}

describe('validateAvatarFile', () => {
  it('accepts JPEG, PNG and WebP within 5 MB and rejects everything else with a clear message', () => {
    for (const t of ['image/jpeg', 'image/png', 'image/webp']) expect(validateAvatarFile(file(t))).toBe('')
    expect(validateAvatarFile(null)).toMatch(/Choose an image/)
    expect(validateAvatarFile(file('image/gif'))).toMatch(/JPEG, PNG or WebP/)
    expect(validateAvatarFile(file('application/pdf'))).toMatch(/JPEG, PNG or WebP/)
    expect(validateAvatarFile(file('image/svg+xml'))).toMatch(/JPEG, PNG or WebP/)
    expect(validateAvatarFile(file('image/png', 0))).toMatch(/empty/)
    expect(validateAvatarFile(file('image/png', AVATAR_MAX_INPUT_BYTES))).toBe('')
    expect(validateAvatarFile(file('image/png', AVATAR_MAX_INPUT_BYTES + 1))).toMatch(/too large/)
  })
})

describe('processAvatarFile', () => {
  it('centre-crops to a square, resizes to 256x256, and returns a WebP blob', async () => {
    const { env, ctx, canvas, bitmap } = makeEnv({ width: 400, height: 200 })
    const out = await processAvatarFile(file(), env)
    expect(env.createCanvas).toHaveBeenCalledWith(AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE)
    expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 100, 0, 200, 200, 0, 0, 256, 256)
    expect(out.contentType).toBe('image/webp')
    expect(out.ext).toBe('webp')
    expect(canvas.toBlob).toHaveBeenCalledTimes(1)
    expect(bitmap.close).toHaveBeenCalled()
  })

  it('crops portrait images from the vertical centre', async () => {
    const { env, ctx, bitmap } = makeEnv({ width: 200, height: 600 })
    await processAvatarFile(file(), env)
    expect(ctx.drawImage).toHaveBeenCalledWith(bitmap, 0, 200, 200, 200, 0, 0, 256, 256)
  })

  it('falls back to JPEG when the browser cannot encode WebP', async () => {
    const { env, canvas } = makeEnv({ blobs: [new Blob(['x'], { type: 'image/png' }), new Blob(['y'], { type: 'image/jpeg' })] })
    const out = await processAvatarFile(file(), env)
    expect(canvas.toBlob).toHaveBeenCalledTimes(2)
    expect(out).toMatchObject({ contentType: 'image/jpeg', ext: 'jpg' })
  })

  it('retries decoding without options for older browsers', async () => {
    const bitmap = { width: 10, height: 10 }
    const createImageBitmap = vi.fn().mockRejectedValueOnce(new Error('options')).mockResolvedValueOnce(bitmap)
    const { env } = makeEnv()
    await processAvatarFile(file(), { ...env, createImageBitmap })
    expect(createImageBitmap).toHaveBeenCalledTimes(2)
  })

  it('rejects files that are not really images (decode failure), zero-size images and failed encodes', async () => {
    const a = makeEnv({ bitmapError: new Error('bad') })
    a.env.createImageBitmap = vi.fn(async () => { throw new Error('bad') })
    await expect(processAvatarFile(file(), a.env)).rejects.toMatchObject({ code: 'decode_failed' })
    await expect(processAvatarFile(file(), makeEnv({ width: 0, height: 0 }).env)).rejects.toMatchObject({ code: 'decode_failed' })
    await expect(processAvatarFile(file(), makeEnv({ blobs: [] }).env)).rejects.toMatchObject({ code: 'encode_failed' })
    const noCtx = makeEnv()
    noCtx.canvas.getContext.mockReturnValue(null)
    await expect(processAvatarFile(file(), noCtx.env)).rejects.toMatchObject({ code: 'canvas_unavailable' })
    expect(noCtx.bitmap.close).toHaveBeenCalled()
  })

  it('rejects excessive decoded dimensions and releases the bitmap', async () => {
    const { env, bitmap } = makeEnv({ width: 10000, height: 5000 })
    await expect(processAvatarFile(file(), env)).rejects.toMatchObject({ code: 'dimensions_too_large' })
    expect(AVATAR_MAX_DECODED_PIXELS).toBe(40_000_000)
    expect(bitmap.close).toHaveBeenCalled()

    const tall = makeEnv({ width: 100, height: 12001 })
    await expect(processAvatarFile(file(), tall.env)).rejects.toMatchObject({ code: 'dimensions_too_large' })
    expect(tall.bitmap.close).toHaveBeenCalled()
  })

  it('refuses oversized encodes and invalid input before touching the canvas', async () => {
    const big = new Blob([new Uint8Array(AVATAR_MAX_OUTPUT_BYTES + 1)], { type: 'image/webp' })
    await expect(processAvatarFile(file(), makeEnv({ blobs: [big] }).env)).rejects.toMatchObject({ code: 'too_large' })
    const m = makeEnv()
    await expect(processAvatarFile(file('image/gif'), m.env)).rejects.toBeInstanceOf(AvatarError)
    expect(m.env.createImageBitmap).not.toHaveBeenCalled()
  })
})
