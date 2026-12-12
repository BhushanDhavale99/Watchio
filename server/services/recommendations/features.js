import { unifiedGenreParts } from '../tmdb/genreUnify.js'
import { REC_CONFIG } from './config.js'

/** Dimension kinds are the first letter of a dimension key: g genre, k keyword, p person, f format, l language, e era. */
export const DEEP_KINDS = Object.freeze(['k', 'p'])
export const kindOf = (dim) => dim[0]

const positiveInt = (v) => {
  const n = Number(v)
  return Number.isInteger(n) && n > 0 ? n : null
}

const yearOf = (d) => {
  const m = /^(\d{4})-/.exec(typeof d === 'string' ? d : '')
  return m ? Number(m[1]) : null
}

function collectGenres(raw) {
  const list = Array.isArray(raw.genres)
    ? raw.genres
    : Array.isArray(raw.content_genres)
      ? raw.content_genres.map((row) => row?.genre)
      : []
  const out = new Map()
  for (const g of list) {
    if (!g || typeof g.name !== 'string' || !g.name.trim()) continue
    for (const part of unifiedGenreParts(g.name)) out.set(part.key, part.label)
  }
  return out
}

function collectKeywords(raw, max) {
  const list = Array.isArray(raw.keywords)
    ? raw.keywords
    : Array.isArray(raw.content_keywords)
      ? raw.content_keywords.map((row) => row?.keyword)
      : []
  const out = new Map()
  for (const k of list) {
    const id = positiveInt(k?.tmdb_keyword_id ?? k?.id)
    const name = typeof k?.name === 'string' ? k.name.trim() : ''
    if (id && name && !out.has(id)) out.set(id, name)
    if (out.size >= max) break
  }
  return out
}

function collectPeople(meta, cfg) {
  const out = new Map() // personId -> { name, weight }
  const add = (person, weight) => {
    const id = positiveInt(person?.id)
    const name = typeof person?.name === 'string' ? person.name.trim() : ''
    if (!id || !name) return
    const prev = out.get(id)
    if (!prev || prev.weight < weight) out.set(id, { name, weight })
  }
  const m = meta && typeof meta === 'object' ? meta : {}
  for (const p of Array.isArray(m.directors) ? m.directors : []) add(p, 1)
  for (const p of Array.isArray(m.creators) ? m.creators : []) add(p, 1)
  for (const p of (Array.isArray(m.crew) ? m.crew : []).filter((c) => ['Writer', 'Screenplay', 'Story'].includes(c?.job))) {
    add(p, cfg.writerWeight)
  }
  for (const p of (Array.isArray(m.cast) ? m.cast : []).slice(0, cfg.castCount)) add(p, cfg.castWeight)
  return out
}

/**
 * Accepts a DB content row (content_genres / content_keywords embeds), a details DTO, or a TMDB list item
 * and returns one neutral, JSON-safe shape. Returns null when the record is unusable.
 */
export function normalizeContent(raw, cfg = REC_CONFIG) {
  if (!raw || typeof raw !== 'object') return null
  const contentType = raw.content_type === 'tv' ? 'tv' : raw.content_type === 'movie' ? 'movie' : null
  const tmdbId = positiveInt(raw.tmdb_id)
  const title = typeof raw.title === 'string' ? raw.title.trim() : ''
  if (!contentType || !tmdbId || !title) return null

  const genres = collectGenres(raw)
  const keywords = collectKeywords(raw, cfg.maxKeywords)
  const people = collectPeople(raw.metadata, cfg)
  const rating = raw.tmdb_rating === null || raw.tmdb_rating === undefined ? null : Number(raw.tmdb_rating)

  return {
    key: `${contentType}:${tmdbId}`,
    contentId: raw.content_id ?? raw.id ?? null,
    tmdbId,
    contentType,
    title,
    releaseDate: typeof raw.release_date === 'string' ? raw.release_date : null,
    year: yearOf(raw.release_date),
    posterPath: raw.poster_path || null,
    rating: Number.isFinite(rating) ? rating : null,
    votes: Math.max(0, Number(raw.vote_count) || 0),
    popularity: Math.max(0, Number(raw.popularity) || 0),
    language: typeof raw.original_language === 'string' && raw.original_language ? raw.original_language.toLowerCase() : null,
    genres, // Map key -> label
    keywords, // Map id -> name
    people, // Map id -> { name, weight }
    deep: keywords.size > 0 || people.size > 0
  }
}

const l2 = (m) => {
  let s = 0
  for (const v of m.values()) s += v * v
  return Math.sqrt(s)
}

/**
 * Sparse taste vector. Each block is L2-normalised (a title with 30 keywords cannot out-shout one with 3),
 * then scaled by sqrt(block weight) so that dot-product contributions are proportional to the block weight.
 * Also returns human-readable labels for every dimension (used for explanations only).
 */
export function buildVector(c, cfg = REC_CONFIG) {
  const blocks = {
    genre: new Map(),
    keyword: new Map(),
    people: new Map(),
    format: new Map([[`f:${c.contentType}`, 1]]),
    language: new Map(),
    era: new Map()
  }
  const labels = new Map()
  for (const [key, label] of c.genres) {
    blocks.genre.set(`g:${key}`, 1)
    labels.set(`g:${key}`, label)
  }
  for (const [id, name] of c.keywords) {
    blocks.keyword.set(`k:${id}`, 1)
    labels.set(`k:${id}`, name)
  }
  for (const [id, p] of c.people) {
    blocks.people.set(`p:${id}`, p.weight)
    labels.set(`p:${id}`, p.name)
  }
  if (c.language) blocks.language.set(`l:${c.language}`, 1)
  if (c.year) blocks.era.set(`e:${Math.floor(c.year / 10) * 10}`, 1)
  labels.set(`f:${c.contentType}`, c.contentType === 'tv' ? 'TV Series' : 'Movies')

  const vec = new Map()
  for (const [name, block] of Object.entries(blocks)) {
    const norm = l2(block)
    if (norm === 0) continue
    const scale = Math.sqrt(cfg.blocks[name]) / norm
    for (const [dim, v] of block) vec.set(dim, v * scale)
  }
  return { vec, labels }
}
