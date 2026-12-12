import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { createTmdbRateLimiter } from '../middleware/tmdbRateLimit.js'
import { recommendationsController } from '../controllers/recommendations.controller.js'

const recommendationsRouter = Router()

// A recompute can fan out to several TMDB calls, so cap it per user (cached/warm requests are cheap).
recommendationsRouter.use(
  requireAuth,
  createTmdbRateLimiter({
    maxRequests: 30,
    windowMs: 60_000,
    message: 'Too many recommendation requests. Please wait a moment and try again.'
  })
)
recommendationsRouter.get('/', recommendationsController.get)

export default recommendationsRouter
