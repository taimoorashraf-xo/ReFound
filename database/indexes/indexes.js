// database/indexes/indexes.js
// Stage 2: indexes for the three ReFound collections.
//
// Run with:
//   npm run indexes            (install, then verify)
//   node indexes/indexes.js    (same thing)
//
// The installer is idempotent: MongoDB's createIndex() returns the existing
// index when the name, key pattern, and options already match, so running this
// script twice changes nothing. Index names are explicit (never auto-generated)
// so the explain output and this file always refer to the same names.
//
// Index choices are driven by the queries the future application will run:
//
//   users
//     users_email_unique        login / registration lookup, duplicate rejection
//
//   items
//     items_reporter_id         "My Reports" on the student dashboard
//     items_listing_filter_sort browse listings filtered by type + category +
//                               status and sorted newest-first
//
//   claims
//     claims_item_id            all claims belonging to one item
//     claims_claimant_status    "My Claims" filtered by status, newest-first
//
// Field order inside a compound index matters: equality filters come first,
// then the field used for sorting. For the listing index that order is
// type + category + status (all matched exactly) and date (sorted descending).

const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')

const INDEX_SPECS = [
  {
    collection: 'users',
    name: 'users_email_unique',
    keys: { email: 1 },
    options: { unique: true },
    purpose:
      'One account per normalised email. Rejects duplicate registration with E11000.',
  },
  {
    collection: 'items',
    name: 'items_reporter_id',
    keys: { reporterId: 1 },
    options: {},
    purpose: 'Student "My Reports" lookup by reporterId.',
  },
  {
    collection: 'items',
    name: 'items_listing_filter_sort',
    keys: { type: 1, category: 1, status: 1, date: -1 },
    options: {},
    purpose:
      'Browse listings: equality on type/category/status plus newest-first sort on date.',
  },
  {
    collection: 'claims',
    name: 'claims_item_id',
    keys: { itemId: 1 },
    options: {},
    purpose: 'Fetch every claim for one item (details page, admin review).',
  },
  {
    collection: 'claims',
    name: 'claims_claimant_status',
    keys: { claimantId: 1, status: 1, createdAt: -1 },
    options: {},
    purpose: 'Student "My Claims", optionally filtered by status, newest-first.',
  },
]

function keySignature(keys) {
  return Object.entries(keys)
    .map(([field, direction]) => `${field}:${direction}`)
    .join(', ')
}

async function collectionExists(db, name) {
  return db.listCollections({ name }, { nameOnly: true }).hasNext()
}

// `indexes()` throws NamespaceNotFound on a missing collection. We check first
// so an index is never created on a collection that has no validators yet.
async function getExistingIndexes(db, collectionName) {
  if (!(await collectionExists(db, collectionName))) {
    throw new Error(
      `Collection "${collectionName}" does not exist. Run "npm run validate" first so validators are installed.`
    )
  }
  return db.collection(collectionName).indexes()
}

function matchesSpec(existing, spec) {
  return (
    keySignature(existing.key) === keySignature(spec.keys) &&
    Boolean(existing.unique) === Boolean((spec.options || {}).unique)
  )
}
async function installIndex(db, spec) {
  const existing = await getExistingIndexes(db, spec.collection)
  const sameName = existing.find((index) => index.name === spec.name)

  if (sameName) {
    if (!matchesSpec(sameName, spec)) {
      throw new Error(
        `Index "${spec.name}" exists with a different definition (${keySignature(
          sameName.key
        )}). Inspect it with getIndexes() before changing it.`
      )
    }
    return 'already exists'
  }

  await db.collection(spec.collection).createIndex(spec.keys, {
    ...spec.options,
    name: spec.name,
  })
  return 'created'
}

async function createIndexes(db) {
  const results = []

  for (const spec of INDEX_SPECS) {
    const status = await installIndex(db, spec)
    results.push({ spec, status })
  }

  return results
}

async function verifyIndexes(db) {
  const problems = []
  const expectedNames = new Set(INDEX_SPECS.map((spec) => spec.name))
  const rows = []

  for (const spec of INDEX_SPECS) {
    const existing = await getExistingIndexes(db, spec.collection)
    const index = existing.find((entry) => entry.name === spec.name)
    let status = 'OK'

    if (!index) {
      status = 'MISSING'
      problems.push(`Missing index "${spec.name}" on ${spec.collection}`)
    } else if (!matchesSpec(index, spec)) {
      status = 'WRONG DEFINITION'
      problems.push(
        `Index "${spec.name}" should be {${keySignature(
          spec.keys
        )}} unique=${Boolean(spec.options.unique)}, found {${keySignature(
          index.key
        )}} unique=${Boolean(index.unique)}`
      )
    }

    rows.push({
      collection: spec.collection,
      index: spec.name,
      keys: keySignature(spec.keys),
      unique: Boolean(spec.options.unique),
      status,
    })
  }

  // Redundant or accidental indexes are reported, not deleted: dropping an
  // index is a destructive action that must be a deliberate human decision.
  const extras = []
  for (const collectionName of new Set(INDEX_SPECS.map((spec) => spec.collection))) {
    const existing = await getExistingIndexes(db, collectionName)
    for (const index of existing) {
      if (index.name === '_id_' || expectedNames.has(index.name)) {
        continue
      }
      extras.push({
        collection: collectionName,
        index: index.name,
        keys: keySignature(index.key),
      })
    }
  }

  return { ok: problems.length === 0, problems, rows, extras }
}

async function run() {
  let exitCode = 0

  try {
    const connection = await connectToDatabase()
    const db = connection.db

    printSection('Stage 2 - ReFound indexes')
    console.log(`Connected to ${MONGODB_URI}`)

    printStep(1, 'Installing indexes (safe to run repeatedly)')
    const results = await createIndexes(db)
    for (const { spec, status } of results) {
      if (status === 'created') {
        console.log(`  CREATED      ${spec.collection}.${spec.name}`)
      } else {
        console.log(`  UNCHANGED    ${spec.collection}.${spec.name} (${status})`)
      }
    }

    printStep(2, 'Verifying every expected index exists with the right definition')
    const verification = await verifyIndexes(db)
    printTable(verification.rows)

    if (verification.extras.length > 0) {
      printStep(2.5, 'Indexes not managed by this script (review for redundancy)')
      printTable(
        verification.extras.map((entry) => ({
          collection: entry.collection,
          index: entry.index,
          keys: entry.keys,
        }))
      )
    }

    printStep(3, 'Actual getIndexes() output')
    for (const collectionName of ['users', 'items', 'claims']) {
      const indexes = await db.collection(collectionName).indexes()
      console.log(`\n${collectionName}:`)
      printTable(
        indexes.map((index) => ({
          name: index.name,
          keys: keySignature(index.key),
          unique: Boolean(index.unique),
        }))
      )
    }

    printStep(4, 'Result')
    printKeyValues({
      'Expected indexes': INDEX_SPECS.length,
      'Verification problems': verification.problems.length,
      'Unmanaged indexes': verification.extras.length,
    })

    if (verification.problems.length > 0) {
      console.error('\nIndex verification FAILED:')
      for (const problem of verification.problems) {
        console.error(`  - ${problem}`)
      }
      exitCode = 1
    } else {
      console.log('\nAll Stage 2 indexes verified successfully.')
    }
  } catch (error) {
    console.error(`Index installation failed: ${error.message}`)
    exitCode = 1
  } finally {
    await disconnectFromDatabase()
  }

  process.exitCode = exitCode
}

if (require.main === module) {
  run()
}

module.exports = {
  INDEX_SPECS,
  keySignature,
  createIndexes,
  verifyIndexes,
}
