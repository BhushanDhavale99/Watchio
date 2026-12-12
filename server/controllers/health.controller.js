import { buildHealthPayload } from '../services/health.service.js'

/**
 * GET /api/v1/health controller.
 * Delegates status construction to health.service.js.
 */
export function getHealthStatus(_req, res) {
  const payload = buildHealthPayload()
  res.status(200).json(payload)
}
