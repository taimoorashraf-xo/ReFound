// backend/utils/claimService.js
// The claim workflow, implemented with MongoDB transactions and an atomic
// conditional update. This is the production version of the mechanisms
// demonstrated in database/queries/transactions.js and concurrency.js:
//
//   active item --(student claims, atomic conditional update)--> claimed
//   claimed item --(admin approves, transaction)--> recovered
//   claimed item --(admin rejects / student cancels)--> active
//
// Every state change keeps the item and its claims consistent.

const mongoose = require('mongoose')
const Item = require('../models/Item')
const Claim = require('../models/Claim')
const ApiError = require('./ApiError')

const TRANSACTION_OPTIONS = {
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
}

async function withSession(work) {
  const session = await mongoose.startSession()
  try {
    return await session.withTransaction(work, TRANSACTION_OPTIONS)
  } finally {
    await session.endSession()
  }
}

/**
 * Creates a pending claim and atomically reserves the item.
 *
 * The conditional update is the concurrency guarantee: two requests can both
 * read status "active", but only one can change it, so only one claim is
 * inserted. The claim insert shares the transaction with the reservation.
 */
async function createClaim({ itemId, claimantId, explanation }) {
  let createdClaim = null

  await withSession(async (session) => {
    const item = await Item.findById(itemId).session(session)

    if (!item) {
      throw ApiError.notFound('Item not found', 'ITEM_NOT_FOUND')
    }
    if (item.type !== 'found') {
      throw ApiError.badRequest(
        'Only found items can be claimed. Lost reports are owned by the person who reported them.',
        'ITEM_NOT_CLAIMABLE'
      )
    }
    if (String(item.reporterId) === String(claimantId)) {
      throw ApiError.badRequest(
        'You cannot claim an item that you reported yourself',
        'OWN_ITEM'
      )
    }
    if (item.status !== 'active') {
      throw ApiError.conflict(
        'This item is no longer available to claim',
        'ITEM_UNAVAILABLE'
      )
    }

    const existingClaim = await Claim.findOne({
      itemId: item._id,
      claimantId,
      status: { $in: ['pending', 'approved'] },
    }).session(session)

    if (existingClaim) {
      throw ApiError.conflict(
        'You already have an active claim for this item',
        'DUPLICATE_CLAIM'
      )
    }

    // Atomic reservation: check status and change it in one operation.
    const reserved = await Item.updateOne(
      { _id: item._id, status: 'active' },
      { $set: { status: 'claimed', updatedAt: new Date() } },
      { session }
    )

    if (reserved.modifiedCount !== 1) {
      throw ApiError.conflict(
        'Another student claimed this item first',
        'ITEM_UNAVAILABLE'
      )
    }

    const [claim] = await Claim.create(
      [
        {
          itemId: item._id,
          claimantId,
          explanation,
          status: 'pending',
        },
      ],
      { session }
    )

    createdClaim = claim
  })

  return createdClaim
}

/**
 * Approves or rejects a pending claim.
 * Admin only (enforced by the route middleware).
 */
async function decideClaim({ claimId, decision }) {
  if (!['approve', 'reject'].includes(decision)) {
    throw ApiError.badRequest('Decision must be approve or reject', 'INVALID_DECISION')
  }

  let outcome = null

  await withSession(async (session) => {
    const claim = await Claim.findById(claimId).session(session)

    if (!claim) {
      throw ApiError.notFound('Claim not found', 'CLAIM_NOT_FOUND')
    }
    if (claim.status !== 'pending') {
      throw ApiError.conflict(
        `This claim has already been ${claim.status}`,
        'CLAIM_ALREADY_DECIDED'
      )
    }

    const item = await Item.findById(claim.itemId).session(session)

    if (!item) {
      throw ApiError.notFound(
        'The item for this claim no longer exists',
        'ITEM_NOT_FOUND'
      )
    }

    const now = new Date()

    if (decision === 'approve') {
      const updatedClaim = await Claim.updateOne(
        { _id: claim._id, status: 'pending' },
        { $set: { status: 'approved', updatedAt: now } },
        { session }
      )

      if (updatedClaim.modifiedCount !== 1) {
        throw ApiError.conflict(
          'The claim changed while it was being reviewed',
          'CLAIM_ALREADY_DECIDED'
        )
      }

      // Ownership is verified, so the item is returned to its owner.
      await Item.updateOne(
        { _id: item._id },
        { $set: { status: 'recovered', updatedAt: now } },
        { session }
      )

      // Any other pending claim for this item can no longer succeed.
      const rejected = await Claim.updateMany(
        { itemId: item._id, _id: { $ne: claim._id }, status: 'pending' },
        { $set: { status: 'rejected', updatedAt: now } },
        { session }
      )

      outcome = {
        decision: 'approve',
        claimId: claim._id,
        itemId: item._id,
        itemStatus: 'recovered',
        rejectedCompetingClaims: rejected.modifiedCount,
      }
      return
    }

    const updatedClaim = await Claim.updateOne(
      { _id: claim._id, status: 'pending' },
      { $set: { status: 'rejected', updatedAt: now } },
      { session }
    )

    if (updatedClaim.modifiedCount !== 1) {
      throw ApiError.conflict(
        'The claim changed while it was being reviewed',
        'CLAIM_ALREADY_DECIDED'
      )
    }

    const [otherPending, approvedClaims] = await Promise.all([
      Claim.countDocuments({ itemId: item._id, status: 'pending' }, { session }),
      Claim.countDocuments({ itemId: item._id, status: 'approved' }, { session }),
    ])

    let itemStatus = item.status

    // If this was the only claim holding the item, it becomes available again.
    if (item.status === 'claimed' && otherPending === 0 && approvedClaims === 0) {
      await Item.updateOne(
        { _id: item._id },
        { $set: { status: 'active', updatedAt: now } },
        { session }
      )
      itemStatus = 'active'
    }

    outcome = {
      decision: 'reject',
      claimId: claim._id,
      itemId: item._id,
      itemStatus,
      rejectedCompetingClaims: 0,
    }
  })

  return outcome
}

