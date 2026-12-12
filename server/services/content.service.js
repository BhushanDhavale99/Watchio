import { getSupabaseAdminClient } from '../config/supabase.js'
import { badRequest, notFoundError } from '../utils/httpError.js'

const SHARED_CONTENT_SELECT = `
  id, tmdb_id, content_type, title, overview, release_date,
  poster_path, backdrop_path, original_language, tmdb_rating,
  vote_count, popularity, metadata, metadata_updated_at,
  content_genres ( genre:genres ( id, tmdb_genre_id, content_type, name ) ),
  content_keywords ( keyword:keywords ( id, tmdb_keyword_id, name, source ) )
`

async function hydrateSharedContentRow(supabase, item) {
  let seasons = []
  if (item.content_type === 'tv') {
    const { data: seasonRows, error: seasonErr } = await supabase
      .from('seasons')
      .select('*')
      .eq('content_id', item.id)
      .order('season_number', { ascending: true })

    if (seasonErr) throw seasonErr
    seasons = seasonRows || []
  }

  return {
    ...item,
    genres: (item.content_genres || []).map((cg) => cg.genre).filter(Boolean),
    keywords: (item.content_keywords || []).map((ck) => ck.keyword).filter(Boolean),
    seasons
  }
}

/**
 * Shared TMDB content metadata service.
 * Authenticated users can read cached content; ONLY trusted backend services
 * may insert or update shared metadata via service_role RPC.
 */
export const contentService = {
  async listSharedContent(supabase, { contentType, limit = 20 } = {}) {
    let query = supabase
      .from('content')
      .select(
        `
        id, tmdb_id, content_type, title, overview, release_date,
        poster_path, backdrop_path, original_language, tmdb_rating,
        vote_count, popularity, metadata, metadata_updated_at
        `
      )
      .order('popularity', { ascending: false })
      .limit(Math.min(Math.max(Number(limit) || 20, 1), 50))

    if (contentType) {
      query = query.eq('content_type', contentType)
    }

    const { data, error } = await query
    if (error) throw error
    return data || []
  },

  async getSharedContentById(supabase, contentId) {
    const { data: item, error } = await supabase
      .from('content')
      .select(SHARED_CONTENT_SELECT)
      .eq('id', contentId)
      .maybeSingle()

    if (error) throw error
    if (!item) throw notFoundError('Content record not found.')

    return hydrateSharedContentRow(supabase, item)
  },

  /**
   * Cache read helper keyed by (content_type, tmdb_id) using trusted backend client.
   */
  async findByTmdbId(contentType, tmdbId, client = null) {
    const reader = client || getSupabaseAdminClient()
    const { data: item, error } = await reader
      .from('content')
      .select(SHARED_CONTENT_SELECT)
      .eq('content_type', contentType)
      .eq('tmdb_id', tmdbId)
      .maybeSingle()

    if (error) throw error
    if (!item) return null

    return hydrateSharedContentRow(reader, item)
  },

  /**
   * Batched lookup mapping TMDB IDs to existing internal Watchio content UUIDs.
   * Fails soft so temporary DB issues do not break TMDB discovery/search lists.
   */
  async findIdsByTmdbIds(contentType, tmdbIds, client = null) {
    const uniqueIds = Array.from(new Set((tmdbIds || []).filter((id) => Number.isInteger(id) && id > 0)))
    if (uniqueIds.length === 0) return new Map()

    try {
      const reader = client || getSupabaseAdminClient()
      const { data, error } = await reader
        .from('content')
        .select('id, tmdb_id')
        .eq('content_type', contentType)
        .in('tmdb_id', uniqueIds)

      if (error || !Array.isArray(data)) return new Map()
      return new Map(data.map((row) => [Number(row.tmdb_id), row.id]))
    } catch {
      return new Map()
    }
  },

  /**
   * Trusted service-role operation: atomically syncs content, genres, keywords,
   * and TV seasons inside a single PostgreSQL transaction via RPC.
   */
  async syncSharedContentMetadata(normalizedPayload) {
    if (normalizedPayload.content_type !== 'tv' && normalizedPayload.seasons?.length > 0) {
      throw badRequest('Only TV content can sync seasons.')
    }

    const admin = getSupabaseAdminClient()
    const { data: contentId, error: rpcError } = await admin.rpc('sync_content_metadata', {
      p_payload: normalizedPayload
    })

    if (rpcError) throw rpcError

    return this.getSharedContentById(admin, contentId)
  }
}
