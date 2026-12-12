// database/queries/transactions.js
// Stage 5: multi-document transactions for claim approval.
//
// Approving a claim changes two (or three) documents:
//   1. items.status   active -> claimed
//   2. claims.status  pending -> approved
//   3. every other pending claim for the item -> rejected
//
// Those changes must happen together. If the item update succeeds but the claim
// update fails (or the process stops), the database would show a claimed item
// with no approved claim. A transaction prevents that: either every write is
// committed, or none of them is.
//
// Run with:
//   npm run transactions
//
// The demonstration creates temporary documents, shows a successful commit, then
// forces a failure inside a second transaction and proves MongoDB rolled the
// writes back. All temporary documents are removed at the end.

const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')
const {
  createTempUser,
  createTempItem,
  createTempClaim,
  removeTempDocuments,
  printCleanupSummary,
} = require('../lib/fixtures')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')

// Snapshot read concern means every read inside the transaction sees one
// consistent snapshot; majority write concern means a commit is durable on the
// replica set before it is reported as successful.
const TRANSACTION_OPTIONS = {
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
}

async function assertReplicaSet(db) {
  const hello = await db.command({ hello: 1 })
  if (!hello.setName) {
    throw new Error(
      'Transactions need a replica set. Start MongoDB as replica set "rs0" (it is already configured).'
    )
  }
  return hello
}

/**
 * Approves a pending claim atomically.
 *
 * Reusable by the future claimController: it takes the claim id, performs the
 * conditional item reservation, approves the claim, and rejects competing
 * pending claims. Throwing inside withTransaction aborts every write.
 */
async function approveClaimWithTransaction(db, claimId, options = {}) {
  const { now = new Date() } = options
  const session = await db.client.startSession()
  let summary = null
  let attempts = 0

  try {
    await session.withTransaction(async () => {
      attempts += 1
      const claims = db.collection('claims')
      const items = db.collection('items')

      const claim = await claims.findOne({ _id: claimId }, { session })
      if (!claim) {
        throw new Error(`Claim ${claimId} not found`)
      }
      if (claim.status !== 'pending') {
        throw new Error(`Claim is already ${claim.status}; only pending claims can be approved`)
      }

      // Conditional reservation: the item must still be active. If another
      // approval already claimed it, modifiedCount is 0 and we abort.
      const reserved = await items.updateOne(
        { _id: claim.itemId, status: 'active' },
        { $set: { status: 'claimed', updatedAt: now } },
        { session }
      )
      if (reserved.modifiedCount !== 1) {
        throw new Error('Item is no longer active, so this claim cannot be approved')
      }

      const approved = await claims.updateOne(
        { _id: claimId, status: 'pending' },
        { $set: { status: 'approved', updatedAt: now } },
        { session }
      )
      if (approved.modifiedCount !== 1) {
        throw new Error('Claim changed while it was being approved; transaction aborted')
      }

      const competing = await claims.updateMany(
        { itemId: claim.itemId, _id: { $ne: claimId }, status: 'pending' },
        { $set: { status: 'rejected', updatedAt: now } },
        { session }
      )

      summary = {
        claimId,
        itemId: claim.itemId,
        rejectedCompetingClaims: competing.modifiedCount,
      }
    }, TRANSACTION_OPTIONS)

    return { ...summary, attempts }
  } finally {
    // Always end the session, even when the transaction aborted.
    await session.endSession()
  }
}

/**
 * Demonstrates rollback: writes inside the transaction, reads them back inside
 * the same session, then throws so withTransaction aborts. The caller compares
 * the in-transaction state with the state after the abort.
 */
