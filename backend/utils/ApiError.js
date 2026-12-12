// backend/utils/ApiError.js
// A small error type that carries the HTTP status and a stable machine-readable
// code, so controllers can throw and the central error handler can respond.

class ApiError extends Error {
  constructor(statusCode, message, code = 'ERROR', details = undefined) {
    super(message)
    this.name = 'ApiError'
    this.statusCode = statusCode
    this.code = code
    this.details = details
  }

  static badRequest(message, code = 'BAD_REQUEST', details) {
    return new ApiError(400, message, code, details)
  }

  static unauthorized(message = 'Authentication required', code = 'UNAUTHENTICATED') {
    return new ApiError(401, message, code)
  }

  static forbidden(message = 'You are not allowed to do that', code = 'FORBIDDEN') {
    return new ApiError(403, message, code)
  }

  static notFound(message = 'Resource not found', code = 'NOT_FOUND') {
    return new ApiError(404, message, code)
  }

  static conflict(message, code = 'CONFLICT') {
    return new ApiError(409, message, code)
  }
}

module.exports = ApiError
