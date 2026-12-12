import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { noPrivateCache } from '../middleware/securityHeaders.js'
import { createTmdbRateLimiter } from '../middleware/tmdbRateLimit.js'
import { comparisonController } from '../controllers/comparison.controller.js'

const comparisonRouter = Router()

const comparisonRunRateLimit = createTmdbRateLimiter({
  maxRequests: 30,
  windowMs: 60_000,
  message: 'Too many comparison requests. Please wait a moment and try again.'
})

comparisonRouter.use(requireAuth, noPrivateCache)
comparisonRouter.post('/', comparisonRunRateLimit, comparisonController.create)
comparisonRouter.post('/run', comparisonRunRateLimit, comparisonController.run)
comparisonRouter.patch('/:id/personal-choice', comparisonController.updatePersonalChoice)

export default comparisonRouter
