import { HttpError, notFoundError } from '../utils/httpError.js'
import { contentCacheService } from './tmdb/contentCache.service.js'

export const TOP_PICK_SIGNAL_WEIGHT = 5

export function mapTopPickRpcError(err) {
  if (!err || err instanceof HttpError) return err
  const msg = String(err.message || '')
  switch (err.code) {
    case '23514':
      if (/more than 3/i.test(msg)) {
        return new HttpError(409, 'Your Top 3 is full. Replace or remove a pick first.', 'TopPicksFull')
      }
      return new HttpError(400, msg || 'Invalid Top Pick request.', 'ValidationError')
    case '23505':
      return new HttpError(409, 'This title is already in your Top 3.', 'DuplicatePick')
    case 'P0002':
      return new HttpError(404, 'No Top Pick exists at that position.', 'TopPickNotFound')
    case '40001':
      return new HttpError(409, 'Your Top 3 changed elsewhere. Refresh and try again.', 'TopPicksStale')
    case '23503':
      return new HttpError(404, 'That title does not exist.', 'NotFound')
    default:
      return err
  }
}

async function callRpc(supabase, fn, args) {
  const { error } = await supabase.rpc(fn, args)
  if (error) throw mapTopPickRpcError(error)
}

async function resolveContentId(cache, contentType, tmdbId) {
  const { data } = await cache.getDetails(contentType, tmdbId)
  if (!data?.id) {
    throw new HttpError(503, 'Content could not be saved right now. Please try again.', 'ContentNotPersisted')
  }
  return data.id
}

export function buildTopPickSignals(rows) {
  const seen = new Set()
  const weightedSignals = []
  for (const row of rows || []) {
    if (!row?.content_id || seen.has(row.content_id)) continue
    seen.add(row.content_id)
    weightedSignals.push({
      content_id: row.content_id,
      weight: TOP_PICK_SIGNAL_WEIGHT,
      source: 'top_pick',
      rank: row.rank
    })
  }
  const ids = weightedSignals.map((s) => s.content_id)
  return { excludedContentIds: ids, positiveContentIds: [...ids], weightedSignals }
}

export const topPicksService = {
  async listOwnTopPicks(supabase, userId) {
    const { data, error } = await supabase
      .from('user_top_picks')
      .select(
        `
        id, user_id, content_id, rank, created_at, updated_at,
        content:content (
          id, tmdb_id, content_type, title, release_date, poster_path, tmdb_rating
        )
        `
      )
      .eq('user_id', userId)
      .order('rank', { ascending: true })

    if (error) throw error
    return data || []
  },

  async addByTmdb(supabase, userId, { content_type, tmdb_id }, cache = contentCacheService) {
    const contentId = await resolveContentId(cache, content_type, tmdb_id)
    await callRpc(supabase, 'add_top_pick', { p_content_id: contentId })
    return this.listOwnTopPicks(supabase, userId)
  },

  async replaceByTmdb(supabase, userId, rank, { content_type, tmdb_id }, cache = contentCacheService) {
    const contentId = await resolveContentId(cache, content_type, tmdb_id)
    await callRpc(supabase, 'replace_top_pick', { p_rank: rank, p_content_id: contentId })
    return this.listOwnTopPicks(supabase, userId)
  },

  async removeAndCompact(supabase, userId, rank) {
    await callRpc(supabase, 'remove_top_pick', { p_rank: rank })
    return this.listOwnTopPicks(supabase, userId)
  },

  async setOrder(supabase, userId, contentIds) {
    await callRpc(supabase, 'set_top_picks_order', { p_content_ids: contentIds })
    return this.listOwnTopPicks(supabase, userId)
  },

  async getRecommendationSignals(supabase, userId) {
    const { data, error } = await supabase
      .from('user_top_picks')
      .select('content_id, rank')
      .eq('user_id', userId)
      .order('rank', { ascending: true })

    if (error) throw error
    return buildTopPickSignals(data)
  },

  async setTopPickAtRank(supabase, _userId, { content_id, rank }) {
    const { data: contentRow, error: contentErr } = await supabase
      .from('content')
      .select('id')
      .eq('id', content_id)
      .maybeSingle()

    if (contentErr) throw contentErr
    if (!contentRow) throw notFoundError('Referenced content does not exist.')

    // Route single-slot assignments through atomic reorder_top_picks RPC so lookup
    // and insert/update execute under a single transaction advisory lock.
    const { data, error } = await supabase.rpc('reorder_top_picks', {
      p_picks: [{ content_id, rank }],
      p_replace_all: false
    })

    if (error) throw mapTopPickRpcError(error)
    const rows = Array.isArray(data) ? data : data ? [data] : []
    return rows.find((row) => row.rank === rank) || rows[0] || null
  },

  async reorderTopPicks(supabase, _userId, picks) {
    const { data, error } = await supabase.rpc('reorder_top_picks', {
      p_picks: picks
    })

    // Preserve legacy 23503 -> 400 ForeignKeyViolation semantics on PUT /api/v1/top-picks
    if (error) throw error.code === '23503' ? error : mapTopPickRpcError(error)
    return [...(data || [])].sort((a, b) => a.rank - b.rank)
  },

  async removeTopPickAtRank(supabase, userId, rank) {
    const { error, count } = await supabase
      .from('user_top_picks')
      .delete({ count: 'exact' })
      .eq('user_id', userId)
      .eq('rank', rank)

    if (error) throw mapTopPickRpcError(error)
    if (count === 0) throw notFoundError(`No Top Pick assigned at rank ${rank}.`)
    return { deleted: true, rank }
  }
}
