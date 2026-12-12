// database/schema/validators.js
// Installs MongoDB $jsonSchema validators on the users, items, and claims
// collections. MongoDB enforces these rules even when documents are inserted
// outside of Mongoose. Run with: npm run validate

const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')

const EMAIL_PATTERN = '^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$'
const VALIDATION_OPTIONS = {
  validationLevel: 'strict',
  validationAction: 'error',
}

const userValidator = {
  $jsonSchema: {
    bsonType: 'object',
    required: ['_id', 'name', 'email', 'passwordHash', 'role', 'createdAt', 'updatedAt'],
    additionalProperties: false,
    properties: {
      _id: { bsonType: 'objectId' },
      name: { bsonType: 'string', minLength: 2, maxLength: 100 },
      email: { bsonType: 'string', pattern: EMAIL_PATTERN, maxLength: 254 },
      passwordHash: { bsonType: 'string', minLength: 20, maxLength: 100 },
      role: { enum: ['student', 'admin'] },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
}

const itemValidator = {
  $jsonSchema: {
    bsonType: 'object',
    required: [
      '_id', 'itemName', 'description', 'category', 'type',
      'location', 'date', 'status', 'reporterId', 'createdAt', 'updatedAt',
    ],
    additionalProperties: false,
    properties: {
      _id: { bsonType: 'objectId' },
      itemName: { bsonType: 'string', minLength: 3, maxLength: 120 },
      description: { bsonType: 'string', minLength: 10, maxLength: 1000 },
      category: { enum: ['electronics', 'documents', 'keys', 'bags', 'other'] },
      type: { enum: ['lost', 'found'] },
      location: { bsonType: 'string', minLength: 2, maxLength: 120 },
      date: { bsonType: 'date' },
      status: { enum: ['active', 'claimed', 'recovered'] },
      reporterId: { bsonType: 'objectId' },
      imageUrl: { bsonType: 'string', maxLength: 500 },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
}

const claimValidator = {
  $jsonSchema: {
    bsonType: 'object',
    required: [
      '_id', 'itemId', 'claimantId', 'explanation',
      'status', 'createdAt', 'updatedAt',
    ],
    additionalProperties: false,
    properties: {
      _id: { bsonType: 'objectId' },
      itemId: { bsonType: 'objectId' },
      claimantId: { bsonType: 'objectId' },
      explanation: { bsonType: 'string', minLength: 10, maxLength: 1000 },
      status: { enum: ['pending', 'approved', 'rejected'] },
      createdAt: { bsonType: 'date' },
      updatedAt: { bsonType: 'date' },
    },
  },
}

const COLLECTION_VALIDATORS = {
  users: userValidator,
  items: itemValidator,
  claims: claimValidator,
}

// The same enum lists that MongoDB enforces. Seed scripts and query builders
// import these instead of hard-coding a second copy, so generated data can
// never drift away from the installed validators.
const SCHEMA_ENUMS = {
  userRoles: userValidator.$jsonSchema.properties.role.enum,
  itemCategories: itemValidator.$jsonSchema.properties.category.enum,
  itemTypes: itemValidator.$jsonSchema.properties.type.enum,
  itemStatuses: itemValidator.$jsonSchema.properties.status.enum,
  claimStatuses: claimValidator.$jsonSchema.properties.status.enum,
}

async function installValidator(db, name, validator) {
  const exists = await db.listCollections({ name }, { nameOnly: true }).hasNext()
  const options = { validator, ...VALIDATION_OPTIONS }

  if (exists) {
    await db.command({ collMod: name, ...options })
  } else {
    await db.createCollection(name, options)
  }
}

async function applyValidators() {
  const connection = await connectToDatabase()
  const db = connection.db

  console.log(`Connected to ${MONGODB_URI}`)

  for (const [name, validator] of Object.entries(COLLECTION_VALIDATORS)) {
    await installValidator(db, name, validator)
    console.log(`Validator installed on "${name}"`)
  }
}

async function run() {
  try {
    await applyValidators()
    console.log('All validators installed successfully.')
  } catch (error) {
    console.error(`Validator installation failed: ${error.message}`)
    process.exitCode = 1
  } finally {
    await disconnectFromDatabase()
  }
}

if (require.main === module) {
  run()
}

module.exports = { applyValidators, COLLECTION_VALIDATORS, SCHEMA_ENUMS }
