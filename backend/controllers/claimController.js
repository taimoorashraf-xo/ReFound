// backend/controllers/claimController.js
// Student-facing claim endpoints. The consistency-sensitive work lives in
// utils/claimService.js, which uses MongoDB transactions and an atomic
// conditional update.

const Claim = require('../models/Claim')
const Item = require('../models/Item')
const ApiError = require('../utils/ApiError')
const claimService = require('../utils/claimService')
const {
  parsePagination,
  assertObjectId,
  requireString,
  optionalEnum,
} = require('../utils/validation')
const { claimStatuses } = require('../../database/schema/validators').SCHEMA_ENUMS
const { isAdmin, sameId } = require('../../database/lib/roles')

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

async function createClaim(req, res) {
  const body = req.body || {}
  const itemId = assertObjectId(body.itemId, 'item id')
  const explanation = requireString(body.explanation, 'Explanation', {
    min: 10,
    max: 1000,
  })

  const claim = await claimService.createClaim({
    itemId,
    claimantId: req.user._id,
    explanation,
  })

  const item = await Item.findById(claim.itemId)
    .select('itemName category type location date status imageUrl')
    .lean()

  res.status(201).json({
    status: 'ok',
    data: { claim, item },
    message: 'Claim submitted. An administrator will review it.',
  })
}

async function getMyClaims(req, res) {
  const { page, limit, skip } = parsePagination(req.query, {
    defaultLimit: 8,
    maxLimit: 48,
  })

  const filter = { claimantId: req.user._id }
  const status = optionalEnum(req.query.status, claimStatuses, 'status')
  if (status) filter.status = status

  const [totalItems, claims, summaryRows] = await Promise.all([
    Claim.countDocuments(filter),
    Claim.find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .populate('itemId', 'itemName category type location date status imageUrl reporterId')
      .lean(),
    Claim.aggregate([
      { $match: { claimantId: req.user._id } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          pending: { $sum: { $cond: [{ $eq: ['$status', 'pending'] }, 1, 0] } },
          approved: { $sum: { $cond: [{ $eq: ['$status', 'approved'] }, 1, 0] } },
          rejected: { $sum: { $cond: [{ $eq: ['$status', 'rejected'] }, 1, 0] } },
        },
      },
      { $project: { _id: 0 } },
    ]),
  ])

  const summary = summaryRows[0] || {
    total: 0,
    pending: 0,
    approved: 0,
    rejected: 0,
  }

  res.json({
    status: 'ok',
    data: claims.map((claim) => ({
      _id: claim._id,
      status: claim.status,
      explanation: claim.explanation,
      createdAt: claim.createdAt,
      updatedAt: claim.updatedAt,
      item: claim.itemId,
    })),
    summary,
    pagination: paginationMeta(page, limit, totalItems),
  })
}

async function getClaim(req, res) {
  const claimId = assertObjectId(req.params.id, 'claim id')

  const claim = await Claim.findById(claimId)
    .populate('itemId')
    .populate('claimantId', 'name email')
    .lean()

  if (!claim) {
    throw ApiError.notFound('Claim not found', 'CLAIM_NOT_FOUND')
  }

  const claimantId = claim.claimantId && claim.claimantId._id
  const itemReporterId = claim.itemId && claim.itemId.reporterId

  const allowed =
    isAdmin(req.user) ||
    sameId(req.user._id, claimantId) ||
    sameId(req.user._id, itemReporterId)

  if (!allowed) {
    throw ApiError.forbidden('You cannot view this claim', 'CLAIM_FORBIDDEN')
  }

  res.json({
    status: 'ok',
    data: {
      claim: {
        _id: claim._id,
        status: claim.status,
        explanation: claim.explanation,
        createdAt: claim.createdAt,
        updatedAt: claim.updatedAt,
        claimant: claim.claimantId
          ? { _id: claim.claimantId._id, name: claim.claimantId.name }
          : null,
        item: claim.itemId,
      },
    },
  })
}

async function cancelClaim(req, res) {
  const claimId = assertObjectId(req.params.id, 'claim id')

  const result = await claimService.cancelClaim({
    claimId,
    claimantId: req.user._id,
  })

  res.json({
    status: 'ok',
    data: result,
    message: 'Claim cancelled',
  })
}

module.exports = { createClaim, getMyClaims, getClaim, cancelClaim }
