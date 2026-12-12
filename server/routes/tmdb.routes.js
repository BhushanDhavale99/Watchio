import { Router } from 'express'
import { tmdbController } from '../controllers/tmdb.controller.js'
import { requireAuth } from '../middleware/auth.js'
import { tmdbRateLimit } from '../middleware/tmdbRateLimit.js'

const tmdbRouter = Router()

tmdbRouter.use(requireAuth, tmdbRateLimit)

// Static routes before parameterized ID routes
tmdbRouter.get('/movies', tmdbController.listMovies)
tmdbRouter.get('/tv', tmdbController.listTv)
tmdbRouter.get('/search', tmdbController.search)
tmdbRouter.get('/trending', tmdbController.trending)
tmdbRouter.get('/genres', tmdbController.genres)
tmdbRouter.get('/discover', tmdbController.discover)

// Parameterized TMDB detail routes
tmdbRouter.get('/movies/:tmdbId', tmdbController.getMovieDetails)
tmdbRouter.get('/tv/:tmdbId/seasons/:seasonNumber', tmdbController.getTvSeason)
tmdbRouter.get('/tv/:tmdbId', tmdbController.getTvDetails)

export default tmdbRouter
