/**
 * 404 handler for unmatched `/api/*` endpoints.
 * Ensures API consumers always receive structured JSON instead of HTML.
 */
export function notFound(req, res, _next) {
  res.status(404).json({
    ok: false,
    error: 'Not Found',
    message: `API endpoint ${req.method} ${req.originalUrl} does not exist.`
  })
}
