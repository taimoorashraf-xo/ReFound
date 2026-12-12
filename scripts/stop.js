// scripts/stop.js
// Stops the ReFound backend - and nothing else.
//
// Run from the project root:  npm run stop
//
// Safety rule: the process is only stopped when /api/health proves it is a
// ReFound backend. If some other program holds the port, the script refuses
// and tells you how to inspect it yourself. `npm run stop -- --force` skips
// that proof, and is only for a ReFound process you have already identified
// (for example one that is hung and no longer answers its health endpoint).

const { execFile } = require('node:child_process')
const {
  readConfiguredPort,
  inspectPort,
  isPortInUse,
} = require('../backend/utils/serverStatus')

const force = process.argv.includes('--force')

// Windows reserves these for the kernel and the session manager.
const PROTECTED_PIDS = [0, 4]

function runCommand(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true }, (error, stdout, stderr) => {
      resolve({ ok: !error, output: `${stdout || ''}${stderr || ''}`.trim() })
    })
  })
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Asks the process to exit, then forces it only if it is still listening. */
async function terminate(pid, port) {
  if (process.platform === 'win32') {
    await runCommand('taskkill', ['/PID', String(pid), '/T'])
    await wait(1500)

    if (await isPortInUse(port)) {
      await runCommand('taskkill', ['/PID', String(pid), '/T', '/F'])
    }
  } else {
    try {
      process.kill(pid, 'SIGTERM')
    } catch {
      // Already gone.
    }
    await wait(1500)

    if (await isPortInUse(port)) {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // Already gone.
      }
    }
  }

  // Give the operating system a moment to release the socket.
  for (let attempt = 0; attempt < 10; attempt += 1) {
    if (!(await isPortInUse(port))) return true
    await wait(400)
  }

  return false
}

async function main() {
  const port = readConfiguredPort()
  const info = await inspectPort(port)

  if (!info.inUse) {
    console.log(`No process is listening on port ${port}. Nothing to stop.`)
    return
  }

  if (!info.pid) {
    console.log(`Port ${port} is in use, but the owning process id could not be read.`)
    console.log('Nothing was stopped. Check it manually:')
    console.log(`  Get-NetTCPConnection -LocalPort ${port} -State Listen`)
    process.exitCode = 1
    return
  }

  if (PROTECTED_PIDS.includes(info.pid)) {
    console.log(`Refusing to stop system process id ${info.pid}.`)
    process.exitCode = 1
    return
  }

  if (!info.health.isRefound && !force) {
    console.log(`Refusing to stop process ${info.pid}${info.processName ? ` (${info.processName})` : ''}.`)
    console.log('')
    console.log(`It holds port ${port}, but it did not identify itself as a ReFound backend,`)
    console.log('so it may be an unrelated program. Nothing was stopped.')
    console.log('')
    console.log('Check what it is:')
    console.log(`  Get-Process -Id ${info.pid} | Format-List Name, Path, StartTime`)
    console.log('')
    console.log('If you confirm it is a stale ReFound backend, stop it with:')
    console.log('  npm run stop -- --force')
    process.exitCode = 1
    return
  }

  const label = `${info.pid}${info.processName ? ` (${info.processName})` : ''}`
  console.log(
    info.health.isRefound
      ? `Stopping the ReFound backend on port ${port}, process ${label}...`
      : `--force given: stopping process ${label} on port ${port}...`
  )

  const stopped = await terminate(info.pid, port)

  if (stopped) {
    console.log(`Stopped. Port ${port} is free again.`)
    console.log('Start it again with:  npm start')
    return
  }

  console.log(`Port ${port} is still in use. Check it manually:`)
  console.log(`  Get-NetTCPConnection -LocalPort ${port} -State Listen`)
  process.exitCode = 1
}

main().catch((error) => {
  console.error(`Could not stop the server: ${error.message}`)
  process.exitCode = 1
})
