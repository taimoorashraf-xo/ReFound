// database/seed/seed.js
// Stage 8: generate a realistic ReFound dataset for pagination, projection,
// explain, and aggregation demonstrations.
//
// Run with:
//   npm run seed                     (10,000 items)
//   npm run seed -- --items=25000    (custom item count)
//
// Safety and idempotency
//   - Nothing is ever deleted. The script only upserts documents whose _id is
//     derived deterministically from a seed namespace and an index, so running
//     it twice updates the same 10,000 documents instead of duplicating them.
//   - Existing application data (any _id outside this namespace) is untouched.
//   - Users are created before items, and items before claims, so every
//     reference points at a document that exists.
//   - Every generated document satisfies the Stage 1 $jsonSchema validators.

const crypto = require('crypto')
const { Types } = require('mongoose')
const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')
const { normalizeEmail } = require('../lib/email')
const { COLLECTION_VALIDATORS, SCHEMA_ENUMS } = require('../schema/validators')
const { ITEM_CATEGORIES } = require('../lib/item-queries')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')

const TARGET_DOCUMENT_COUNT = 10000
const SEED_USER_COUNT = 60
const ADMIN_EVERY = 15
const BATCH_SIZE = 500
const SEED_NAMESPACE = 'refound-seed-v1'
const PLACEHOLDER_PASSWORD_HASH = `$2b$10$${'x'.repeat(53)}`

const DAY_MS = 24 * 60 * 60 * 1000

const FIRST_NAMES = [
  'Ayesha', 'Bilal', 'Fatima', 'Hamza', 'Hira', 'Imran', 'Kiran', 'Maham',
  'Noman', 'Rabia', 'Saad', 'Sana', 'Talha', 'Uzma', 'Waleed', 'Zainab',
  'Adeel', 'Bushra', 'Danish', 'Eman', 'Faizan', 'Ghazal', 'Hassan', 'Iqra',
]
const LAST_NAMES = ['Khan', 'Ahmed', 'Malik', 'Sheikh', 'Raza', 'Qureshi', 'Butt', 'Chaudhry']

// Locations are real campus places, which keeps the listing filters meaningful.
const CAMPUS_LOCATIONS = [
  'Main Library', 'Central Cafeteria', 'Computer Science Block',
  'Engineering Block', 'Student Center', 'Sports Complex', 'Hostel Block A',
  'Hostel Block B', 'Admin Block', 'Parking Lot', 'Auditorium', 'Bus Stop',
]

const COLORS = ['Black', 'Blue', 'Silver', 'White', 'Red', 'Green', 'Grey', 'Brown']

const ITEM_BASES = {
  electronics: [
    'Laptop', 'Smartphone', 'Tablet', 'Power Bank', 'Wireless Earbuds',
    'Laptop Charger', 'USB Flash Drive', 'Smartwatch', 'Graphics Calculator',
  ],
  documents: [
    'Student ID Card', 'Academic Transcript', 'Lab Manual', 'Exam Roll Slip',
    'Library Card', 'Passport Copy', 'Course Registration Form', 'Notebook',
  ],
  keys: ['Hostel Room Key', 'Bicycle Key', 'Car Key', 'Locker Key', 'Key Bundle'],
  bags: ['Backpack', 'Laptop Bag', 'Gym Bag', 'Shoulder Bag', 'Shopping Bag'],
  other: [
    'Water Bottle', 'Scientific Calculator', 'Spectacles', 'Jacket', 'Umbrella',
    'Sports Kit', 'ID Lanyard', 'Charging Cable',
  ],
}

const DESCRIPTION_NOTES = [
  'The owner can describe the contents in detail.',
  'It has a small sticker with the owner initials.',
  'Please hand it in at the campus lost and found desk.',
  'The item was handed to the department office for safekeeping.',
  'Contact the reporter through the ReFound claim form.',
  'A reward is offered for its safe return.',
]

const CLAIM_REASONS = [
  'the serial number matches my purchase receipt',
  'my name is written on the inside cover',
  'it contains my hostel room key and student card',
  'I can describe the scratch marks and stickers on it',
  'the lock screen photo and wallpaper are mine',
  'my registration number is printed on the back',
]

