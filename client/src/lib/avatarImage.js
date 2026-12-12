export const AVATAR_ALLOWED_TYPES = Object.freeze(['image/jpeg', 'image/png', 'image/webp'])
export const AVATAR_ACCEPT = AVATAR_ALLOWED_TYPES.join(',')
export const AVATAR_MAX_INPUT_BYTES = 5 * 1024 * 1024 // what the user may pick
export const AVATAR_OUTPUT_SIZE = 256 // px, square
export const AVATAR_MAX_OUTPUT_BYTES = 512 * 1024 // must match the bucket's file_size_limit
export const AVATAR_MAX_DECODED_PIXELS = 40_000_000

export class AvatarError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'AvatarError'
    this.code = code
  }
}

/** Returns an error message, or '' when the file may be processed. */
export function validateAvatarFile(file) {
  if (!file) return 'Choose an image to upload.'
  if (!AVATAR_ALLOWED_TYPES.includes(file.type)) return 'Use a JPEG, PNG or WebP image.'
  if (!file.size) return 'That file is empty.'
  if (file.size > AVATAR_MAX_INPUT_BYTES) return 'That image is too large (5 MB maximum).'
  return ''
}

const defaultCanvas = (w, h) => {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  return canvas
}

const canvasToBlob = (canvas, type, quality) =>
  new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob || null), type, quality)
    } catch {
      resolve(null)
    }
  })

async function decodeImage(file, createBitmap) {
  if (createBitmap) {
    try {
      return await createBitmap(file, { imageOrientation: 'from-image' })
    } catch {
      return createBitmap(file) // older browsers reject the options bag
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('decode failed'))
    }
    img.src = url
  })
}

/**
 * Validates, decodes (so a renamed non-image can never slip through), centre-crops to a square and
 * re-encodes at 256x256 (WebP, JPEG fallback). The result is tiny (a few KB) and strips metadata.
 * `env` lets tests inject createImageBitmap / createCanvas.
 */
export async function processAvatarFile(file, env = {}) {
  const invalid = validateAvatarFile(file)
  if (invalid) throw new AvatarError('invalid_file', invalid)

  const createBitmap = env.createImageBitmap || globalThis.createImageBitmap?.bind(globalThis)
  const createCanvas = env.createCanvas || defaultCanvas
  const decodeFail = new AvatarError('decode_failed', "We couldn't read that image. Try a different file.")

  let image
  try {
    image = await decodeImage(file, createBitmap)
  } catch {
    throw decodeFail
  }
  let canvas
  try {
    const width = image?.width
    const height = image?.height
    if (!width || !height || !Number.isFinite(width) || !Number.isFinite(height)) throw decodeFail
    if (width * height > AVATAR_MAX_DECODED_PIXELS || width > 12000 || height > 12000) {
      throw new AvatarError('dimensions_too_large', 'That image has too many pixels. Choose a smaller image.')
    }

    const side = Math.min(width, height)
    canvas = createCanvas(AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE)
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new AvatarError('canvas_unavailable', "Your browser can't prepare images for upload.")
    ctx.fillStyle = '#0D1020' // transparent PNGs get the app background instead of black
    ctx.fillRect(0, 0, AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE)
    ctx.drawImage(image, (width - side) / 2, (height - side) / 2, side, side, 0, 0, AVATAR_OUTPUT_SIZE, AVATAR_OUTPUT_SIZE)
  } finally {
    image.close?.()
  }

  let blob = await canvasToBlob(canvas, 'image/webp', 0.85)
  if (!blob || blob.type !== 'image/webp') blob = await canvasToBlob(canvas, 'image/jpeg', 0.88)
  if (!blob || !blob.size) throw new AvatarError('encode_failed', "We couldn't prepare that image. Try a different file.")
  if (blob.size > AVATAR_MAX_OUTPUT_BYTES) throw new AvatarError('too_large', 'That image is too large after processing. Try a simpler picture.')

  return { blob, contentType: blob.type, ext: blob.type === 'image/webp' ? 'webp' : 'jpg' }
}
