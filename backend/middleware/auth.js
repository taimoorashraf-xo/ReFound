// backend/middleware/auth.js
// Stage 7 + application phase: authentication and role checks.
//
//   authenticate         verifies the JWT and loads the current user
//   optionalAuthenticate sets req.user when a valid token is present, but lets
//                        public requests continue without one
//   requireAuth          rejects a request when no authenticated user is present
//   requireRole(...)     allows only the listed roles
//   requireAdmin         administrator-only routes
//   requireStudent       student-only routes
//   requirePermission    checks one named permission from database/lib/roles.js
//
// The permission policy is shared with the database demonstration scripts, so
// there is only one definition of what a student or an admin may do.

const User = require('../models/User')
const { verifyToken } = require('../utils/jwt')
const { ROLES, hasPermission, getUserRole } = require('../../database/lib/roles')

function deny(res, statusCode, message, code) {
  return res.status(statusCode).json({
    status: 'error',
    code,
    message,
  })
}

function readBearerToken(req) {
  const header = req.headers.authorization || ''
  const [scheme, token] = header.split(' ')
  if (scheme !== 'Bearer' || !token) {
    return null
  }
  return token
}

async function loadUserFromToken(token) {
  const payload = verifyToken(token)
  const user = await User.findById(payload.sub).select('name email role createdAt').lean()
  if (!user) {
    return null
  }
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  }
}

function isTokenError(error) {
  return error.name === 'TokenExpiredError' || error.name === 'JsonWebTokenError'
}

async function authenticate(req, res, next) {
  const token = readBearerToken(req)

  if (!token) {
    return deny(res, 401, 'Authentication required', 'UNAUTHENTICATED')
  }

  try {
    const user = await loadUserFromToken(token)
    if (!user) {
      return deny(res, 401, 'Your account is no longer available', 'INVALID_TOKEN')
    }
    req.user = user
    return next()
  } catch (error) {
    if (isTokenError(error) || error.name === 'CastError') {
      return deny(res, 401, 'Your session has expired. Please log in again.', 'INVALID_TOKEN')
    }
    return next(error)
  }
}

async function optionalAuthenticate(req, res, next) {
  const token = readBearerToken(req)

  if (!token) {
    return next()
  }

  try {
    const user = await loadUserFromToken(token)
    if (user) {
      req.user = user
    }
  } catch {
    // An invalid optional token is ignored; the request stays public.
  }

  return next()
}

function requireAuth(req, res, next) {
  if (!req.user) {
    return deny(res, 401, 'Authentication required', 'UNAUTHENTICATED')
  }
  return next()
}

function requireRole(...allowedRoles) {
  return function roleGuard(req, res, next) {
    if (!req.user) {
      return deny(res, 401, 'Authentication required', 'UNAUTHENTICATED')
    }

    const role = getUserRole(req.user)
    if (!allowedRoles.includes(role)) {
      return deny(
        res,
        403,
        `This action requires one of these roles: ${allowedRoles.join(', ')}`,
        'FORBIDDEN'
      )
    }

    return next()
  }
}

const requireAdmin = requireRole(ROLES.ADMIN)
const requireStudent = requireRole(ROLES.STUDENT)

function requirePermission(permission) {
  return function permissionGuard(req, res, next) {
    if (!req.user) {
      return deny(res, 401, 'Authentication required', 'UNAUTHENTICATED')
    }

    if (!hasPermission(req.user, permission)) {
      return deny(res, 403, `Missing permission: ${permission}`, 'FORBIDDEN')
    }

    return next()
  }
}

module.exports = {
  authenticate,
  optionalAuthenticate,
  requireAuth,
  requireRole,
  requireAdmin,
  requireStudent,
  requirePermission,
}
