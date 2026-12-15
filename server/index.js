import app from './app.js'
import { env } from './config/env.js'

const server = app.listen(env.PORT, () => {
  console.log(
    `[Watchio Server] Express shell listening at http://localhost:${env.PORT} (${env.NODE_ENV})`
  )
  if (!env.IS_PROD) {
    console.log(`[Watchio Server] Frontend dev URL: ${env.CLIENT_URL}/`)
  }
})

server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error(
      `[Watchio Server] Port ${env.PORT} is already in use. Stop the existing process on port ${env.PORT} before running Watchio.`
    )
  } else {
    console.error('[Watchio Server] Failed to start:', err)
  }
  process.exit(1)
})

function shutdown(signal) {
  console.log(`[Watchio Server] Received ${signal}, shutting down gracefully...`)
  const forceTimer = setTimeout(() => {
    console.error('[Watchio Server] Forced shutdown after grace timeout.')
    process.exit(1)
  }, 10_000)
  forceTimer.unref()
  server.closeIdleConnections?.()
  server.close(() => {
    clearTimeout(forceTimer)
    process.exit(0)
  })
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