// ---------------------------------------------------------------------------
// Deterministic helpers
// ---------------------------------------------------------------------------

// Small deterministic PRNG (mulberry32). A fixed seed means every run produces
// the same categories, names, and locations, which makes explain() numbers
// comparable between runs.
function createRandom(seed) {
  let state = seed >>> 0
  return function random() {
    state |= 0
    state = (state + 0x6d2b79f5) | 0
    let value = Math.imul(state ^ (state >>> 15), 1 | state)
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

function randomInt(random, min, max) {
  return min + Math.floor(random() * (max - min + 1))
}

function pick(random, list) {
  return list[Math.floor(random() * list.length)]
}

// ObjectIds derived from a hash are stable across runs: seed item #42 always
// gets the same _id, which is what makes the upsert idempotent.
function seedObjectId(kind, index) {
  const hash = crypto
    .createHash('sha1')
    .update(`${SEED_NAMESPACE}:${kind}:${index}`)
    .digest('hex')
  return new Types.ObjectId(hash.slice(0, 24))
}

function startOfUtcDay(date) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

// ---------------------------------------------------------------------------
// Dataset generation
// ---------------------------------------------------------------------------

function buildUsers(anchor, random) {
  const users = []

  for (let index = 0; index < SEED_USER_COUNT; index += 1) {
    const role = index % ADMIN_EVERY === 0 ? 'admin' : 'student'
    const firstName = FIRST_NAMES[index % FIRST_NAMES.length]
    const lastName = LAST_NAMES[Math.floor(index / FIRST_NAMES.length) % LAST_NAMES.length]
    const createdAt = new Date(anchor.getTime() - (500 - index * 3) * DAY_MS)
    const updatedAt = new Date(createdAt.getTime() + randomInt(random, 0, 30) * DAY_MS)

    users.push({
      _id: seedObjectId('user', index),
      name: `${firstName} ${lastName}`,
      email: normalizeEmail(
        `seed.${role}.${String(index + 1).padStart(3, '0')}@campus.refound`
      ),
      passwordHash: PLACEHOLDER_PASSWORD_HASH,
      role,
      createdAt,
      updatedAt,
    })
  }

  return users
}

function buildItem(index, anchor, random, reporters) {
  const category = pick(random, ITEM_CATEGORIES)
  const base = pick(random, ITEM_BASES[category])
  const itemName = random() < 0.6 ? `${pick(random, COLORS)} ${base}` : base
  const location = pick(random, CAMPUS_LOCATIONS)
  const type = random() < 0.5 ? 'lost' : 'found'

  // `claimed` only makes sense for a found item that an owner has claimed.
  let status
  const statusRoll = random()
  if (type === 'lost') {
    status = statusRoll < 0.7 ? 'active' : 'recovered'
  } else if (statusRoll < 0.55) {
    status = 'active'
  } else if (statusRoll < 0.85) {
    status = 'claimed'
  } else {
    status = 'recovered'
  }

  // Keep every generated date in the past: the most recent report is ten days
  // before the run date, so createdAt/updatedAt can never land in the future.
  const latestEvent = anchor.getTime() - 10 * DAY_MS
  const eventTime = latestEvent - randomInt(random, 0, 230 * DAY_MS)
  const date = new Date(eventTime)
  const createdAt = new Date(eventTime + randomInt(random, 5, 300) * 60 * 1000)
  const updatedAt = new Date(createdAt.getTime() + randomInt(random, 0, 72) * 60 * 60 * 1000)

  const description =
    `${itemName} reported ${type} near ${location}. ${pick(random, DESCRIPTION_NOTES)} ` +
    `Reference RC-${String(index + 1).padStart(5, '0')}.`

  const item = {
    _id: seedObjectId('item', index),
    itemName,
    description,
    category,
    type,
    location,
    date,
    status,
    reporterId: pick(random, reporters)._id,
    createdAt,
    updatedAt,
  }

  if (random() < 0.25) {
    item.imageUrl = `https://images.refound.local/items/${item._id}.jpg`
  }

  return item
}

function buildClaim(index, random, item, claimants, status) {
  const claimant = pick(random, claimants)
  const createdAt = new Date(item.createdAt.getTime() + randomInt(random, 1, 48) * 60 * 60 * 1000)
  const updatedAt = new Date(
    createdAt.getTime() + randomInt(random, status === 'pending' ? 0 : 6, status === 'pending' ? 2 : 72) * 60 * 60 * 1000
  )

  return {
    _id: seedObjectId('claim', index),
    itemId: item._id,
    claimantId: claimant._id,
    explanation: `I believe this ${item.itemName.toLowerCase()} belongs to me because ${pick(
      random,
      CLAIM_REASONS
    )}.`,
    status,
    createdAt,
    updatedAt,
  }
}

function buildDataset(anchor, itemCount) {
  const random = createRandom(20260712)

  const users = buildUsers(anchor, random)
  const students = users.filter((user) => user.role === 'student')
  const admins = users.filter((user) => user.role === 'admin')

  const items = []
  for (let index = 0; index < itemCount; index += 1) {
    items.push(buildItem(index, anchor, random, students))
  }

  // Claims are generated only for found items: a lost-item report is written by
  // its owner, while a found item can be claimed by somebody else.
  const claims = []
  for (const item of items) {
    if (item.type !== 'found') {
      continue
    }

    const otherStudents = (reporterId) => students.filter((student) => !student._id.equals(reporterId))
    const claimants = otherStudents(item.reporterId)
    const roll = random()

    if (item.status === 'claimed') {
      claims.push(buildClaim(claims.length, random, item, claimants, 'approved'))
      if (roll < 0.4) {
        claims.push(buildClaim(claims.length, random, item, claimants, 'pending'))
      }
    } else if (item.status === 'recovered') {
      claims.push(buildClaim(claims.length, random, item, claimants, 'approved'))
      if (roll < 0.3) {
        claims.push(buildClaim(claims.length, random, item, claimants, 'rejected'))
      }
    } else if (roll < 0.15) {
      claims.push(buildClaim(claims.length, random, item, claimants, 'pending'))
    } else if (roll < 0.2) {
      claims.push(buildClaim(claims.length, random, item, claimants, 'rejected'))
    }
  }

  // An approval is a modification of the item, so the item must not appear to
  // have been updated before the claim that changed it.
  const itemsById = new Map(items.map((item) => [String(item._id), item]))
  for (const claim of claims) {
    const item = itemsById.get(String(claim.itemId))
    if (item && claim.updatedAt > item.updatedAt) {
      item.updatedAt = claim.updatedAt
    }
  }

  return { users, students, admins, items, claims }
}

// ---------------------------------------------------------------------------
// Bulk upsert
// ---------------------------------------------------------------------------

async function upsertInBatches(collection, documents) {
  let upserted = 0
  let modified = 0
  let matched = 0

  for (let start = 0; start < documents.length; start += BATCH_SIZE) {
    const batch = documents.slice(start, start + BATCH_SIZE)
    const operations = batch.map((document) => ({
      replaceOne: {
        filter: { _id: document._id },
        replacement: document,
        upsert: true,
      },
    }))

    const result = await collection.bulkWrite(operations, { ordered: false })
    upserted += result.upsertedCount
    modified += result.modifiedCount
    matched += result.matchedCount
  }

  return { upserted, modified, matched }
}

async function seedDatabase(options = {}) {
  const itemCount = Number(options.itemCount) || TARGET_DOCUMENT_COUNT
  const anchor = startOfUtcDay(options.now || new Date())
  const connection = await connectToDatabase()
  const db = connection.db

  const countsBefore = {
    users: await db.collection('users').countDocuments({}),
    items: await db.collection('items').countDocuments({}),
    claims: await db.collection('claims').countDocuments({}),
  }

  const dataset = buildDataset(anchor, itemCount)
  const startedAt = Date.now()

  // Users first (items reference reporters), then items, then claims.
  const userResult = await upsertInBatches(db.collection('users'), dataset.users)
  const itemResult = await upsertInBatches(db.collection('items'), dataset.items)
  const claimResult = await upsertInBatches(db.collection('claims'), dataset.claims)

  const countsAfter = {
    users: await db.collection('users').countDocuments({}),
    items: await db.collection('items').countDocuments({}),
    claims: await db.collection('claims').countDocuments({}),
  }

  const roleCounts = await db
    .collection('users')
    .aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }, { $sort: { _id: 1 } }])
    .toArray()

  return {
    database: MONGODB_URI,
    itemCount,
    countsBefore,
    countsAfter,
    roleCounts,
    dataset,
    upsert: {
      users: userResult,
      items: itemResult,
      claims: claimResult,
    },
    durationMs: Date.now() - startedAt,
  }
}

