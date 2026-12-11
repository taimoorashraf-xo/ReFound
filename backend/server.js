require('dotenv').config()
const app = require('./app')
const connectDB = require('./config/db')

const PORT = process.env.PORT || 5000

async function startServer() {
  try {
    await connectDB()
  } catch (error) {
    console.warn(`MongoDB connection failed: ${error.message}`)
    console.warn('API will still start so GET /api/health remains available.')
  }

  app.listen(PORT, () => {
    console.log(`ReFound backend listening on port ${PORT}`)
  })
}

startServer()
