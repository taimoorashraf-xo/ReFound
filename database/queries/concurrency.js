// database/queries/concurrency.js
// Stage 6: two students claiming the same item at the same moment.
//
// Run with:
//   npm run concurrency
//
// The demonstration has two parts:
//
//   1. THE BUG: a naive "read the item, check its status, then write" handler.
//      Both requests read status "active" before either writes, so both think
//      the item is available. Two claims are created and the item is claimed
//      twice. This is a race condition: the outcome depends on timing.
//
//   2. THE FIX: an atomic conditional update
//        updateOne({ _id: itemId, status: "active" }, { $set: { status: "claimed" } })
//      MongoDB checks the status and changes it in a single document operation.
//      Exactly one competing request can match status "active", so exactly one
//      claim is created. The check is inside the database, not in the frontend.
//
// The winning claim is written in the same transaction as the reservation, so
// the item can never be marked claimed without the claim that did it.

const { Types } = require('mongoose')
const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')
const {
  createTempUser,
  createTempItem,
  removeTempDocuments,
  printCleanupSummary,
} = require('../lib/fixtures')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')

const TRANSACTION_OPTIONS = {
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
}

class ClaimConflictError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ClaimConflictError'
    this.code = 'CLAIM_CONFLICT'
  }
}

function sleep(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds))
}

function buildClaim(itemId, claimantId) {
  const now = new Date()
  return {
    _id: new Types.ObjectId(),
    itemId,
    claimantId,
    explanation:
      'I am the owner of this item and can describe its contents and serial number in detail.',
    status: 'pending',
    createdAt: now,
    updatedAt: now,
  }
}

// ---------------------------------------------------------------------------
// Part 1: the naive, incorrect implementation
// ---------------------------------------------------------------------------

async function naiveClaim(db, { itemId, claimantId, label }) {
  const items = db.collection('items')
  const claims = db.collection('claims')

  // Read, then decide, then write. The item can change between the read and
  // the write, which is exactly what happens here.
  const item = await items.findOne({ _id: itemId })
  await sleep(25) // widen the window so the race is easy to observe

  if (item.status !== 'active') {
    return { label, ok: false, reason: `item is ${item.status}` }
  }

  await claims.insertOne(buildClaim(itemId, claimantId))
  await items.updateOne({ _id: itemId }, { $set: { status: 'claimed', updatedAt: new Date() } })

  return { label, ok: true, reason: 'claimed using a stale status check' }
}

// ---------------------------------------------------------------------------
// Part 2: the correct implementation
// ---------------------------------------------------------------------------

/**
 * Reserves the item and inserts the claim atomically.
 *
 * Reusable by the future claimController. Returns { ok: true, claimId } for the
 * winner, or { ok: false, reason: "already_claimed" } for every loser.
 */
async function attemptClaimWithReservation(db, options) {
  const { itemId, claimantId, label } = options
  const session = await db.client.startSession()
  const result = { label, ok: false, reason: 'unknown', attempts: 0 }

  try {
    await session.withTransaction(async () => {
      result.attempts += 1

      const reserved = await db.collection('items').updateOne(
        { _id: itemId, status: 'active' },
        { $set: { status: 'claimed', updatedAt: new Date() } },
        { session }
      )

      if (reserved.modifiedCount !== 1) {
        // The conditional filter did not match: someone else already reserved
        // the item. Throwing aborts the transaction, so no claim is inserted.
        throw new ClaimConflictError('Item was already claimed by another request')
      }

      const claim = buildClaim(itemId, claimantId)
      await db.collection('claims').insertOne(claim, { session })

      result.ok = true
      result.reason = 'reserved and claim inserted'
      result.claimId = claim._id
    }, TRANSACTION_OPTIONS)
  } catch (error) {
    if (error instanceof ClaimConflictError) {
      result.ok = false
      result.reason = 'already_claimed'
    } else {
      result.ok = false
      result.reason = `error: ${error.message}`
      result.error = error
    }
  } finally {
    await session.endSession()
  }

  return result
}

async function countClaimsForItem(db, itemId) {
  return db.collection('claims').countDocuments({ itemId })
}