async function run() {
  const itemArg = process.argv.find((argument) => argument.startsWith('--items='))
  const itemCount =
    (itemArg && Number(itemArg.split('=')[1])) ||
    Number(process.env.SEED_ITEM_COUNT) ||
    TARGET_DOCUMENT_COUNT

  if (!Number.isInteger(itemCount) || itemCount < 1) {
    console.error('Invalid item count. Use --items=10000')
    process.exitCode = 1
    return
  }

  try {
    printSection('Stage 8 - Seeding the ReFound dataset')
    console.log(`Connected to ${MONGODB_URI}`)
    console.log(
      `Target: ${itemCount.toLocaleString('en-US')} items, ${SEED_USER_COUNT} users, claims for found items.`
    )

    const summary = await seedDatabase({ itemCount })

    printStep(1, 'Bulk upsert results')
    printTable(
      [
        { collection: 'users', ...summary.upsert.users },
        { collection: 'items', ...summary.upsert.items },
        { collection: 'claims', ...summary.upsert.claims },
      ],
      ['collection', 'upserted', 'matched', 'modified']
    )

    printStep(2, 'Collection counts before and after')
    printTable(
      ['users', 'items', 'claims'].map((name) => ({
        collection: name,
        before: summary.countsBefore[name],
        after: summary.countsAfter[name],
        added: summary.countsAfter[name] - summary.countsBefore[name],
      }))
    )

    printStep(3, 'Users by role (must match the users.role validator enum)')
    printTable(
      summary.roleCounts.map((row) => ({ role: row._id, count: row.count })),
      ['role', 'count']
    )
    console.log(
      `Validator role enum: ${COLLECTION_VALIDATORS.users.$jsonSchema.properties.role.enum.join(', ')}`
    )
    console.log(`Validator item categories: ${SCHEMA_ENUMS.itemCategories.join(', ')}`)

    printStep(4, 'Sample of the generated listings (newest first)')
    const sample = await getSampleItems(3)
    printTable(sample)

    printStep(5, 'Result')
    printKeyValues({
      'Documents written in this run': summary.upsert.items.upserted + summary.upsert.users.upserted + summary.upsert.claims.upserted,
      'Total items in collection': summary.countsAfter.items,
      'Total claims in collection': summary.countsAfter.claims,
      'Run duration (ms)': summary.durationMs,
    })
    console.log(
      '\nRun "npm run seed" again to confirm idempotency: the same 10,000 item _ids are replaced, never duplicated.'
    )
  } catch (error) {
    console.error(`Seeding failed: ${error.message}`)
    process.exitCode = 1
  } finally {
    await disconnectFromDatabase()
  }
}

async function getSampleItems(limit) {
  const connection = await connectToDatabase()
  const rows = await connection.db
    .collection('items')
    .find({}, { projection: { itemName: 1, category: 1, type: 1, location: 1, date: 1, status: 1 } })
    .sort({ date: -1 })
    .limit(limit)
    .toArray()

  return rows.map((row) => ({
    itemName: row.itemName,
    category: row.category,
    type: row.type,
    location: row.location,
    date: row.date,
    status: row.status,
  }))
}

if (require.main === module) {
  run()
}

module.exports = { seedDatabase, buildDataset, TARGET_DOCUMENT_COUNT, SEED_NAMESPACE }
