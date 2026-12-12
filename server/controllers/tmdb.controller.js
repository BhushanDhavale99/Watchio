import { catalogService } from '../services/tmdb/catalog.service.js'
import { contentCacheService } from '../services/tmdb/contentCache.service.js'
import { genreService } from '../services/tmdb/genreService.js'
import {
  parseSeasonNumber,
  parseTmdbId,
  validateCollectionQuery,
  validateCombinedTrendingQuery,
  validateDiscoverQuery,
  validateGenresQuery,
  validateSearchParams
} from '../validators/tmdb.validator.js'

export function createTmdbController(deps = {}) {
  const {
    catalog = catalogService,
    cache = contentCacheService,
    genres = genreService
  } = deps

  return {
    async listMovies(req, res, next) {
      try {
        const query = validateCollectionQuery(req.query)
        const result = await catalog.listCollection('movie', query)
        res.status(200).json({ ok: true, ...result })
      } catch (err) {
        next(err)
      }
    },

    async getMovieDetails(req, res, next) {
      try {
        const tmdbId = parseTmdbId(req.params.tmdbId, 'tmdbId')
        const result = await cache.getDetails('movie', tmdbId)
        res.status(200).json({ ok: true, ...result })
      } catch (err) {
        next(err)
      }
    },

    async listTv(req, res, next) {
      try {
        const query = validateCollectionQuery(req.query)
        const result = await catalog.listCollection('tv', query)
        res.status(200).json({ ok: true, ...result })
      } catch (err) {
        next(err)
      }
    },

    async getTvDetails(req, res, next) {
      try {
        const tmdbId = parseTmdbId(req.params.tmdbId, 'tmdbId')
        const result = await cache.getDetails('tv', tmdbId)
        res.status(200).json({ ok: true, ...result })
      } catch (err) {
        next(err)
      }
    },

    async getTvSeason(req, res, next) {
      try {
        const tmdbId = parseTmdbId(req.params.tmdbId, 'tmdbId')
        const seasonNumber = parseSeasonNumber(req.params.seasonNumber, 'seasonNumber')
        const result = await cache.getSeasonDetails(tmdbId, seasonNumber)
        res.status(200).json({ ok: true, ...result })
      } catch (err) {
        next(err)
      }
    },

    async search(req, res, next) {
      try {
        const params = validateSearchParams(req.query)
        const result = await catalog.searchContent(params)
        res.status(200).json({ ok: true, ...result })
      } catch (err) {
        next(err)
      }
    },

    async trending(req, res, next) {
      try {
        const params = validateCombinedTrendingQuery(req.query)
        const result = await catalog.listCombinedTrending(params)
        res.status(200).json({ ok: true, ...result })
      } catch (err) {
        next(err)
      }
    },

    async genres(req, res, next) {
      try {
        const { type } = validateGenresQuery(req.query)
        const list = type === 'all' ? await genres.getUnifiedGenres() : await genres.getGenres(type)
        res.status(200).json({ ok: true, data: list })
      } catch (err) {
        next(err)
      }
    },

    async discover(req, res, next) {
      try {
        const params = validateDiscoverQuery(req.query)
        const result = await catalog.discoverContent(params)
        res.status(200).json({ ok: true, ...result })
      } catch (err) {
        next(err)
      }
    }
  }
}

export const tmdbController = createTmdbController()