async function run() {
  let exitCode = 0
  const fixtures = { userIds: [], itemIds: [], claimIds: [] }

  try {
    const connection = await connectToDatabase()
    const db = connection.db

    printSection('Stage 6 - Concurrency control for competing claims')
    console.log(`Connected to ${MONGODB_URI}`)

    const hello = await db.command({ hello: 1 })
    if (!hello.setName) {
      throw new Error('Concurrency transactions need the rs0 replica set configuration.')
    }
    printKeyValues({
      'Replica set': hello.setName,
      'Writable primary': hello.isWritablePrimary,
    })

    printStep(1, 'Creating one available item and two competing students')
    const reporter = await createTempUser(db, { name: 'Concurrency Reporter' })
    const studentA = await createTempUser(db, { name: 'Concurrent Student A' })
    const studentB = await createTempUser(db, { name: 'Concurrent Student B' })
    const item = await createTempItem(db, {
      reporterId: reporter._id,
      status: 'active',
      type: 'found',
      itemName: 'Temporary Concurrency Item',
    })
    fixtures.userIds.push(reporter._id, studentA._id, studentB._id)
    fixtures.itemIds.push(item._id)

    printKeyValues({
      'Item': item.itemName,
      'Item id': String(item._id),
      'Initial status': item.status,
      'Initial claims': await countClaimsForItem(db, item._id),
    })

    printStep(2, 'BUG DEMO: both requests use a stale "active" status check')
    const naiveResults = await Promise.all([
      naiveClaim(db, { itemId: item._id, claimantId: studentA._id, label: 'Student A' }),
      naiveClaim(db, { itemId: item._id, claimantId: studentB._id, label: 'Student B' }),
    ])
    printTable(naiveResults)
    const naiveClaimCount = await countClaimsForItem(db, item._id)
    printKeyValues({ 'Claims created by the naive handler': naiveClaimCount })
    console.log(
      naiveClaimCount === 2
        ? 'Race condition reproduced: the item was claimed twice because the check and the write were separate steps.'
        : 'The race did not reproduce on this run, but the check and write are still not atomic.'
    )

    // Reset the fixture so the correct implementation starts from "active".
    await db.collection('claims').deleteMany({ itemId: item._id })
    await db.collection('items').updateOne(
      { _id: item._id },
      { $set: { status: 'active', updatedAt: new Date() } }
    )
    console.log('  Fixture reset for the correct demonstration (claims deleted, item active again).')

    printStep(3, 'FIX: two simultaneous requests, each with an atomic conditional update')
    const competing = await Promise.all([
      attemptClaimWithReservation(db, {
        itemId: item._id,
        claimantId: studentA._id,
        label: 'Student A',
      }),
      attemptClaimWithReservation(db, {
        itemId: item._id,
        claimantId: studentB._id,
        label: 'Student B',
      }),
    ])

    printTable(
      competing.map((result) => ({
        racer: result.label,
        outcome: result.ok ? 'CLAIMED' : 'REJECTED',
        reason: result.reason,
        transactionAttempts: result.attempts,
        claimId: result.claimId ? String(result.claimId) : '-',
      })),
      ['racer', 'outcome', 'reason', 'transactionAttempts', 'claimId']
    )

    const winners = competing.filter((result) => result.ok)
    const losers = competing.filter((result) => !result.ok)
    const atomicClaimCount = await countClaimsForItem(db, item._id)
    const itemAfter = await db.collection('items').findOne({ _id: item._id })

    printStep(4, 'Verification')
    printKeyValues({
      'Successful requests': winners.length,
      'Rejected requests': losers.length,
      'Claims stored for the item': atomicClaimCount,
      'Item status after the race': itemAfter.status,
    })
    const exactlyOneWinner = winners.length === 1 && losers.length === 1
    const onlyOneClaim = atomicClaimCount === 1
    const itemClaimedOnce = itemAfter.status === 'claimed'
    console.log(
      exactlyOneWinner && onlyOneClaim && itemClaimedOnce
        ? 'Exactly one request reserved the item and exactly one claim exists.'
        : 'WARNING: the atomic reservation did not behave as expected.'
    )

    printStep(5, 'A third request arrives later and must also be rejected')
    const lateResult = await attemptClaimWithReservation(db, {
      itemId: item._id,
      claimantId: studentB._id,
      label: 'Late Student B',
    })
    const finalClaimCount = await countClaimsForItem(db, item._id)
    printTable([
      {
        racer: lateResult.label,
        outcome: lateResult.ok ? 'CLAIMED' : 'REJECTED',
        reason: lateResult.reason,
      },
    ])
    printKeyValues({ 'Claims stored after late request': finalClaimCount })
    console.log(
      lateResult.ok === false && finalClaimCount === 1
        ? 'Late request rejected: the item cannot be claimed twice.'
        : 'WARNING: the item was claimed more than once.'
    )

    printStep(6, 'How the database prevents the race')
    console.log(
      '  updateOne({ _id, status: "active" }, { $set: { status: "claimed" } }) is a single atomic operation.'
    )
    console.log(
      '  MongoDB matches the filter and applies the change under a document-level lock; a second update re-checks the filter after the first commits and finds status "claimed".'
    )
    console.log(
      '  Wrapping the reservation and the claim insert in one transaction means a loser writes nothing at all.'
    )
    console.log(
      '  A frontend "is this still active?" check cannot guarantee this, because two browsers can pass it at the same time.'
    )

    printStep(7, 'Cleaning up temporary documents')
    printCleanupSummary(await removeTempDocuments(db, fixtures))

    const passed =
      naiveClaimCount === 2 &&
      exactlyOneWinner &&
      onlyOneClaim &&
      itemClaimedOnce &&
      lateResult.ok === false &&
      finalClaimCount === 1

    console.log(
      passed
        ? '\nStage 6 verification passed: the naive handler double-claims, the atomic conditional update allows exactly one winner, and a late request is rejected.'
        : '\nStage 6 verification FAILED. Review the output above.'
    )
    if (!passed) {
      exitCode = 1
    }
  } catch (error) {
    console.error(`Concurrency demonstration failed: ${error.message}`)
    exitCode = 1
  } finally {
    try {
      const connection = await connectToDatabase()
      if (fixtures.userIds.length > 0 || fixtures.itemIds.length > 0) {
        await removeTempDocuments(connection.db, fixtures)
      }
    } catch (cleanupError) {
      console.error(`Cleanup failed: ${cleanupError.message}`)
      exitCode = 1
    }
    await disconnectFromDatabase()
  }

  process.exitCode = exitCode
}

if (require.main === module) {
  run()
}

module.exports = {
  attemptClaimWithReservation,
  naiveClaim,
  ClaimConflictError,
  run,
}
