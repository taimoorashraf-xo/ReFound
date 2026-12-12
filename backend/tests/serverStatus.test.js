// backend/tests/serverStatus.test.js
// Tests for the startup safety checks in utils/serverStatus.js.
//
// Run with:
//   cd backend
//   npm run test:startup
//
// These tests never touch MongoDB. They start the real Express app on an
// ephemeral port, plus a decoy HTTP server that is deliberately not ReFound,
// and check that the helper tells the two apart. That distinction is what
// stops `npm start` from crashing and `npm run stop` from killing an
// unrelated program.

process.env.NODE_ENV = 'test'

const assert = require('node:assert/strict')
const http = require('node:http')

const app = require('../app')
const {
  readConfiguredPort,
  isPortInUse,
  probeHealth,
  findListenerPid,
  inspectPort,
  describeOccupant,
} = require('../utils/serverStatus')

const results = []

async function check(name, fn) {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`PASS  ${name}`)
  } catch (error) {
    results.push({ name, ok: false, error: error.message })
    console.log(`FAIL  ${name}`)
    console.log(`      ${error.message}`)
  }
}

function listen(server) {
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve(server.address().port))
  })
}

function close(server) {
  return new Promise((resolve) => server.close(resolve))
}

/** A port that nothing is listening on: bind one, read it, release it. */
async function findFreePort() {
  const probe = http.createServer()
  const port = await listen(probe)
  await close(probe)
  return port
}

async function main() {
  const refoundServer = http.createServer(app)
  const refoundPort = await listen(refoundServer)

  const decoyServer = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' })
    res.end('some other application')
  })
  const decoyPort = await listen(decoyServer)

  const freePort = await findFreePort()

  console.log(`ReFound app on ${refoundPort}, decoy on ${decoyPort}, free port ${freePort}`)
  console.log('')

  try {
    await check('a listening port is reported as in use', async () => {
      assert.equal(await isPortInUse(refoundPort), true)
    })

    await check('a free port is reported as free', async () => {
      assert.equal(await isPortInUse(freePort), false)
    })

    await check('the health probe recognises the ReFound backend', async () => {
      const health = await probeHealth(refoundPort)
      assert.equal(health.reachable, true)
      assert.equal(health.isRefound, true)
    })

    await check('the health probe rejects an unrelated server on the port', async () => {
      const health = await probeHealth(decoyPort)
      assert.equal(health.isRefound, false)
    })

    await check('the health probe reports a free port as unreachable', async () => {
      const health = await probeHealth(freePort)
      assert.equal(health.reachable, false)
      assert.equal(health.isRefound, false)
    })

    await check('the listening process id is found and is this process', async () => {
      const pid = await findListenerPid(refoundPort)
      assert.equal(pid, process.pid)
    })

    await check('inspectPort identifies a running ReFound backend', async () => {
      const info = await inspectPort(refoundPort)
      assert.equal(info.inUse, true)
      assert.equal(info.health.isRefound, true)
      assert.equal(info.pid, process.pid)
    })

    await check('inspectPort reports a free port as available', async () => {
      const info = await inspectPort(freePort)
      assert.equal(info.inUse, false)
      assert.equal(info.pid, null)
      assert.equal(info.health.isRefound, false)
    })

    await check('inspectPort does not mistake another app for ReFound', async () => {
      const info = await inspectPort(decoyPort)
      assert.equal(info.inUse, true)
      assert.equal(info.health.isRefound, false)
    })

    await check('the running-instance message says it did not start a second one', async () => {
      const info = await inspectPort(refoundPort)
      const message = describeOccupant(refoundPort, info).join('\n')
      assert.match(message, /already running/)
      assert.match(message, /second instance was NOT started/)
    })

    await check('the foreign-process message tells the user to check before stopping', async () => {
      const info = await inspectPort(decoyPort)
      const message = describeOccupant(decoyPort, info).join('\n')
      assert.match(message, /already in use/)
      assert.match(message, /Check what it is before stopping anything/)
      assert.match(message, new RegExp(`PORT=${decoyPort + 1}`))
    })

    await check('readConfiguredPort prefers the PORT environment variable', async () => {
      const original = process.env.PORT
      process.env.PORT = '5555'
      try {
        assert.equal(readConfiguredPort(), 5555)
      } finally {
        if (original === undefined) {
          delete process.env.PORT
        } else {
          process.env.PORT = original
        }
      }
    })

    await check('readConfiguredPort falls back to backend/.env', async () => {
      const original = process.env.PORT
      delete process.env.PORT
      try {
        const port = readConfiguredPort()
        assert.ok(Number.isInteger(port) && port > 0, `expected a port number, got ${port}`)
      } finally {
        if (original !== undefined) {
          process.env.PORT = original
        }
      }
    })
  } finally {
    await close(refoundServer)
    await close(decoyServer)
  }

  const passed = results.filter((result) => result.ok).length
  console.log('')
  console.log(`Startup checks passed: ${passed}/${results.length}`)

  const failed = results.filter((result) => !result.ok)
  if (failed.length > 0) {
    console.log('')
    console.log('Failed tests:')
    for (const failure of failed) {
      console.log(`- ${failure.name}: ${failure.error}`)
    }
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