async function runRollbackDemo(db, fixtures) {
  const session = await db.client.startSession()
  const evidence = { insideTransaction: null, thrownMessage: null, aborted: false }

  try {
    await session.withTransaction(async () => {
      const items = db.collection('items')
      const claims = db.collection('claims')
      const now = new Date()

      await items.updateOne(
        { _id: fixtures.rollbackItemId },
        { $set: { status: 'recovered', updatedAt: now } },
        { session }
      )
      await claims.updateOne(
        { _id: fixtures.rollbackClaimId },
        { $set: { status: 'approved', updatedAt: now } },
        { session }
      )

      // Read through the session: these writes are visible inside the
      // transaction even though they are not committed yet.
      const claimInside = await claims.findOne(
        { _id: fixtures.rollbackClaimId },
        { session }
      )
      const itemInside = await items.findOne(
        { _id: fixtures.rollbackItemId },
        { session }
      )
      evidence.insideTransaction = {
        claimStatus: claimInside.status,
        itemStatus: itemInside.status,
      }

      throw new Error('Intentional failure: aborting this transaction on purpose')
    }, TRANSACTION_OPTIONS)
  } catch (error) {
    evidence.thrownMessage = error.message
  } finally {
    await session.endSession()
  }

  // Read again OUTSIDE the session: the abort must have undone both writes.
  const claimAfter = await db
    .collection('claims')
    .findOne({ _id: fixtures.rollbackClaimId })
  const itemAfter = await db.collection('items').findOne({ _id: fixtures.rollbackItemId })

  evidence.afterAbort = {
    claimStatus: claimAfter.status,
    itemStatus: itemAfter.status,
  }
  evidence.aborted = true

  return evidence
}

