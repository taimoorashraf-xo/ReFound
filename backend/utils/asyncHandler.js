// backend/utils/asyncHandler.js
// Express 4 does not catch rejected promises from async route handlers.
// Wrapping a handler forwards the rejection to the central error middleware.

function asyncHandler(handler) {
  return function wrappedHandler(req, res, next) {
    Promise.resolve(handler(req, res, next)).catch(next)
  }
}

module.exports = asyncHandler
