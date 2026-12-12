import { contentService } from '../services/content.service.js'
import { assertContentType, assertUuid } from '../validators/common.validator.js'
import { validateContentSyncPayload } from '../validators/content.validator.js'

export const contentController = {
  async list(req, res, next) {
    try {
      const contentType = req.query.content_type
        ? assertContentType(req.query.content_type, 'content_type')
        : undefined
      const items = await contentService.listSharedContent(req.supabase, {
        contentType,
        limit: req.query.limit
      })
      res.status(200).json({ ok: true, data: items })
    } catch (err) {
      next(err)
    }
  },

  async getById(req, res, next) {
    try {
      const contentId = assertUuid(req.params.id, 'id')
      const item = await contentService.getSharedContentById(req.supabase, contentId)
      res.status(200).json({ ok: true, data: item })
    } catch (err) {
      next(err)
    }
  },

  async sync(req, res, next) {
    try {
      const validated = validateContentSyncPayload(req.body)
      const synced = await contentService.syncSharedContentMetadata(validated)
      res.status(200).json({ ok: true, data: synced })
    } catch (err) {
      next(err)
    }
  }
}
