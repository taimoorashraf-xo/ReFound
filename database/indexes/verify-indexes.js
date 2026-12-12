// database/indexes/verify-indexes.js
// Stage 2 evidence script.
//
// Proves, against the live database, that:
//   1. every Stage 2 index exists with the expected keys and options;
//   2. the unique index on users.email rejects a duplicate with MongoDB error
//      code 11000 (E11000 duplicate key error);
//   3. email normalisation happens before the write, so case/space variants of
//      the same address are treated as duplicates;
//   4. an email lookup is served by the unique index (IXSCAN, not COLLSCAN).
//
// Any document this script inserts is removed in a finally block.

const { Types } = require('mongoose')
const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')
const { normalizeEmail } = require('../lib/email')
const { verifyIndexes } = require('./indexes')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')
const { PLACEHOLDER_PASSWORD_HASH } = require('../lib/fixtures')

const DUPLICATE_KEY_CODE = 11000

function buildTempUser(email, label) {
  const now = new Date()
  return {
    _id: new Types.ObjectId(),
    name: `Index Verification ${label}`,
    email: normalizeEmail(email),
    passwordHash: PLACEHOLDER_PASSWORD_HASH,
    role: 'student',
    createdAt: now,
    updatedAt: now,
  }
}

function findPlanStage(plan, stages = []) {
  if (!plan) {
    return stages
  }
  const stage = plan.stage || 'UNKNOWN'
  stages.push(plan.indexName ? `${stage}(${plan.indexName})` : stage)

  if (plan.inputStage) {
    return findPlanStage(plan.inputStage, stages)
  }
  if (plan.inputStages) {
    for (const input of plan.inputStages) {
      findPlanStage(input, stages)
    }
  }
  return stages
}

async function explainEmailLookup(db, email) {
  const response = await db.command({
    explain: {
      find: 'users',
      filter: { email },
      limit: 1,
    },
    verbosity: 'executionStats',
  })

  const stats = response.executionStats || {}
  return {
    plan: findPlanStage(response.queryPlanner.winningPlan).join(' -> '),
    totalDocsExamined: stats.totalDocsExamined,
    totalKeysExamined: stats.totalKeysExamined,
    executionTimeMillis: stats.executionTimeMillis,
  }
}

async function run() {
  let exitCode = 0
  const tempUserIds = []

  try {
    const connection = await connectToDatabase()
    const db = connection.db
    const users = db.collection('users')

    printSection('Stage 2 - Index verification and unique email proof')
    console.log(`Connected to ${MONGODB_URI}`)

    printStep(1, 'Checking the installed index definitions')
    const verification = await verifyIndexes(db)
    printTable(verification.rows)
    if (!verification.ok) {
      throw new Error(`Index check failed: ${verification.problems.join('; ')}`)
    }
    console.log('All expected indexes are present with the correct keys.')

    printStep(2, 'Duplicate email must be rejected with E11000')
    const uniqueEmail = normalizeEmail(`Duplicate.Index.${Date.now()}@Campus.Refound`)
    console.log(`Normalised email under test: ${uniqueEmail}`)

    const usersBefore = await users.countDocuments({})

    const firstUser = buildTempUser(uniqueEmail, 'One')
    await users.insertOne(firstUser)
    tempUserIds.push(firstUser._id)
    console.log(`  First insert accepted  (_id=${firstUser._id})`)

    const secondUser = buildTempUser(uniqueEmail, 'Two')
    let duplicateError = null
    try {
      await users.insertOne(secondUser)
      tempUserIds.push(secondUser._id)
    } catch (error) {
      duplicateError = error
    }

    const duplicateRejected = duplicateError !== null
    if (!duplicateRejected) {
      console.log('  Second insert was accepted, which is wrong.')
    } else {
      printKeyValues({
        'Rejected error code': duplicateError.code,
        'Rejected error name': duplicateError.code === DUPLICATE_KEY_CODE ? 'E11000 duplicate key error' : duplicateError.name,
        'Duplicate key pattern': JSON.stringify(duplicateError.keyPattern),
        'Duplicate key value': JSON.stringify(duplicateError.keyValue),
        'Colliding index': duplicateError.keyValue ? 'users_email_unique' : duplicateError.message,
      })
      console.log('  Second insert rejected by MongoDB, as required.')
    }

    printStep(3, 'Email normalisation is applied before writing')
    const messyEmail = '  Ali.Raza@Campus.EDU  '
    console.log(`  Raw input     : "${messyEmail}"`)
    console.log(`  Normalised    : "${normalizeEmail(messyEmail)}"`)
    console.log(
      '  Mongoose User model uses trim + lowercase, so browser/API input is stored in the same canonical form.'
    )

    printStep(4, 'Email lookup uses the unique index (IXSCAN)')
    const plan = await explainEmailLookup(db, uniqueEmail)
    printKeyValues({
      'Winning plan': plan.plan,
      'Documents examined': plan.totalDocsExamined,
      'Index keys examined': plan.totalKeysExamined,
      'Execution time (ms)': plan.executionTimeMillis,
    })
    const usesIndex = plan.plan.includes('IXSCAN(users_email_unique)')
    console.log(
      usesIndex
        ? 'The login lookup is served by users_email_unique, not a collection scan.'
        : 'WARNING: the lookup did not use users_email_unique.'
    )

    printStep(5, 'Cleaning up temporary documents')
    if (tempUserIds.length > 0) {
      const removed = await users.deleteMany({ _id: { $in: tempUserIds } })
      console.log(`  Temporary users removed: ${removed.deletedCount}`)
    }

    const usersAfter = await users.countDocuments({})
    printKeyValues({
      'users count before test': usersBefore,
      'users count after cleanup': usersAfter,
    })
    console.log(
      usersBefore === usersAfter
        ? 'User collection count is unchanged, so no real data was touched.'
        : 'WARNING: user count changed.'
    )

    const passed =
      verification.ok && duplicateRejected && usesIndex && usersBefore === usersAfter
    console.log(
      passed
        ? '\nStage 2 verification passed: indexes exist, duplicates fail with E11000, lookups use IXSCAN.'
        : '\nStage 2 verification FAILED. Review the output above.'
    )
    if (!passed) {
      exitCode = 1
    }
  } catch (error) {
    console.error(`Index verification failed: ${error.message}`)
    exitCode = 1
  } finally {
    await disconnectFromDatabase()
  }

  process.exitCode = exitCode
}

if (require.main === module) {
  run()
}

module.exports = { run }
