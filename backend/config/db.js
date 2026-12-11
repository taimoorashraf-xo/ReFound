const mongoose = require('mongoose')

const DEFAULT_MONGODB_URI = 'mongodb://127.0.0.1:27017/refound'

async function connectDB() {
  const uri = process.env.MONGODB_URI || DEFAULT_MONGODB_URI

  await mongoose.connect(uri)

  console.log(
    `MongoDB connected: ${mongoose.connection.host}/${mongoose.connection.name}`
  )

  return mongoose.connection
}

module.exports = connectDB
