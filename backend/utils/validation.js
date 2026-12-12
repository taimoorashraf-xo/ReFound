// backend/utils/validation.js
// Request validation helpers shared by the controllers.
//
// The MongoDB $jsonSchema validators remain the final boundary. These helpers
// give the browser a clear 400 message before a write is attempted, and they
// keep the controller code short.

const ApiError = require('./ApiError')

const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i

function isObjectId(value) {
  return OBJECT_ID_PATTERN.test(String(value || ''))
}

function assertObjectId(value, label = 'id') {
  if (!isObjectId(value)) {
    throw ApiError.badRequest(`Invalid ${label}`, 'INVALID_ID')
  }
  return String(value)
}

function parsePagination(query = {}, options = {}) {
  const defaultLimit = options.defaultLimit || 12
  const maxLimit = options.maxLimit || 60
  const requestedPage = Number.parseInt(query.page, 10)
  const requestedLimit = Number.parseInt(query.limit, 10)

  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? requestedPage : 1
  const limit =
    Number.isFinite(requestedLimit) && requestedLimit > 0
      ? Math.min(requestedLimit, maxLimit)
      : defaultLimit

  return { page, limit, skip: (page - 1) * limit }
}

function requireString(value, field, options = {}) {
  const { min = 1, max = 1000, trim = true } = options

  if (typeof value !== 'string') {
    throw ApiError.badRequest(`${field} is required`, 'VALIDATION_ERROR', { field })
  }

  const text = trim ? value.trim() : value

  if (text.length < min || text.length > max) {
    throw ApiError.badRequest(
      `${field} must be between ${min} and ${max} characters`,
      'VALIDATION_ERROR',
      { field }
    )
  }

  return text
}

function optionalString(value, field, options = {}) {
  if (value === undefined || value === null || value === '') {
    return undefined
  }
  return requireString(value, field, options)
}

function assertEnum(value, allowed, field) {
  if (!allowed.includes(value)) {
    throw ApiError.badRequest(
      `${field} must be one of: ${allowed.join(', ')}`,
      'VALIDATION_ERROR',
      { field }
    )
  }
  return value
}

function optionalEnum(value, allowed, field) {
  if (value === undefined || value === null || value === '') {
    return undefined
  }
  return assertEnum(value, allowed, field)
}

function parseDate(value, field, options = {}) {
  const { allowFuture = true } = options

  if (value === undefined || value === null || value === '') {
    throw ApiError.badRequest(`${field} is required`, 'VALIDATION_ERROR', { field })
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    throw ApiError.badRequest(`${field} must be a valid date`, 'VALIDATION_ERROR', { field })
  }

  if (!allowFuture) {
    // Allow the whole of today, reject clearly future dates.
    const endOfToday = new Date()
    endOfToday.setHours(23, 59, 59, 999)
    if (date > endOfToday) {
      throw ApiError.badRequest(`${field} cannot be in the future`, 'VALIDATION_ERROR', { field })
    }
  }

  return date
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) {
    throw ApiError.badRequest(
      'Password must be between 8 and 72 characters',
      'VALIDATION_ERROR',
      { field: 'password' }
    )
  }
  return password
}

module.exports = {
  isObjectId,
  assertObjectId,
  parsePagination,
  requireString,
  optionalString,
  assertEnum,
  optionalEnum,
  parseDate,
  escapeRegex,
  validatePassword,
}
