// backend/routes/itemRoutes.js
// GET    /api/items        public listing with filters and pagination
// GET    /api/items/mine   the logged-in user's reports (protected)
// GET    /api/items/:id    public item details, plus viewer context if logged in
// POST   /api/items        create a report (protected)
// PATCH  /api/items/:id    edit a report (owner or admin)

const express = require('express')
const controller = require('../controllers/itemController')
const { authenticate, optionalAuthenticate } = require('../middleware/auth')
const asyncHandler = require('../utils/asyncHandler')

const router = express.Router()

router.get('/', asyncHandler(controller.listItems))
router.get('/mine', authenticate, asyncHandler(controller.getMyItems))
router.get('/:id', optionalAuthenticate, asyncHandler(controller.getItem))
router.post('/', authenticate, asyncHandler(controller.createItem))
router.patch('/:id', authenticate, asyncHandler(controller.updateItem))

module.exports = router
