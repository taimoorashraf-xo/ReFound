// backend/utils/createAdmin.js
// Creates (or refreshes) the local administrator account used to manage ReFound.
//
// Run with:
//   npm run bootstrap:admin
//
// Optional overrides:
//   ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME
//
// This is a local development/demo account. The password is hashed with bcrypt
// before it is stored; no plain-text password is written to MongoDB.

require('dotenv').config({ path: require('path').join(__dirname, '..', '.env') })

const bcrypt = require('bcrypt')
const mongoose = require('mongoose')
const User = require('../models/User')
const connectDB = require('../config/db')
const { normalizeEmail } = require('../../database/lib/email')

const ADMIN_EMAIL = normalizeEmail(process.env.ADMIN_EMAIL || 'admin@refound.local')
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@12345'
const ADMIN_NAME = process.env.ADMIN_NAME || 'ReFound Administrator'

async function run() {
  if (ADMIN_PASSWORD.length < 8) {
    throw new Error('ADMIN_PASSWORD must be at least 8 characters')
  }

  await connectDB()

  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 10)
  const existing = await User.findOne({ email: ADMIN_EMAIL })

  if (existing) {
    existing.name = ADMIN_NAME
    existing.passwordHash = passwordHash
    existing.role = 'admin'
    await existing.save()
    console.log(`Updated existing administrator: ${ADMIN_EMAIL}`)
  } else {
    await User.create({
      name: ADMIN_NAME,
      email: ADMIN_EMAIL,
      passwordHash,
      role: 'admin',
    })
    console.log(`Created administrator: ${ADMIN_EMAIL}`)
  }

  console.log(`Administrator email:    ${ADMIN_EMAIL}`)
  console.log(`Administrator password: ${ADMIN_PASSWORD}`)
  console.log('The password is stored as a bcrypt hash. Keep this account local.')
}

run()
  .catch((error) => {
    console.error(`Admin bootstrap failed: ${error.message}`)
    process.exitCode = 1
  })
  .finally(async () => {
    await mongoose.disconnect()
  })