async function run() {
  let exitCode = 0
  const fixtures = { userIds: [], itemIds: [], claimIds: [] }

  try {
    const connection = await connectToDatabase()
    const db = connection.db

    printSection('Stage 5 - Multi-document transactions')
    console.log(`Connected to ${MONGODB_URI}`)

    const hello = await assertReplicaSet(db)
    printKeyValues({
      'Replica set': hello.setName,
      'Writable primary': hello.isWritablePrimary,
      'Read concern': TRANSACTION_OPTIONS.readConcern.level,
      'Write concern': `w: ${TRANSACTION_OPTIONS.writeConcern.w}`,
    })

    printStep(1, 'Creating temporary student, item, and pending claim')
    const reporter = await createTempUser(db, { name: 'Transaction Reporter' })
    const claimant = await createTempUser(db, { name: 'Transaction Claimant' })
    const competingClaimant = await createTempUser(db, { name: 'Transaction Rival Claimant' })
    const item = await createTempItem(db, {
      reporterId: reporter._id,
      status: 'active',
      type: 'found',
      itemName: 'Temporary Transaction Item',
    })
    const claim = await createTempClaim(db, {
      itemId: item._id,
      claimantId: claimant._id,
      status: 'pending',
    })
    // A second student also claims the same item while it is still under review.
    const competingClaim = await createTempClaim(db, {
      itemId: item._id,
      claimantId: competingClaimant._id,
      status: 'pending',
    })
    fixtures.userIds.push(reporter._id, claimant._id, competingClaimant._id)
    fixtures.itemIds.push(item._id)
    fixtures.claimIds.push(claim._id, competingClaim._id)
    printTable([
      {
        document: 'item',
        id: String(item._id),
        status: item.status,
      },
      {
        document: 'claim',
        id: String(claim._id),
        status: claim.status,
      },
    ])

    printStep(2, 'SUCCESS: approving the claim inside a transaction (commit)')
    const approved = await approveClaimWithTransaction(db, claim._id)
    const itemAfterApproval = await db.collection('items').findOne({ _id: item._id })
    const claimAfterApproval = await db.collection('claims').findOne({ _id: claim._id })
    const competingAfterApproval = await db
      .collection('claims')
      .findOne({ _id: competingClaim._id })

    printTable([
      {
        document: 'item',
        before: 'active',
        after: itemAfterApproval.status,
      },
      {
        document: 'approved claim',
        before: 'pending',
        after: claimAfterApproval.status,
      },
      {
        document: 'competing claim',
        before: 'pending',
        after: competingAfterApproval.status,
      },
    ])
    printKeyValues({
      'Transaction attempts': approved.attempts,
      'Competing pending claims rejected': approved.rejectedCompetingClaims,
    })

    const commitOk =
      claimAfterApproval.status === 'approved' &&
      itemAfterApproval.status === 'claimed' &&
      competingAfterApproval.status === 'rejected'
    console.log(
      commitOk
        ? 'All three documents changed together: the commit was atomic.'
        : 'WARNING: the documents are inconsistent after commit.'
    )

    printStep(3, 'Guard: approving the same claim twice must fail')
    let secondApprovalError = null
    try {
      await approveClaimWithTransaction(db, claim._id)
    } catch (error) {
      secondApprovalError = error.message
    }
    console.log(`  Second approval rejected: ${secondApprovalError}`)

    printStep(4, 'ROLLBACK: a second transaction fails after writing')
    const rollbackReporter = await createTempUser(db, { name: 'Rollback Reporter' })
    const rollbackClaimant = await createTempUser(db, { name: 'Rollback Claimant' })
    const rollbackItem = await createTempItem(db, {
      reporterId: rollbackReporter._id,
      status: 'active',
      type: 'found',
      itemName: 'Temporary Rollback Item',
    })
    const rollbackClaim = await createTempClaim(db, {
      itemId: rollbackItem._id,
      claimantId: rollbackClaimant._id,
      status: 'pending',
    })
    fixtures.userIds.push(rollbackReporter._id, rollbackClaimant._id)
    fixtures.itemIds.push(rollbackItem._id)
    fixtures.claimIds.push(rollbackClaim._id)
    fixtures.rollbackItemId = rollbackItem._id
    fixtures.rollbackClaimId = rollbackClaim._id

    const rollback = await runRollbackDemo(db, fixtures)
    printTable([
      { moment: 'inside transaction (uncommitted)', claim: rollback.insideTransaction.claimStatus, item: rollback.insideTransaction.itemStatus },
      { moment: 'after abort (committed state)', claim: rollback.afterAbort.claimStatus, item: rollback.afterAbort.itemStatus },
    ], ['moment', 'claim', 'item'])
    console.log(`  Error raised inside transaction: ${rollback.thrownMessage}`)

    const rollbackOk =
      rollback.insideTransaction.claimStatus === 'approved' &&
      rollback.insideTransaction.itemStatus === 'recovered' &&
      rollback.afterAbort.claimStatus === 'pending' &&
      rollback.afterAbort.itemStatus === 'active'
    console.log(
      rollbackOk
        ? 'Rollback verified: both writes were visible inside the transaction and both disappeared after the abort.'
        : 'WARNING: rollback verification failed.'
    )

    printStep(5, 'Consistency check after rollback')
    const rollbackClaims = await db
      .collection('claims')
      .find({ itemId: rollbackItem._id })
      .project({ _id: 1, status: 1 })
      .toArray()
    printTable(
      rollbackClaims.map((entry) => ({
        claimId: String(entry._id),
        status: entry.status,
      })),
      ['claimId', 'status']
    )
    const noApprovedClaims = rollbackClaims.every((entry) => entry.status !== 'approved')
    const rollbackItemNow = await db.collection('items').findOne({ _id: rollbackItem._id })
    console.log(
      noApprovedClaims && rollbackItemNow.status === 'active'
        ? 'Database is consistent: no approved claim and the item is still active.'
        : 'WARNING: database is inconsistent after rollback.'
    )

    printStep(6, 'Sessions ended and temporary documents removed')
    printCleanupSummary(await removeTempDocuments(db, fixtures))

    const passed =
      commitOk &&
      secondApprovalError !== null &&
      rollbackOk &&
      noApprovedClaims &&
      rollbackItemNow.status === 'active'

    console.log(
      passed
        ? '\nStage 5 verification passed: commit is atomic, duplicate approval is blocked, and the forced failure rolled back both documents.'
        : '\nStage 5 verification FAILED. Review the output above.'
    )
    if (!passed) {
      exitCode = 1
    }
  } catch (error) {
    console.error(`Transaction demonstration failed: ${error.message}`)
    exitCode = 1
  } finally {
    // Best-effort clean-up even if the demo failed midway.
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
  approveClaimWithTransaction,
  runRollbackDemo,
  run,
}
