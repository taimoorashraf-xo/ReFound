// backend/controllers/itemController.js
// Lost/found item reports: browsing, details, creation, and owner updates.
//
// The listing filter and projection come from database/lib/item-queries.js, the
// same definitions the index and explain demonstrations use, so the API cannot
// drift away from the indexes that support it.

const Item = require('../models/Item')
const Claim = require('../models/Claim')
const User = require('../models/User')
const ApiError = require('../utils/ApiError')
const {
  ITEM_CATEGORIES,
  ITEM_TYPES,
  ITEM_STATUSES,
  LISTING_PROJECTION,
} = require('../../database/lib/item-queries')
const {
  parsePagination,
  assertObjectId,
  requireString,
  optionalString,
  optionalEnum,
  assertEnum,
  parseDate,
  escapeRegex,
} = require('../utils/validation')
const { isAdmin, isOwner } = require('../../database/lib/roles')

// Listing cards also show the optional image.
const LISTING_FIELDS = { ...LISTING_PROJECTION, imageUrl: 1 }

function buildListingFilter(query = {}) {
  const filter = {}

  const type = optionalEnum(query.type, ITEM_TYPES, 'type')
  if (type) {
    filter.type = type
  }

  const category = optionalEnum(query.category, ITEM_CATEGORIES, 'category')
  if (category) {
    filter.category = category
  }

  // "all" (or an omitted status on the public API) keeps every status visible;
  // the browse pages send "active" explicitly.
  if (query.status && query.status !== 'all') {
    filter.status = assertEnum(query.status, ITEM_STATUSES, 'status')
  }

  const search = optionalString(query.search, 'search', { min: 2, max: 80 })
  if (search) {
    const pattern = new RegExp(escapeRegex(search), 'i')
    filter.$or = [
      { itemName: pattern },
      { description: pattern },
      { location: pattern },
    ]
  }

  return filter
}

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

async function listItems(req, res) {
  const { page, limit, skip } = parsePagination(req.query, {
    defaultLimit: 9,
    maxLimit: 48,
  })
  const filter = buildListingFilter(req.query)
  const sort = req.query.sort === 'oldest' ? { date: 1, _id: 1 } : { date: -1, _id: -1 }

  const [totalItems, items] = await Promise.all([
    Item.countDocuments(filter),
    Item.find(filter)
      .select(LISTING_FIELDS)
      .sort(sort)
      .skip(skip)
      .limit(limit)
      .lean(),
  ])

  res.json({
    status: 'ok',
    data: items,
    pagination: paginationMeta(page, limit, totalItems),
  })
}

async function getItem(req, res) {
  const itemId = assertObjectId(req.params.id, 'item id')
  const item = await Item.findById(itemId).lean()

  if (!item) {
    throw ApiError.notFound('Item not found', 'ITEM_NOT_FOUND')
  }

  const [reporter, claimCount] = await Promise.all([
    User.findById(item.reporterId).select('name').lean(),
    Claim.countDocuments({ itemId: item._id }),
  ])

  let viewer = null
  let claims = []

  if (req.user) {
    const viewerIsOwner = isOwner(req.user, item, 'reporterId')
    const viewerIsAdmin = isAdmin(req.user)
    const myClaim = await Claim.findOne({
      itemId: item._id,
      claimantId: req.user._id,
    })
      .select('_id status createdAt')
      .lean()

    viewer = {
      _id: req.user._id,
      name: req.user.name,
      role: req.user.role,
      isOwner: viewerIsOwner,
      isAdmin: viewerIsAdmin,
      myClaim: myClaim || null,
      canClaim:
        !viewerIsOwner &&
        item.type === 'found' &&
        item.status === 'active' &&
        !myClaim,
    }

    if (viewerIsAdmin || viewerIsOwner) {
      const rawClaims = await Claim.find({ itemId: item._id })
        .sort({ createdAt: -1 })
        .populate('claimantId', 'name email')
        .lean()

      // Administrators see the explanation and contact details. The reporter
      // sees who claimed the item, but not private ownership details.
      claims = rawClaims.map((claim) => ({
        _id: claim._id,
        status: claim.status,
        explanation: viewerIsAdmin ? claim.explanation : undefined,
        createdAt: claim.createdAt,
        claimant: claim.claimantId
          ? {
              _id: claim.claimantId._id,
              name: claim.claimantId.name,
              email: viewerIsAdmin ? claim.claimantId.email : undefined,
            }
          : null,
      }))
    }
  }

  res.json({
    status: 'ok',
    data: {
      item: {
        ...item,
        reporter: reporter ? { _id: reporter._id, name: reporter.name } : null,
      },
      claimCount,
      viewer,
      claims,
    },
  })
}

