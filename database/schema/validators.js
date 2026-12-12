// database/schema/validators.js
// Purpose: define MongoDB $jsonSchema validation rules for the ReFound
// collections (users, items, and claims).
//
// Planned demonstration:
//   1. Insert a document that matches the schema.
//   2. Attempt to insert an invalid document.
//   3. Show MongoDB rejects the invalid document.
//
// Implementation status: placeholder only.

async function applyValidators() {
  // TODO: connect to mongodb://127.0.0.1:27017/refound and apply
  // $jsonSchema validators with createCollection or collMod.
  throw new Error('Validators are not implemented yet.')
}

if (require.main === module) {
  applyValidators().catch((error) => {
    console.error(error.message)
    process.exit(1)
  })
}

module.exports = { applyValidators }
