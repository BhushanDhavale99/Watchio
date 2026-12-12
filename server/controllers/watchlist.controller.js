import { watchlistService } from '../services/watchlist.service.js'
import { assertUuid, ALLOWED_WATCHLIST_STATUSES } from '../validators/common.validator.js'
import {
  validateStatusLookupPayload,
  validateTmdbWatchlistPayload,
  validateWatchlistPayload
} from '../validators/watchlist.validator.js'
import { parseMediaType, parseTmdbId } from '../validators/tmdb.validator.js'
import { badRequest } from '../utils/httpError.js'

export const watchlistController = {
  async list(req, res, next) {
    try {
      let statusFilter
      if (req.query.status !== undefined) {
        if (!ALLOWED_WATCHLIST_STATUSES.includes(req.query.status)) {
          throw badRequest("status filter must be 'completed' or 'plan_to_watch'.")
        }
        statusFilter = req.query.status
      }

      const items = await watchlistService.listOwnWatchlist(
        req.supabase,
        req.user.id,
        statusFilter
      )
      res.status(200).json({ ok: true, data: items })
    } catch (err) {
      next(err)
    }
  },

  async counts(req, res, next) {
    try {
      const data = await watchlistService.getCounts(req.supabase, req.user.id)
      res.status(200).json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  },

  async upsert(req, res, next) {
    try {
      const validated = validateWatchlistPayload(req.body)
      const saved = await watchlistService.upsertWatchlistItem(
        req.supabase,
        req.user.id,
        validated
      )
      res.status(200).json({ ok: true, data: saved })
    } catch (err) {
      next(err)
    }
  },

  async remove(req, res, next) {
    try {
      const contentId = assertUuid(req.params.contentId, 'contentId')
      const result = await watchlistService.removeWatchlistItem(
        req.supabase,
        req.user.id,
        contentId
      )
      res.status(200).json({ ok: true, data: result })
    } catch (err) {
      next(err)
    }
  },

  async statuses(req, res, next) {
    try {
      const items = validateStatusLookupPayload(req.body)
      const data = await watchlistService.getStatuses(req.supabase, req.user.id, items)
      res.status(200).json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  },

  async upsertByTmdb(req, res, next) {
    try {
      const payload = validateTmdbWatchlistPayload(req.body)
      const data = await watchlistService.upsertByTmdb(req.supabase, req.user.id, payload)
      res.status(200).json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  },

  async removeByTmdb(req, res, next) {
    try {
      const content_type = parseMediaType(req.params.contentType, 'contentType')
      const tmdb_id = parseTmdbId(req.params.tmdbId, 'tmdbId')
      const data = await watchlistService.removeByTmdb(req.supabase, req.user.id, {
        content_type,
        tmdb_id
      })
      res.status(200).json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }
}
