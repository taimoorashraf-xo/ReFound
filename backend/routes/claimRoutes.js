// backend/routes/claimRoutes.js
// POST   /api/claims       submit a claim (protected)
// GET    /api/claims/mine  the logged-in user's claims (protected)
// GET    /api/claims/:id   one claim, visible to claimant/reporter/admin
// DELETE /api/claims/:id   cancel a pending claim (protected)

const express = require('express')
const controller = require('../controllers/claimController')
const { authenticate } = require('../middleware/auth')
const asyncHandler = require('../utils/asyncHandler')

const router = express.Router()

router.post('/', authenticate, asyncHandler(controller.createClaim))
router.get('/mine', authenticate, asyncHandler(controller.getMyClaims))
router.get('/:id', authenticate, asyncHandler(controller.getClaim))
router.delete('/:id', authenticate, asyncHandler(controller.cancelClaim))

module.exports = router
