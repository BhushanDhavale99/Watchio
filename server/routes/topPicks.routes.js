import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { noPrivateCache } from '../middleware/securityHeaders.js'
import { topPicksController } from '../controllers/topPicks.controller.js'

const topPicksRouter = Router()

topPicksRouter.use(requireAuth, noPrivateCache)
topPicksRouter.get('/', topPicksController.list)
topPicksRouter.post('/', topPicksController.add)
topPicksRouter.patch('/:rank', topPicksController.replaceAtRank)
topPicksRouter.put('/reorder', topPicksController.setOrder)
topPicksRouter.put('/', topPicksController.setAtRank)
topPicksRouter.delete('/:rank', topPicksController.removeAtRank)

export default topPicksRouter
