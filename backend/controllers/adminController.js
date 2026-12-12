// backend/controllers/adminController.js
// Administrator endpoints: dashboard statistics, report moderation, claim
// review, and user listing.
//
// Statistics use the exported aggregation pipelines from
// database/queries/aggregation.js (exactly the ones demonstrated for Stage 4).
// Report and claim lists use the same $lookup joins, with pagination added.

const Item = require('../models/Item')
const Claim = require('../models/Claim')
const User = require('../models/User')
const ApiError = require('../utils/ApiError')
const claimService = require('../utils/claimService')
const {
  itemsByCategoryAndTypePipeline,
  claimsByStatusPipeline,
  recoveryStatisticsPipeline,
  categoryRecoveryPipeline,
  adminClaimReviewPipeline,
} = require('../../database/queries/aggregation')
const {
  ITEM_CATEGORIES,
  ITEM_TYPES,
  ITEM_STATUSES,
} = require('../../database/lib/item-queries')
const { claimStatuses, userRoles } = require('../../database/schema/validators').SCHEMA_ENUMS
const {
  parsePagination,
  assertObjectId,
  assertEnum,
  optionalEnum,
  optionalString,
  escapeRegex,
} = require('../utils/validation')

function paginationMeta(page, limit, totalItems) {
  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit)
  return {
    page,
    limit,
    totalItems,
    totalPages,
    hasNextPage: page < totalPages,
    hasPrevPage: page > 1,
  }
}

async function getStats(req, res) {
  const [recoveryRows, claimsByStatus, itemsByCategory, categoryRecovery, userCounts] =
    await Promise.all([
      Item.aggregate(recoveryStatisticsPipeline()),
      Claim.aggregate(claimsByStatusPipeline()),
      Item.aggregate(itemsByCategoryAndTypePipeline()),
      Item.aggregate(categoryRecoveryPipeline()),
      User.aggregate([
        { $group: { _id: '$role', count: { $sum: 1 } } },
        { $sort: { _id: 1 } },
      ]),
    ])

  const recovery = recoveryRows[0] || {
    total: 0,
    active: 0,
    claimed: 0,
    recovered: 0,
    recoveryRate: 0,
  }

  const pending = claimsByStatus.find((row) => row.status === 'pending')

  res.json({
    status: 'ok',
    data: {
      recovery,
      pendingClaims: pending ? pending.count : 0,
      claimsByStatus,
      itemsByCategory,
      categoryRecovery,
      userCounts,
    },
  })
}

function buildReportFilter(query = {}) {
  const filter = {}

  const status = optionalEnum(query.status, ITEM_STATUSES, 'status')
  if (status) filter.status = status

  const type = optionalEnum(query.type, ITEM_TYPES, 'type')
  if (type) filter.type = type

  const category = optionalEnum(query.category, ITEM_CATEGORIES, 'category')
  if (category) filter.category = category

  const search = optionalString(query.search, 'search', { min: 2, max: 80 })
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i')
    filter.$or = [{ itemName: pattern }, { location: pattern }]
  }

  return filter
}

async function listReports(req, res) {
  const { page, limit, skip } = parsePagination(req.query, {
    defaultLimit: 10,
    maxLimit: 100,
  })
  const filter = buildReportFilter(req.query)

  const rows = await Item.aggregate([
    { $match: filter },
    { $sort: { date: -1, _id: -1 } },
    {
      $facet: {
        data: [
          { $skip: skip },
          { $limit: limit },
          {
            $lookup: {
              from: 'users',
              localField: 'reporterId',
              foreignField: '_id',
              as: 'reporter',
            },
          },
          { $unwind: { path: '$reporter', preserveNullAndEmptyArrays: true } },
          {
            $lookup: {
              from: 'claims',
              localField: '_id',
              foreignField: 'itemId',
              as: 'claims',
            },
          },
          {
            $project: {
              itemName: 1,
              category: 1,
              type: 1,
              location: 1,
              date: 1,
              status: 1,
              imageUrl: 1,
              createdAt: 1,
              reporterId: 1,
              claimCount: { $size: '$claims' },
              reporter: {
                _id: '$reporter._id',
                name: '$reporter.name',
                email: '$reporter.email',
              },
            },
          },
        ],
        meta: [{ $count: 'total' }],
      },
    },
  ])

  const data = rows[0] ? rows[0].data : []
  const totalItems = rows[0] && rows[0].meta[0] ? rows[0].meta[0].total : 0

  res.json({
    status: 'ok',
    data,
    pagination: paginationMeta(page, limit, totalItems),
  })
}

async function updateReportStatus(req, res) {
  const itemId = assertObjectId(req.params.id, 'item id')
  const status = assertEnum((req.body || {}).status, ITEM_STATUSES, 'Status')

  const result = await claimService.overrideItemStatus({ itemId, status })

  res.json({
    status: 'ok',
    data: result,
    message: `Item marked as ${status}`,
  })
}

async function deleteReport(req, res) {
  const itemId = assertObjectId(req.params.id, 'item id')
  const result = await claimService.deleteItemWithClaims({ itemId })

  res.json({
    status: 'ok',
    data: result,
    message: 'Report deleted',
  })
}

async function listClaims(req, res) {
  const { page, limit, skip } = parsePagination(req.query, {
    defaultLimit: 10,
    maxLimit: 100,
  })

  const status = optionalEnum(req.query.status, claimStatuses, 'status')
  const filter = status ? { status } : {}

  const [totalItems, data] = await Promise.all([
    Claim.countDocuments(filter),
    Claim.aggregate(
      adminClaimReviewPipeline({
        status: status || null,
        skip,
        limit,
      })
    ),
  ])

  res.json({
    status: 'ok',
    data,
    pagination: paginationMeta(page, limit, totalItems),
  })
}

async function approveClaim(req, res) {
  const claimId = assertObjectId(req.params.id, 'claim id')
  const result = await claimService.decideClaim({ claimId, decision: 'approve' })

  res.json({
    status: 'ok',
    data: result,
    message: 'Claim approved and item marked recovered',
  })
}

async function rejectClaim(req, res) {
  const claimId = assertObjectId(req.params.id, 'claim id')
  const result = await claimService.decideClaim({ claimId, decision: 'reject' })

  res.json({
    status: 'ok',
    data: result,
    message:
      result.itemStatus === 'active'
        ? 'Claim rejected and item returned to the listings'
        : 'Claim rejected',
  })
}

async function listUsers(req, res) {
  const { page, limit, skip } = parsePagination(req.query, {
    defaultLimit: 10,
    maxLimit: 100,
  })

  const filter = {}

  const role = optionalEnum(req.query.role, userRoles, 'role')
  if (role) filter.role = role

  const search = optionalString(req.query.search, 'search', { min: 2, max: 80 })
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i')
    filter.$or = [{ name: pattern }, { email: pattern }]
  }

  const [totalItems, users] = await Promise.all([
    User.countDocuments(filter),
    User.find(filter)
      .select('name email role createdAt')
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
  ])

  res.json({
    status: 'ok',
    data: users,
    pagination: paginationMeta(page, limit, totalItems),
  })
}

module.exports = {
  getStats,
  listReports,
  updateReportStatus,
  deleteReport,
  listClaims,
  approveClaim,
  rejectClaim,
  listUsers,
}
