// backend/routes/adminRoutes.js
// Administrator-only endpoints. The router applies authenticate + requireAdmin
// to every route, so a student token receives 403 before any controller runs.
//
// GET    /api/admin/stats                 aggregation statistics
// GET    /api/admin/reports               paginated report moderation list
// PATCH  /api/admin/reports/:id/status    force an item status
// DELETE /api/admin/reports/:id           delete an item and its claims
// GET    /api/admin/claims                paginated claim review list
// PATCH  /api/admin/claims/:id/approve    approve a pending claim
// PATCH  /api/admin/claims/:id/reject     reject a pending claim
// GET    /api/admin/users                 paginated user list

const express = require('express')
const controller = require('../controllers/adminController')
const { authenticate, requireAdmin } = require('../middleware/auth')
const asyncHandler = require('../utils/asyncHandler')

const router = express.Router()

router.use(authenticate, requireAdmin)

router.get('/stats', asyncHandler(controller.getStats))
router.get('/reports', asyncHandler(controller.listReports))
router.patch('/reports/:id/status', asyncHandler(controller.updateReportStatus))
router.delete('/reports/:id', asyncHandler(controller.deleteReport))
router.get('/claims', asyncHandler(controller.listClaims))
router.patch('/claims/:id/approve', asyncHandler(controller.approveClaim))
router.patch('/claims/:id/reject', asyncHandler(controller.rejectClaim))
router.get('/users', asyncHandler(controller.listUsers))

module.exports = router
