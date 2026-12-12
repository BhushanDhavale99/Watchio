/**
 * Structured HTTP error carrying status codes and client-safe messages.
 */
export class HttpError extends Error {
  /**
   * @param {number} statusCode
   * @param {string} message
   * @param {string} [code]
   * @param {any} [details]
   */
  constructor(statusCode, message, code = 'RequestError', details = undefined) {
    super(message)
    this.name = 'HttpError'
    this.statusCode = statusCode
    this.code = code
    if (details !== undefined) {
      this.details = details
    }
  }
}

export function badRequest(message, details) {
  return new HttpError(400, message, 'BadRequest', details)
}

export function unauthorized(message = 'Authentication is required.') {
  return new HttpError(401, message, 'Unauthorized')
}

export function forbidden(message = 'You do not have permission to perform this action.') {
  return new HttpError(403, message, 'Forbidden')
}

export function notFoundError(message = 'Requested resource was not found.') {
  return new HttpError(404, message, 'NotFound')
}

export function conflictError(message = 'Resource already exists or violates uniqueness.') {
  return new HttpError(409, message, 'Conflict')
}

export function serviceUnavailable(message = 'Backend service dependency is not configured.') {
  return new HttpError(503, message, 'ServiceUnavailable')
}
