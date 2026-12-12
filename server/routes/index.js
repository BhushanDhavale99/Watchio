import { Router } from 'express'
import healthRouter from './health.routes.js'
import contentRouter from './content.routes.js'
import profileRouter from './profile.routes.js'
import watchlistRouter from './watchlist.routes.js'
import topPicksRouter from './topPicks.routes.js'
import comparisonRouter from './comparison.routes.js'
import tmdbRouter from './tmdb.routes.js'
import recommendationsRouter from './recommendations.routes.js'

const apiRouter = Router()
const v1Router = Router()

// Public diagnostics route
v1Router.use(healthRouter)

// Authenticated application & trusted backend routes
v1Router.use('/content', contentRouter)
v1Router.use('/profile', profileRouter)
v1Router.use('/watchlist', watchlistRouter)
v1Router.use('/top-picks', topPicksRouter)
v1Router.use('/comparisons', comparisonRouter)
v1Router.use('/tmdb', tmdbRouter)
v1Router.use('/recommendations', recommendationsRouter)

apiRouter.use('/v1', v1Router)

export default apiRouter
