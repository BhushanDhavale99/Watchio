import { comparisonService } from '../services/comparison.service.js'
import { assertUuid } from '../validators/common.validator.js'
import {
  validateComparisonPayload,
  validatePersonalChoicePayload,
  validateRunComparisonPayload
} from '../validators/comparison.validator.js'

export const comparisonController = {
  async create(req, res, next) {
    try {
      const validated = validateComparisonPayload(req.body)
      const out = await comparisonService.createComparison(
        req.supabase,
        req.user.id,
        validated
      )
      res.status(out.deduplicated ? 200 : 201).json({
        ok: true,
        data: { comparison: out.comparison, items: out.items }
      })
    } catch (err) {
      next(err)
    }
  },

  async run(req, res, next) {
    try {
      const validated = validateRunComparisonPayload(req.body)
      const out = await comparisonService.runByTmdb(
        req.supabase,
        req.user.id,
        validated
      )
      res.status(out.deduplicated ? 200 : 201).json({
        ok: true,
        data: { comparison: out.comparison, items: out.items }
      })
    } catch (err) {
      next(err)
    }
  },

  async updatePersonalChoice(req, res, next) {
    try {
      const comparisonId = assertUuid(req.params.id, 'id')
      const choice = validatePersonalChoicePayload(req.body)
      const data = await comparisonService.updatePersonalChoice(
        req.supabase,
        req.user.id,
        comparisonId,
        choice
      )
      res.status(200).json({ ok: true, data })
    } catch (err) {
      next(err)
    }
  }
}
