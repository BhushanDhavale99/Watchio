import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { noPrivateCache } from '../middleware/securityHeaders.js'
import { profileController } from '../controllers/profile.controller.js'

const profileRouter = Router()

profileRouter.use(requireAuth, noPrivateCache)
profileRouter.get('/', profileController.getMe)
profileRouter.patch('/', profileController.updateMe)

export default profileRouter
