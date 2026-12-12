import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { noPrivateCache } from '../middleware/securityHeaders.js'
import { watchlistController } from '../controllers/watchlist.controller.js'

const watchlistRouter = Router()

watchlistRouter.use(requireAuth, noPrivateCache)
watchlistRouter.get('/counts', watchlistController.counts)
watchlistRouter.get('/', watchlistController.list)
watchlistRouter.post('/statuses', watchlistController.statuses)
watchlistRouter.put('/by-tmdb', watchlistController.upsertByTmdb)
watchlistRouter.delete('/by-tmdb/:contentType/:tmdbId', watchlistController.removeByTmdb)
watchlistRouter.put('/', watchlistController.upsert)
watchlistRouter.delete('/:contentId', watchlistController.remove)

export default watchlistRouter
