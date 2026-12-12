import { topPicksService } from '../services/topPicks.service.js'
import {
  validateTopPickOrder,
  validateTopPickPutPayload,
  validateTopPickRank,
  validateTopPickTarget
} from '../validators/topPicks.validator.js'

export const topPicksController = {
  async list(req, res, next) {
    try {
      const picks = await topPicksService.listOwnTopPicks(req.supabase, req.user.id)
      res.status(200).json({ ok: true, data: picks })
    } catch (err) {
      next(err)
    }
  },

  async add(req, res, next) {
    try {
      const target = validateTopPickTarget(req.body)
      const picks = await topPicksService.addByTmdb(req.supabase, req.user.id, target)
      res.status(201).json({ ok: true, data: picks })
    } catch (err) {
      next(err)
    }
  },

  async replaceAtRank(req, res, next) {
    try {
      const rank = validateTopPickRank(req.params.rank, 'rank')
      const target = validateTopPickTarget(req.body)
      const picks = await topPicksService.replaceByTmdb(
        req.supabase,
        req.user.id,
        rank,
        target
      )
      res.status(200).json({ ok: true, data: picks })
    } catch (err) {
      next(err)
    }
  },

  async setOrder(req, res, next) {
    try {
      const { content_ids } = validateTopPickOrder(req.body)
      const picks = await topPicksService.setOrder(req.supabase, req.user.id, content_ids)
      res.status(200).json({ ok: true, data: picks })
    } catch (err) {
      next(err)
    }
  },

  async setAtRank(req, res, next) {
    try {
      const validated = validateTopPickPutPayload(req.body)
      if (validated.mode === 'reorder') {
        const picks = await topPicksService.reorderTopPicks(
          req.supabase,
          req.user.id,
          validated.picks
        )
        return res.status(200).json({ ok: true, data: picks })
      }

      const pick = await topPicksService.setTopPickAtRank(
        req.supabase,
        req.user.id,
        validated.pick
      )
      return res.status(200).json({ ok: true, data: pick })
    } catch (err) {
      return next(err)
    }
  },

  async removeAtRank(req, res, next) {
    try {
      const rank = validateTopPickRank(req.params.rank, 'rank')
      const picks = await topPicksService.removeAndCompact(
        req.supabase,
        req.user.id,
        rank
      )
      res.status(200).json({ ok: true, data: picks })
    } catch (err) {
      next(err)
    }
  }
}
