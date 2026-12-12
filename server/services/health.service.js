import { env } from '../config/env.js'

/**
 * Generates the standardized health-check payload for Express diagnostics.
 * Keeps response construction separate from Express route & controller plumbing.
 *
 * @returns {{
 *   ok: boolean,
 *   service: string,
 *   apiVersion: string,
 *   phase: string,
 *   environment: string,
 *   uptimeSeconds: number,
 *   timestamp: string
 * }}
 */
export function buildHealthPayload() {
  return {
    ok: true,
    service: 'watchio-server',
    apiVersion: 'v1',
    phase: 'phase-11-production',
    environment: env.NODE_ENV,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString()
  }
}
