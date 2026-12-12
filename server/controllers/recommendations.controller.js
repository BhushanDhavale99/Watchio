import { recommendationService } from '../services/recommendations.service.js'
import { validateRecommendationQuery } from '../validators/recommendations.validator.js'

export const recommendationsController = {
  async get(req, res, next) {
    try {
      const { round } = validateRecommendationQuery(req.query)
      const { data, meta } = await recommendationService.getRecommendations(req.supabase, req.user.id, { round })
      res.set('Cache-Control', 'private, no-store')
      res.status(200).json({ ok: true, data, meta })
    } catch (err) {
      next(err)
    }
  }
}
