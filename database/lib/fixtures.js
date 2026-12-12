// database/lib/fixtures.js
// Creates small, clearly temporary users/items/claims for the Stage 5
// (transactions) and Stage 6 (concurrency) demonstrations, and removes exactly
// those documents afterwards.
//
// Every fixture gets a unique email and a fresh ObjectId, so clean-up can never
// touch real seed or application data. Documents are built to satisfy the
// Stage 1 $jsonSchema validators.

const { Types } = require('mongoose')
const { normalizeEmail } = require('./email')
const { printKeyValues } = require('./print')

// bcrypt-looking placeholder of 60 characters. Stage 1 only requires a hash
// string of 20-100 characters; real hashing arrives with authentication.
const PLACEHOLDER_PASSWORD_HASH = `$2b$10$${'x'.repeat(53)}`

function uniqueSuffix() {
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
}

async function createTempUser(db, options = {}) {
  const suffix = uniqueSuffix()
  const now = new Date()
  const user = {
    _id: new Types.ObjectId(),
    name: options.name || `Temp User ${suffix}`,
    email: normalizeEmail(`temp.${suffix}@refound.test`),
    passwordHash: PLACEHOLDER_PASSWORD_HASH,
    role: options.role || 'student',
    createdAt: now,
    updatedAt: now,
  }

  await db.collection('users').insertOne(user)
  return user
}

async function createTempItem(db, options = {}) {
  const suffix = uniqueSuffix()
  const now = new Date()
  const item = {
    _id: new Types.ObjectId(),
    itemName: options.itemName || `Temporary Test Item ${suffix}`,
    description:
      options.description ||
      'Temporary item created by a database demonstration and deleted afterwards.',
    category: options.category || 'other',
    type: options.type || 'found',
    location: options.location || 'Test Laboratory',
    date: options.date || now,
    status: options.status || 'active',
    reporterId: options.reporterId,
    createdAt: now,
    updatedAt: now,
  }

  if (!item.reporterId) {
    throw new Error('createTempItem requires a reporterId')
  }

  await db.collection('items').insertOne(item)
  return item
}

async function createTempClaim(db, options = {}) {
  const suffix = uniqueSuffix()
  const now = new Date()
  const claim = {
    _id: new Types.ObjectId(),
    itemId: options.itemId,
    claimantId: options.claimantId,
    explanation:
      options.explanation ||
      `Temporary claim ${suffix} created for a database demonstration and deleted afterwards.`,
    status: options.status || 'pending',
    createdAt: now,
    updatedAt: now,
  }

  if (!claim.itemId || !claim.claimantId) {
    throw new Error('createTempClaim requires itemId and claimantId')
  }

  await db.collection('claims').insertOne(claim)
  return claim
}

// Deletes only documents belonging to the supplied fixtures. Claims are removed
// first (they reference items and users), then items, then users.
async function removeTempDocuments(db, fixtures = {}) {
  const userIds = fixtures.userIds || []
  const itemIds = fixtures.itemIds || []
  const claimIds = fixtures.claimIds || []

  let removedClaims = 0
  let removedItems = 0
  let removedUsers = 0

  if (claimIds.length > 0) {
    const result = await db
      .collection('claims')
      .deleteMany({ _id: { $in: claimIds } })
    removedClaims += result.deletedCount
  }

  // Claims created dynamically by a demo are still tied to the temporary item
  // or temporary claimant, so catch them by reference as well.
  if (itemIds.length > 0) {
    const result = await db
      .collection('claims')
      .deleteMany({ itemId: { $in: itemIds } })
    removedClaims += result.deletedCount
  }

  if (userIds.length > 0) {
    const result = await db
      .collection('claims')
      .deleteMany({ claimantId: { $in: userIds } })
    removedClaims += result.deletedCount
  }

  if (itemIds.length > 0) {
    const result = await db
      .collection('items')
      .deleteMany({ _id: { $in: itemIds } })
    removedItems += result.deletedCount
  }

  if (userIds.length > 0) {
    const result = await db
      .collection('users')
      .deleteMany({ _id: { $in: userIds } })
    removedUsers += result.deletedCount
  }

  return { removedClaims, removedItems, removedUsers }
}

function printCleanupSummary(result) {
  printKeyValues({
    'Temporary claims removed': result.removedClaims,
    'Temporary items removed': result.removedItems,
    'Temporary users removed': result.removedUsers,
  })
}

module.exports = {
  PLACEHOLDER_PASSWORD_HASH,
  createTempUser,
  createTempItem,
  createTempClaim,
  removeTempDocuments,
  printCleanupSummary,
}
