// backend/config/db.js
// Single MongoDB connection for the application.
//
// The URI points at the local replica set (rs0), so transactions used by the
// claim workflow are available. Atlas is not used.

const mongoose = require('mongoose')

const DEFAULT_MONGODB_URI = 'mongodb://127.0.0.1:27017/refound?replicaSet=rs0'

async function connectDB() {
  const uri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 10000,
  })

  const connection = mongoose.connection
  console.log(`MongoDB connected: ${connection.host}/${connection.name}`)

  try {
    const hello = await connection.db.admin().command({ hello: 1 })
    if (hello.setName) {
      console.log(
        `Replica set: ${hello.setName} (primary: ${Boolean(hello.isWritablePrimary)}) - transactions enabled`
      )
    } else {
      console.warn(
        'WARNING: no replica set detected. Claim approval/cancellation transactions will fail. Keep rs0 configured.'
      )
    }
  } catch (error) {
    console.warn(`Could not read replica set status: ${error.message}`)
  }

  return connection
}

module.exports = connectDB
