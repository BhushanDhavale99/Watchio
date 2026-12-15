import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import cors from 'cors'
import { env } from './config/env.js'
import apiRouter from './routes/index.js'
import { securityHeaders } from './middleware/securityHeaders.js'
import { notFound } from './middleware/notFound.js'
import { errorHandler } from './middleware/errorHandler.js'

const app = express()

// Suppress Express technology header, trust first proxy hop in prod, and enforce security headers.
app.disable('x-powered-by')
if (env.IS_PROD) {
  app.set('trust proxy', 1)
}
app.use(securityHeaders)

const allowedOrigins = new Set(env.CLIENT_ORIGINS || [String(env.CLIENT_URL || '').replace(/\/+$/, '')])

// Core request parsing & strict origin-normalized CORS middleware
app.use(
  cors({
    origin(requestOrigin, callback) {
      if (!requestOrigin) return callback(null, true)
      const normalized = String(requestOrigin).trim().replace(/\/+$/, '')
      return callback(null, allowedOrigins.has(normalized))
    },
    credentials: true
  })
)
app.use(express.json({ limit: '100kb' }))
app.use(express.urlencoded({ extended: true, limit: '100kb' }))

// Development convenience: opening the backend root redirects to Vite.
if (!env.IS_PROD) {
  app.get('/', (_req, res) => {
    return res.redirect(302, `${env.CLIENT_URL}/`)
  })
}

// Mount versioned REST API routes (/api/v1/*)
app.use('/api', apiRouter)

// Structured JSON 404 for unknown API routes (Express v5 named wildcard)
app.all('/api/{*splat}', notFound)

// Production mode: serve Vite production build from client/dist with SPA fallback
if (env.IS_PROD) {
  const currentDir = path.dirname(fileURLToPath(import.meta.url))
  const clientDistPath = path.resolve(currentDir, '../client/dist')
  const indexHtmlPath = path.join(clientDistPath, 'index.html')

  if (fs.existsSync(clientDistPath)) {
    app.use(
      '/assets',
      express.static(path.join(clientDistPath, 'assets'), {
        maxAge: '1y',
        immutable: true
      })
    )
    app.use(express.static(clientDistPath))

    app.get('/{*splat}', (_req, res, next) => {
      if (!fs.existsSync(indexHtmlPath)) {
        return next()
      }
      res.setHeader('Cache-Control', 'no-cache')
      return res.sendFile(indexHtmlPath)
    })
  }
}

// Centralized error handler middleware
app.use(errorHandler)

export default app
