import { Router } from 'express'
import { requireAuth, requireTrustedMetadataSync } from '../middleware/auth.js'
import { contentController } from '../controllers/content.controller.js'

const contentRouter = Router()

// Authenticated read routes for shared TMDB metadata
contentRouter.get('/', requireAuth, contentController.list)
contentRouter.get('/:id', requireAuth, contentController.getById)

// Privileged shared metadata sync route (trusted backend/admin only)
contentRouter.post('/sync', requireAuth, requireTrustedMetadataSync, contentController.sync)

export default contentRouter