/**
 * Withdraws a pending claim. The claimant is checked by the query itself, so a
 * student can never cancel somebody else's claim.
 */
async function cancelClaim({ claimId, claimantId }) {
  let outcome = null

  await withSession(async (session) => {
    const claim = await Claim.findOne({
      _id: claimId,
      claimantId,
    }).session(session)

    if (!claim) {
      throw ApiError.notFound('Claim not found', 'CLAIM_NOT_FOUND')
    }
    if (claim.status !== 'pending') {
      throw ApiError.conflict(
        `Only pending claims can be cancelled (this one is ${claim.status})`,
        'CLAIM_NOT_PENDING'
      )
    }

    await Claim.deleteOne({ _id: claim._id }, { session })

    const item = await Item.findById(claim.itemId).session(session)
    let itemStatus = item ? item.status : null

    if (item && item.status === 'claimed') {
      const [otherPending, approvedClaims] = await Promise.all([
        Claim.countDocuments({ itemId: item._id, status: 'pending' }, { session }),
        Claim.countDocuments({ itemId: item._id, status: 'approved' }, { session }),
      ])

      if (otherPending === 0 && approvedClaims === 0) {
        await Item.updateOne(
          { _id: item._id },
          { $set: { status: 'active', updatedAt: new Date() } },
          { session }
        )
        itemStatus = 'active'
      }
    }

    outcome = {
      cancelled: true,
      claimId: claim._id,
      itemId: claim.itemId,
      itemStatus,
    }
  })

  return outcome
}

/**
 * Admin moderation: force an item status and reject pending claims when the
 * item is marked recovered.
 */
async function overrideItemStatus({ itemId, status }) {
  let outcome = null

  await withSession(async (session) => {
    const item = await Item.findById(itemId).session(session)

    if (!item) {
      throw ApiError.notFound('Item not found', 'ITEM_NOT_FOUND')
    }

    const now = new Date()
    await Item.updateOne({ _id: item._id }, { $set: { status, updatedAt: now } }, { session })

    let rejectedPendingClaims = 0
    if (status === 'recovered') {
      const rejected = await Claim.updateMany(
        { itemId: item._id, status: 'pending' },
        { $set: { status: 'rejected', updatedAt: now } },
        { session }
      )
      rejectedPendingClaims = rejected.modifiedCount
    }

    outcome = { itemId: item._id, status, rejectedPendingClaims }
  })

  return outcome
}

/**
 * Admin moderation: delete a report together with all of its claims.
 */
async function deleteItemWithClaims({ itemId }) {
  let outcome = null

  await withSession(async (session) => {
    const item = await Item.findById(itemId).session(session)

    if (!item) {
      throw ApiError.notFound('Item not found', 'ITEM_NOT_FOUND')
    }

    const claims = await Claim.deleteMany({ itemId: item._id }, { session })
    await Item.deleteOne({ _id: item._id }, { session })

    outcome = {
      deletedItemId: item._id,
      deletedClaims: claims.deletedCount,
    }
  })

  return outcome
}

module.exports = {
  createClaim,
  decideClaim,
  cancelClaim,
  overrideItemStatus,
  deleteItemWithClaims,
}
