export const COMPARE_MAX = 2

/** Pure selection rules. Returns { list, result } where result is 'added' | 'removed' | 'replaced' | 'rejected_type'. */
export function toggleCompareSelection(list, item) {
  const exists = list.some((s) => s.uid === item.uid)
  if (exists) return { list: list.filter((s) => s.uid !== item.uid), result: 'removed' }
  if (list.length > 0 && list[0].contentType !== item.contentType) {
    return { list, result: 'rejected_type' }
  }
  if (list.length >= COMPARE_MAX) return { list: [...list.slice(1), item], result: 'replaced' }
  return { list: [...list, item], result: 'added' }
}

/** Defensive parse of sessionStorage payloads; returns a valid list or []. */
export function parseStoredSelection(raw) {
  try {
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const clean = parsed
      .filter(
        (s) =>
          s &&
          typeof s.uid === 'string' &&
          (s.contentType === 'Movie' || s.contentType === 'TV Series') &&
          /^\d+$/.test(String(s.id))
      )
      .slice(0, COMPARE_MAX)
      .map((s) => ({
        uid: s.uid,
        id: String(s.id),
        contentType: s.contentType,
        title: String(s.title || ''),
        posterUrl: s.posterUrl || null,
        year: s.year ?? null
      }))
    return clean.every((s) => s.contentType === clean[0].contentType) ? clean : []
  } catch {
    return []
  }
}
