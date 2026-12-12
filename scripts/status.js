// scripts/status.js
// Reports whether the ReFound backend is running, and starts nothing.
//
// Run from the project root:  npm run status

const {
  readConfiguredPort,
  inspectPort,
  describeProcess,
} = require('../backend/utils/serverStatus')

async function main() {
  const port = readConfiguredPort()
  const info = await inspectPort(port)

  console.log(`ReFound status (port ${port})`)
  console.log('-'.repeat(44))

  if (!info.inUse) {
    console.log('Backend      : not running')
    console.log('Port         : free')
    console.log('')
    console.log('Start it with:  npm start')
    return
  }

  if (info.health.isRefound) {
    console.log('Backend      : running and healthy')
    console.log(`Process id   : ${info.pid}${info.processName ? ` (${info.processName})` : ''}`)
    console.log(`Database     : ${info.health.database}`)
    console.log(`Website      : http://localhost:${port}/`)
    console.log(`Health       : http://localhost:${port}/api/health`)
    console.log('')
    console.log('Stop it with:  npm run stop')
    return
  }

  console.log('Backend      : NOT a healthy ReFound backend')
  console.log(`Process id   : ${info.pid || 'unknown'}${info.processName ? ` (${info.processName})` : ''}`)
  console.log(
    `Health check : ${
      info.health.reachable ? 'responded, but not with the ReFound health payload' : 'no response'
    }`
  )
  console.log('')
  console.log('Inspect it before stopping anything:')
  console.log(`  Get-Process -Id ${info.pid || '<pid>'} | Format-List Name, Path, StartTime`)
  process.exitCode = 1
}

main().catch((error) => {
  console.error(`Could not read the server status: ${error.message}`)
  process.exitCode = 1
})
