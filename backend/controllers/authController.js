// backend/controllers/authController.js
// Registration, login, current user, and logout.
//
// Passwords are hashed with bcrypt and never stored or returned. A successful
// login/registration returns a JWT that the frontend stores and sends as
// "Authorization: Bearer <token>". Logout is stateless: the client discards the
// token, and the server confirms the session ended.

const bcrypt = require('bcrypt')
const User = require('../models/User')
const ApiError = require('../utils/ApiError')
const { signToken } = require('../utils/jwt')
const { requireString, validatePassword } = require('../utils/validation')
const { normalizeEmail } = require('../../database/lib/email')

const SALT_ROUNDS = 10
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function parseEmail(value) {
  const email = normalizeEmail(requireString(value, 'Email', { min: 3, max: 254 }))
  if (!EMAIL_PATTERN.test(email)) {
    throw ApiError.badRequest('Enter a valid email address', 'VALIDATION_ERROR', {
      field: 'email',
    })
  }
  return email
}

function toPublicUser(user) {
  return {
    _id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    createdAt: user.createdAt,
  }
}

async function register(req, res) {
  const body = req.body || {}
  const name = requireString(body.name, 'Name', { min: 2, max: 100 })
  const email = parseEmail(body.email)
  const password = validatePassword(body.password)

  const existing = await User.findOne({ email }).lean()
  if (existing) {
    throw ApiError.conflict(
      'An account with this email already exists. Try logging in instead.',
      'EMAIL_TAKEN'
    )
  }

  const passwordHash = await bcrypt.hash(password, SALT_ROUNDS)

  let user
  try {
    // Registration always creates a student. Administrator accounts are created
    // with the dedicated bootstrap script, never through the public API.
    user = await User.create({
      name,
      email,
      passwordHash,
      role: 'student',
    })
  } catch (error) {
    if (error && error.code === 11000) {
      throw ApiError.conflict(
        'An account with this email already exists. Try logging in instead.',
        'EMAIL_TAKEN'
      )
    }
    throw error
  }

  res.status(201).json({
    status: 'ok',
    data: {
      token: signToken(user),
      user: toPublicUser(user),
    },
  })
}

async function login(req, res) {
  const body = req.body || {}
  const email = parseEmail(body.email)
  const password = requireString(body.password, 'Password', {
    min: 1,
    max: 200,
    trim: false,
  })

  const user = await User.findOne({ email })

  // Same message for unknown email and wrong password, so the response does not
  // reveal which accounts exist.
  const invalidCredentials = ApiError.unauthorized(
    'Incorrect email or password',
    'INVALID_CREDENTIALS'
  )

  if (!user) {
    throw invalidCredentials
  }

  let matches = false
  try {
    matches = await bcrypt.compare(password, user.passwordHash)
  } catch {
    matches = false
  }

  if (!matches) {
    throw invalidCredentials
  }

  res.json({
    status: 'ok',
    data: {
      token: signToken(user),
      user: toPublicUser(user),
    },
  })
}

async function getCurrentUser(req, res) {
  res.json({ status: 'ok', data: { user: req.user } })
}

async function logout(req, res) {
  // JWTs are stateless; the browser removes the token. The endpoint exists so
  // the frontend has one consistent call and so it can be protected later if a
  // token blacklist is added.
  res.json({ status: 'ok', message: 'Logged out successfully' })
}

module.exports = { register, login, getCurrentUser, logout }
