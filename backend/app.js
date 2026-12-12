// backend/app.js
// Express application: JSON API under /api, static frontend at /.
// All errors are normalised to { status, code, message } JSON responses.

const path = require('path')
const express = require('express')
const cors = require('cors')
const mongoose = require('mongoose')

const authRoutes = require('./routes/authRoutes')
const itemRoutes = require('./routes/itemRoutes')
const claimRoutes = require('./routes/claimRoutes')
const adminRoutes = require('./routes/adminRoutes')
const ApiError = require('./utils/ApiError')

const app = express()
const frontendPath = path.join(__dirname, '..', 'frontend')

app.disable('x-powered-by')
app.use(cors())
app.use(express.json({ limit: '1mb' }))
app.use(express.urlencoded({ extended: true }))

app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    message: 'ReFound backend is running',
    database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
  })
})

app.use('/api/auth', authRoutes)
app.use('/api/items', itemRoutes)
app.use('/api/claims', claimRoutes)
app.use('/api/admin', adminRoutes)

app.use('/api', (req, res) => {
  res.status(404).json({
    status: 'error',
    code: 'ROUTE_NOT_FOUND',
    message: `API route not found: ${req.method} ${req.originalUrl}`,
  })
})

// Plain HTML/CSS/JS frontend, served from the same origin as the API.
app.use(express.static(frontendPath))

// Central error handler. Controllers throw ApiError; Mongoose and MongoDB
// errors are translated into the same JSON shape.
app.use((error, req, res, next) => {
  if (res.headersSent) {
    return next(error)
  }

  if (error instanceof ApiError) {
    return res.status(error.statusCode).json({
      status: 'error',
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    })
  }

  if (error.name === 'ValidationError' && error.errors) {
    const fields = Object.keys(error.errors)
    return res.status(400).json({
      status: 'error',
      code: 'VALIDATION_ERROR',
      message: `Invalid ${fields.join(', ')}`,
      details: {
        fields: fields.map((field) => ({
          field,
          message: error.errors[field].message,
        })),
      },
    })
  }

  if (error.name === 'CastError') {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_ID',
      message: `Invalid value for ${error.path}`,
    })
  }

  if (error.code === 11000) {
    return res.status(409).json({
      status: 'error',
      code: 'DUPLICATE_KEY',
      message: 'That value already exists',
      details: { keys: error.keyValue },
    })
  }

  if (error.code === 121) {
    return res.status(400).json({
      status: 'error',
      code: 'DOCUMENT_VALIDATION_FAILED',
      message: 'The database rejected the document because it failed schema validation',
    })
  }

  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({
      status: 'error',
      code: 'INVALID_JSON',
      message: 'Request body must be valid JSON',
    })
  }

  console.error('Unhandled API error:', error)
  return res.status(500).json({
    status: 'error',
    code: 'INTERNAL_ERROR',
    message: 'Something went wrong on the server',
  })
})

module.exports = app
