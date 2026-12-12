import { HttpError, notFoundError } from '../utils/httpError.js'
import { contentCacheService } from './tmdb/contentCache.service.js'

async function lookupContentIds(supabase, items) {
  const byType = { movie: [], tv: [] }
  for (const it of items) byType[it.content_type].push(it.tmdb_id)
  const map = new Map() // uid -> content uuid
  for (const type of ['movie', 'tv']) {
    if (byType[type].length === 0) continue
    const { data, error } = await supabase
      .from('content')
      .select('id, tmdb_id')
      .eq('content_type', type)
      .in('tmdb_id', byType[type])
    if (error) throw error
    for (const row of data || []) map.set(`${type}:${row.tmdb_id}`, row.id)
  }
  return map
}

const WATCHLIST_PAGE_SIZE = 200
const WATCHLIST_MAX_ROWS = 5000

const WATCHLIST_SELECT = `
  id, user_id, content_id, status, created_at, updated_at,
  content:content (
    id, tmdb_id, content_type, title, release_date, poster_path, tmdb_rating,
    content_genres ( genre:genres ( id, tmdb_genre_id, name ) )
  )
`

/** Flattens the nested content_genres embed into `content.genres` (sorted by name, stable). */
export function shapeWatchlistRow(row) {
  if (!row) return row
  const { content, ...rest } = row
  if (!content) return { ...rest, content: null }
  const { content_genres: links, ...contentRest } = content
  const genres = (links || [])
    .map((link) => link?.genre)
    .filter((g) => g && g.name)
    .sort((a, b) => String(a.name).localeCompare(String(b.name)))
  return { ...rest, content: { ...contentRest, genres } }
}

/**
 * Recommendation-engine compatibility (Phase 7+). Pure function.
 *  - Completed     -> excluded from candidates AND a positive signal
 *  - Plan to Watch -> excluded from candidates, NOT a positive signal
 *  - Not saved     -> not present in either list
 */
export function buildRecommendationSignals(rows) {
  const excludedContentIds = []
  const positiveContentIds = []
  for (const row of rows || []) {
    if (!row?.content_id) continue
    if (row.status === 'completed') {
      excludedContentIds.push(row.content_id)
      positiveContentIds.push(row.content_id)
    } else if (row.status === 'plan_to_watch') {
      excludedContentIds.push(row.content_id)
    }
  }
  return { excludedContentIds, positiveContentIds }
}

export const watchlistService = {
  /** Lists the caller's watchlist with content metadata + genres (paged internally, newest first). */
  async listOwnWatchlist(supabase, userId, statusFilter) {
    const rows = []
    for (let from = 0; from < WATCHLIST_MAX_ROWS; from += WATCHLIST_PAGE_SIZE) {
      let query = supabase
        .from('user_watchlist')
        .select(WATCHLIST_SELECT)
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + WATCHLIST_PAGE_SIZE - 1)

      if (statusFilter === 'completed' || statusFilter === 'plan_to_watch') {
        query = query.eq('status', statusFilter)
      }

      const { data, error } = await query
      if (error) throw error
      const page = data || []
      rows.push(...page)
      if (page.length < WATCHLIST_PAGE_SIZE) break
    }
    return rows.map(shapeWatchlistRow)
  },

  /** Exact per-status counts straight from the database (head-only COUNT queries). */
  async getCounts(supabase, userId) {
    const countFor = async (status) => {
      const { count, error } = await supabase
        .from('user_watchlist')
        .select('id', { count: 'exact', head: true })
        .eq('user_id', userId)
        .eq('status', status)
      if (error) throw error
      return count ?? 0
    }
    const [completed, plan_to_watch] = await Promise.all([
      countFor('completed'),
      countFor('plan_to_watch')
    ])
    return { completed, plan_to_watch, total: completed + plan_to_watch }
  },

  /** Lightweight (content_id, status) read used by the future recommendation engine. */
  async getRecommendationSignals(supabase, userId) {
    const rows = []
    for (let from = 0; from < WATCHLIST_MAX_ROWS; from += WATCHLIST_PAGE_SIZE) {
      const { data, error } = await supabase
        .from('user_watchlist')
        .select('content_id, status')
        .eq('user_id', userId)
        .order('id', { ascending: true })
        .range(from, from + WATCHLIST_PAGE_SIZE - 1)
      if (error) throw error
      const page = data || []
      rows.push(...page)
      if (page.length < WATCHLIST_PAGE_SIZE) break
    }
    return buildRecommendationSignals(rows)
  },

  async upsertWatchlistItem(supabase, userId, { content_id, status }) {
    const { data: contentRow, error: contentErr } = await supabase
      .from('content')
      .select('id')
      .eq('id', content_id)
      .maybeSingle()

    if (contentErr) throw contentErr
    if (!contentRow) throw notFoundError('Referenced content does not exist.')

    const { data, error } = await supabase
      .from('user_watchlist')
      .upsert(
        {
          user_id: userId,
          content_id,
          status
        },
        { onConflict: 'user_id,content_id' }
      )
      .select('id, user_id, content_id, status, created_at, updated_at')
      .single()

    if (error) throw error
    return data
  },

  async removeWatchlistItem(supabase, userId, contentId) {
    const { error, count } = await supabase
      .from('user_watchlist')
      .delete({ count: 'exact' })
      .eq('user_id', userId)
      .eq('content_id', contentId)

    if (error) throw error
    if (count === 0) throw notFoundError('Watchlist entry not found.')
    return { deleted: true, content_id: contentId }
  },

  async upsertByTmdb(supabase, userId, { content_type, tmdb_id, status }, cache = contentCacheService) {
    const { data } = await cache.getDetails(content_type, tmdb_id)
    if (!data?.id) {
      throw new HttpError(
        503,
        'Content could not be saved right now. Please try again.',
        'ContentNotPersisted'
      )
    }
    const saved = await this.upsertWatchlistItem(supabase, userId, { content_id: data.id, status })
    return { ...saved, content_type, tmdb_id }
  },

  async getStatuses(supabase, userId, items) {
    const idMap = await lookupContentIds(supabase, items)
    const uuids = [...new Set(idMap.values())]
    if (uuids.length === 0) return {}
    const { data, error } = await supabase
      .from('user_watchlist')
      .select('content_id, status')
      .eq('user_id', userId)
      .in('content_id', uuids)
    if (error) throw error
    const byContent = new Map((data || []).map((r) => [r.content_id, r.status]))
    const out = {}
    for (const [uid, contentId] of idMap) {
      if (byContent.has(contentId)) out[uid] = byContent.get(contentId)
    }
    return out
  },

  async removeByTmdb(supabase, userId, { content_type, tmdb_id }) {
    const idMap = await lookupContentIds(supabase, [{ content_type, tmdb_id }])
    const contentId = idMap.get(`${content_type}:${tmdb_id}`)
    if (!contentId) throw notFoundError('Watchlist entry not found.')
    return this.removeWatchlistItem(supabase, userId, contentId)
  }
}
