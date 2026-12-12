// database/schema/verify-validators.js
// Proves that MongoDB accepts valid documents and rejects invalid ones.
// Temporary test documents are removed afterwards. Run with:
//   npm run verify:validators

const { Types } = require('mongoose')
const { connectToDatabase, disconnectFromDatabase } = require('../lib/connection')

const VALIDATION_ERROR_CODE = 121
const COLLECTION_NAMES = ['users', 'items', 'claims']

function buildTestDocuments() {
  const now = new Date()
  const userId = new Types.ObjectId()
  const itemId = new Types.ObjectId()
  const claimId = new Types.ObjectId()
  const uniqueEmail = `validator.${Date.now()}@campus.edu`

  const valid = {
    users: {
      _id: userId,
      name: 'Validator Test Student',
      email: uniqueEmail,
      passwordHash: '$2b$10$abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUV',
      role: 'student',
      createdAt: now,
      updatedAt: now,
    },
    items: {
      _id: itemId,
      itemName: 'Validator Test Item',
      description: 'Temporary item used to verify MongoDB schema validation.',
      category: 'other',
      type: 'lost',
      location: 'Test Building',
      date: now,
      status: 'active',
      reporterId: userId,
      createdAt: now,
      updatedAt: now,
    },
    claims: {
      _id: claimId,
      itemId,
      claimantId: userId,
      explanation: 'Temporary claim used to verify MongoDB schema validation.',
      status: 'pending',
      createdAt: now,
      updatedAt: now,
    },
  }

  const invalid = {
    users: {
      _id: new Types.ObjectId(),
      name: 'X',
      email: 'not-an-email',
      passwordHash: 'short',
      role: 'superadmin',
      createdAt: now,
      updatedAt: now,
    },
    items: {
      _id: new Types.ObjectId(),
      itemName: 'No',
      description: 'short',
      category: 'spaceship',
      type: 'stolen',
      location: '',
      date: 'yesterday',
      status: 'lost',
      reporterId: 'not-an-object-id',
      createdAt: now,
      updatedAt: now,
    },
    claims: {
      _id: new Types.ObjectId(),
      itemId: 'bad-item-id',
      claimantId: 'bad-user-id',
      explanation: 'short',
      status: 'waiting',
      createdAt: now,
      updatedAt: now,
    },
  }

  return { ids: { userId, itemId, claimId }, valid, invalid }
}

async function assertValidatorsInstalled(db) {
  for (const name of COLLECTION_NAMES) {
    const info = await db.listCollections({ name }).next()
    const hasValidator = info && info.options && info.options.validator

    if (!hasValidator) {
      throw new Error(`No validator on "${name}". Run "npm run validate" first.`)
    }
  }

  console.log('Validators found on users, items, and claims.')
}

async function assertValidInsert(collection, document) {
  await collection.insertOne(document)
  console.log(`  VALID ${collection.collectionName} document accepted.`)
}

async function assertInvalidRejected(collection, document) {
  try {
    await collection.insertOne(document)
  } catch (error) {
    if (error.code === VALIDATION_ERROR_CODE) {
      console.log(`  INVALID ${collection.collectionName} rejected: ${error.message}`)
      return
    }
    throw error
  }

  throw new Error(`MongoDB accepted an invalid ${collection.collectionName} document.`)
}

async function removeTestDocuments(db, ids) {
  await db.collection('claims').deleteMany({ _id: ids.claimId })
  await db.collection('items').deleteMany({ _id: ids.itemId })
  await db.collection('users').deleteMany({ _id: ids.userId })
}

async function runVerification() {
  const connection = await connectToDatabase()
  const db = connection.db
  const testData = buildTestDocuments()

  try {
    await assertValidatorsInstalled(db)

    for (const name of COLLECTION_NAMES) {
      await assertValidInsert(db.collection(name), testData.valid[name])
    }

    for (const name of COLLECTION_NAMES) {
      await assertInvalidRejected(db.collection(name), testData.invalid[name])
    }

    console.log('Validator verification passed.')
  } finally {
    await removeTestDocuments(db, testData.ids)
    console.log('Temporary test documents removed.')
  }
}

async function run() {
  try {
    await runVerification()
  } catch (error) {
    console.error(`Verification failed: ${error.message}`)
    process.exitCode = 1
  } finally {
    await disconnectFromDatabase()
  }
}

if (require.main === module) {
  run()
}

module.exports = { runVerification }
