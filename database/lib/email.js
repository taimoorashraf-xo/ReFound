// database/lib/email.js
// Single place that defines what a "canonical" email address looks like.
//
// Why this file exists:
//   MongoDB unique indexes compare strings byte by byte, so "Ali@Campus.edu"
//   and "ali@campus.edu" are two different values. To make the unique index on
//   users.email meaningful, every write path must normalise the address first:
//     - Mongoose User model: trim + lowercase options
//     - database scripts: normalizeEmail() below
//
// The email format rule itself mirrors the $jsonSchema pattern in
// database/schema/validators.js. The database validator remains the final
// guard; this helper only makes the stored value canonical.

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase()
}

function isValidEmail(email) {
  return EMAIL_PATTERN.test(normalizeEmail(email))
}

module.exports = {
  EMAIL_PATTERN,
  normalizeEmail,
  isValidEmail,
}
