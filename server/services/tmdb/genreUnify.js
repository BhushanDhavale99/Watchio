const KEY_ALIASES = { 'science-fiction': 'sci-fi' }
const LABEL_OVERRIDES = { 'sci-fi': 'Sci-Fi', 'tv-movie': 'TV Movie' }

function slug(part) {
  const k = String(part)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return KEY_ALIASES[k] || k
}

/** "Sci-Fi & Fantasy" -> [{key:'sci-fi',label:'Sci-Fi'},{key:'fantasy',label:'Fantasy'}] */
function splitGenreName(name) {
  return String(name)
    .split(/\s+&\s+/)
    .map((part) => ({ key: slug(part), label: LABEL_OVERRIDES[slug(part)] || part.trim() }))
    .filter((p) => p.key)
}

/** Public helper: one TMDB genre name -> unified [{key,label}] parts ("Sci-Fi & Fantasy" -> sci-fi, fantasy). */
export function unifiedGenreParts(name) {
  return splitGenreName(name)
}

export function buildUnifiedGenreIndex(movieGenres = [], tvGenres = []) {
  const index = new Map()
  const add = (genres, side) => {
    for (const g of genres) {
      const id = Number(g?.tmdb_genre_id)
      if (!Number.isInteger(id) || typeof g?.name !== 'string') continue
      for (const { key, label } of splitGenreName(g.name)) {
        if (!index.has(key)) index.set(key, { key, name: label, movie_ids: [], tv_ids: [] })
        const entry = index.get(key)
        const list = side === 'movie' ? entry.movie_ids : entry.tv_ids
        if (!list.includes(id)) list.push(id)
      }
    }
  }
  add(movieGenres, 'movie')
  add(tvGenres, 'tv')
  return index
}

export function listUnifiedGenres(index) {
  return [...index.values()]
    .map((e) => ({
      key: e.key,
      name: e.name,
      movie: e.movie_ids.length > 0,
      tv: e.tv_ids.length > 0
    }))
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** Selected unified keys -> TMDB genre IDs valid for ONE type (deduped). Unknown key => null. */
export function resolveGenreIds(index, keys, type) {
  const ids = new Set()
  for (const key of keys) {
    const entry = index.get(key)
    if (!entry) return null
    for (const id of type === 'movie' ? entry.movie_ids : entry.tv_ids) ids.add(id)
  }
  return [...ids]
}
