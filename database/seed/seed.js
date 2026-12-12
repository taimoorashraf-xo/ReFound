// database/seed/seed.js
// Purpose: generate and insert at least 10,000 realistic ReFound documents.
//
// Planned data:
//   - Users: students and a small number of administrators.
//   - Items: lost and found reports with categories and campus locations.
//   - Claims: recovery claims linked to items and users.
//
// The generated data will support pagination, projection, index, explain,
// and aggregation demonstrations.
//
// Implementation status: placeholder only.

const TARGET_DOCUMENT_COUNT = 10000

async function seedDatabase() {
  // TODO: connect to MongoDB, clear only the ReFound collections if
  // explicitly requested, and insert at least TARGET_DOCUMENT_COUNT items.
  throw new Error('Seeding is not implemented yet.')
}

if (require.main === module) {
  seedDatabase().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}

module.exports = { seedDatabase, TARGET_DOCUMENT_COUNT }
