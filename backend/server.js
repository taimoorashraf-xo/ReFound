// backend/server.js
// Application entry point: check the port, connect to MongoDB, start HTTP.
//
// The port is checked before anything else. If a healthy ReFound backend is
// already serving it, this process reports that and exits cleanly instead of
// crashing with EADDRINUSE, so `npm start` can never leave two instances
// fighting over port 5000.

require('dotenv').config()

const app = require('./app')
const connectDB = require('./config/db')
const { inspectPort, describeOccupant, readConfiguredPort } = require('./utils/serverStatus')

const PORT = readConfiguredPort()

async function startServer() {
  // Step 1: is the port already taken, and by what?
  const existing = await inspectPort(PORT)

  if (existing.inUse) {
    console.log(describeOccupant(PORT, existing).join('\n'))
    // A healthy instance is the desired end state, so this is a success.
    process.exit(existing.health.isRefound ? 0 : 1)
  }

  // Step 2: the port is free, so this process is the one that will serve it.
  try {
    await connectDB()
  } catch (error) {
    console.warn(`MongoDB connection failed: ${error.message}`)
    console.warn('API will still start so GET /api/health remains available.')
  }

  const server = app.listen(PORT, () => {
    console.log(`ReFound backend listening on port ${PORT}`)
    console.log(`Frontend: http://localhost:${PORT}/`)
    console.log(`Health:   http://localhost:${PORT}/api/health`)
  })

  // Safety net: another process can still grab the port between the check
  // above and this listen call.
  server.on('error', async (error) => {
    if (error.code !== 'EADDRINUSE') {
      throw error
    }

    const occupant = await inspectPort(PORT)
    console.log(describeOccupant(PORT, occupant).join('\n'))
    process.exit(occupant.health.isRefound ? 0 : 1)
  })

  const shutdown = (signal) => {
    console.log(`\n${signal} received. Closing server and database connection...`)
    server.close(async () => {
      try {
        await require('mongoose').disconnect()
      } finally {
        process.exit(0)
      }
    })
  }

  process.on('SIGINT', () => shutdown('SIGINT'))
  process.on('SIGTERM', () => shutdown('SIGTERM'))
}

startServer()