function buildItemFields(body, { partial = false } = {}) {
  const fields = {}

  const itemName = optionalString(body.itemName ?? body.title, 'Item name', {
    min: 3,
    max: 120,
  })
  if (itemName !== undefined) fields.itemName = itemName

  const description = optionalString(body.description, 'Description', {
    min: 10,
    max: 1000,
  })
  if (description !== undefined) fields.description = description

  const category = optionalEnum(body.category, ITEM_CATEGORIES, 'Category')
  if (category !== undefined) fields.category = category

  const type = optionalEnum(body.type, ITEM_TYPES, 'Type')
  if (type !== undefined) fields.type = type

  const location = optionalString(body.location, 'Location', { min: 2, max: 120 })
  if (location !== undefined) fields.location = location

  if (body.date !== undefined && body.date !== '') {
    fields.date = parseDate(body.date, 'Date', { allowFuture: false })
  }

  if (body.imageUrl !== undefined) {
    const imageUrl = optionalString(body.imageUrl, 'Image URL', { min: 1, max: 500 })
    if (imageUrl !== undefined) {
      fields.imageUrl = imageUrl
    }
  }

  if (partial) {
    return fields
  }

  const missing = ['itemName', 'description', 'category', 'type', 'location', 'date'].filter(
    (field) => fields[field] === undefined
  )
  if (missing.length > 0) {
    throw ApiError.badRequest(
      `Missing required fields: ${missing.join(', ')}`,
      'VALIDATION_ERROR',
      { fields: missing }
    )
  }

  return fields
}

async function createItem(req, res) {
  const body = req.body || {}
  const fields = buildItemFields(body)

  const item = await Item.create({
    ...fields,
    status: 'active',
    reporterId: req.user._id,
  })

  res.status(201).json({
    status: 'ok',
    data: { item },
    message: 'Report submitted successfully',
  })
}

async function updateItem(req, res) {
  const itemId = assertObjectId(req.params.id, 'item id')
  const item = await Item.findById(itemId)

  if (!item) {
    throw ApiError.notFound('Item not found', 'ITEM_NOT_FOUND')
  }

  const owner = isOwner(req.user, item, 'reporterId')
  const admin = isAdmin(req.user)

  if (!owner && !admin) {
    throw ApiError.forbidden(
      'You can only edit reports that you created',
      'NOT_ITEM_OWNER'
    )
  }

  const body = req.body || {}
  const updates = buildItemFields(body, { partial: true })
  const clearImage =
    body.imageUrl !== undefined && String(body.imageUrl).trim() === ''

  if (body.type !== undefined && body.type !== item.type) {
    throw ApiError.badRequest(
      'The report type cannot be changed after submission',
      'TYPE_IMMUTABLE'
    )
  }

  let statusChange = null

  if (body.status !== undefined) {
    const nextStatus = assertEnum(body.status, ITEM_STATUSES, 'Status')

    if (admin) {
      statusChange = nextStatus
    } else {
      // A student may mark their own report recovered, or reopen it. Claimed
      // items are controlled by the claim workflow, not by the reporter.
      const allowedTransition =
        (item.status === 'active' && nextStatus === 'recovered') ||
        (item.status === 'recovered' && nextStatus === 'active') ||
        item.status === nextStatus

      if (!allowedTransition) {
        throw ApiError.conflict(
          'This item status is controlled by the claim review workflow',
          'STATUS_LOCKED'
        )
      }
      statusChange = nextStatus === item.status ? null : nextStatus
    }
  }

  if (Object.keys(updates).length > 0 || clearImage) {
    const update = {}
    if (Object.keys(updates).length > 0) {
      update.$set = updates
    }
    if (clearImage) {
      update.$unset = { imageUrl: '' }
    }
    await Item.updateOne({ _id: item._id }, update, { runValidators: true })
  }

  if (statusChange) {
    const { overrideItemStatus } = require('../utils/claimService')
    await overrideItemStatus({ itemId: item._id, status: statusChange })
  }

  const updated = await Item.findById(item._id).lean()

  res.json({
    status: 'ok',
    data: { item: updated },
    message: 'Report updated successfully',
  })
}

async function getMyItems(req, res) {
  const { page, limit, skip } = parsePagination(req.query, {
    defaultLimit: 6,
    maxLimit: 48,
  })

  const filter = { reporterId: req.user._id }

  const status = optionalEnum(req.query.status, ITEM_STATUSES, 'status')
  if (status) filter.status = status

  const type = optionalEnum(req.query.type, ITEM_TYPES, 'type')
  if (type) filter.type = type

  const [totalItems, items, summaryRows] = await Promise.all([
    Item.countDocuments(filter),
    Item.find(filter)
      .select({ ...LISTING_FIELDS, description: 1 })
      .sort({ date: -1, _id: -1 })
      .skip(skip)
      .limit(limit)
      .lean(),
    Item.aggregate([
      { $match: { reporterId: req.user._id } },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          lost: { $sum: { $cond: [{ $eq: ['$type', 'lost'] }, 1, 0] } },
          found: { $sum: { $cond: [{ $eq: ['$type', 'found'] }, 1, 0] } },
          active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
          claimed: { $sum: { $cond: [{ $eq: ['$status', 'claimed'] }, 1, 0] } },
          recovered: { $sum: { $cond: [{ $eq: ['$status', 'recovered'] }, 1, 0] } },
        },
      },
      { $project: { _id: 0 } },
    ]),
  ])

  const summary = summaryRows[0] || {
    total: 0,
    lost: 0,
    found: 0,
    active: 0,
    claimed: 0,
    recovered: 0,
  }

  res.json({
    status: 'ok',
    data: items,
    summary,
    pagination: paginationMeta(page, limit, totalItems),
  })
}

module.exports = {
  listItems,
  getItem,
  createItem,
  updateItem,
  getMyItems,
  buildListingFilter,
}
