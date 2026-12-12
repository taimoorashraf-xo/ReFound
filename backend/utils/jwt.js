// backend/utils/jwt.js
// Signing and verifying the authentication token.
//
// The token payload contains only the user id (standard "sub" claim) and the
// role. The middleware re-reads the user from MongoDB on every request, so a
// role change or deleted account takes effect immediately.

const jwt = require('jsonwebtoken')

const DEV_FALLBACK_SECRET = 'refound-local-development-secret-change-me'

function getSecret() {
  const secret = process.env.JWT_SECRET
  if (!secret) {
    console.warn(
      'WARNING: JWT_SECRET is not set. Using an insecure development secret. Set it in backend/.env.'
    )
    return DEV_FALLBACK_SECRET
  }
  return secret
}

function signToken(user) {
  return jwt.sign(
    { sub: String(user._id), role: user.role },
    getSecret(),
    { expiresIn: process.env.JWT_EXPIRES_IN || '7d' }
  )
}

function verifyToken(token) {
  return jwt.verify(token, getSecret())
}

module.exports = { signToken, verifyToken }
