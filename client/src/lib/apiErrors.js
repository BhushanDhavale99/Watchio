export function describeApiError(err) {
  if (!err) return 'Something went wrong. Please try again.'
  if (err.name === 'TypeError') return 'Network error. Check your connection.'
  if (err.status === 429) return 'Too many requests. Please wait a moment and try again.'
  if (err.status === 404) return "This title isn't available."
  if (err.status === 502 || err.status === 503 || err.status === 504) {
    return 'Movie data is temporarily unavailable. Please try again.'
  }
  return err.message || 'Something went wrong. Please try again.'
}
