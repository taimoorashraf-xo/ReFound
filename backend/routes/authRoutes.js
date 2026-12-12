// backend/routes/authRoutes.js
// POST /api/auth/register  create a student account
// POST /api/auth/login     verify credentials and return a JWT
// GET  /api/auth/me        current user (protected)
// POST /api/auth/logout    end the client session (protected)

const express = require('express')
const controller = require('../controllers/authController')
const { authenticate } = require('../middleware/auth')
const asyncHandler = require('../utils/asyncHandler')

const router = express.Router()

router.post('/register', asyncHandler(controller.register))
router.post('/login', asyncHandler(controller.login))
router.get('/me', authenticate, asyncHandler(controller.getCurrentUser))
router.post('/logout', authenticate, asyncHandler(controller.logout))

module.exports = router
