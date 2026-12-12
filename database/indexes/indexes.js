// database/indexes/indexes.js
// Purpose: create the indexes required by the project.
//
// Planned indexes:
//   - Single-field index: items.status
//   - Compound index:     items.status + items.category + items.createdAt
//   - Unique index:       users.email
//
// Implementation status: placeholder only.

async function createIndexes() {
  // TODO: connect to MongoDB and create the indexes listed above.
  // Then print the result of getIndexes() for each collection.
  throw new Error('Index creation is not implemented yet.')
}

if (require.main === module) {
  createIndexes().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}

module.exports = { createIndexes }
