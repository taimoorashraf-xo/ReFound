// backend/utils/serverStatus.js
// Startup safety checks, so the project only ever runs one backend instance.
//
// Before server.js binds the port it asks two questions:
//   1. Is anything already listening on that port?   (a TCP connect attempt)
//   2. If so, is it a healthy ReFound backend?       (GET /api/health)
//
// The health probe is the authoritative test. A process list can only tell us
// that "some node process is listening"; only /api/health proves the listener
// is this application and that its MongoDB connection is up. That distinction
// is what lets `npm start` report "already running" instead of crashing with
// EADDRINUSE, and what stops `npm run stop` from killing an unrelated program.

const fs = require('node:fs')
const net = require('node:net')
const path = require('node:path')
const { execFile } = require('node:child_process')

const CONNECT_TIMEOUT_MS = 1000
const PROBE_TIMEOUT_MS = 2500

/**
 * Tries to open a TCP connection to the port. A successful connection means
 * something is listening; ECONNREFUSED means the port is free.
 */
function isPortInUse(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host })

    const finish = (inUse) => {
      socket.destroy()
      resolve(inUse)
    }

    socket.setTimeout(CONNECT_TIMEOUT_MS)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

/**
 * Asks the listener to identify itself through the public health endpoint.
 * Any failure (wrong app, no response, bad JSON) simply means "not a healthy
 * ReFound backend" - it never throws.
 */
async function probeHealth(port, host = '127.0.0.1') {
  try {
    const response = await fetch(`http://${host}:${port}/api/health`, {
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    })

    if (!response.ok) {
      return { reachable: true, isRefound: false, database: null }
    }

    const body = await response.json()
    const isRefound =
      Boolean(body) &&
      body.status === 'ok' &&
      typeof body.message === 'string' &&
      body.message.includes('ReFound')

    return {
      reachable: true,
      isRefound,
      database: body ? body.database : null,
    }
  } catch {
    return { reachable: false, isRefound: false, database: null }
  }
}

/** Runs a command and returns its stdout, or '' if it is unavailable. */
function runCommand(command, args) {
  return new Promise((resolve) => {
    execFile(command, args, { windowsHide: true }, (error, stdout) => {
      resolve(error ? '' : String(stdout))
    })
  })
}

/** The process id of whatever is listening on the port, or null. */
async function findListenerPid(port) {
  if (process.platform === 'win32') {
    // netstat line: "  TCP    [::]:5000   [::]:0   LISTENING   11444"
    const output = await runCommand('netstat', ['-ano', '-p', 'TCP'])

    for (const line of output.split(/\r?\n/)) {
      const parts = line.trim().split(/\s+/)
      if (parts.length >= 5 && parts[3] === 'LISTENING' && parts[1].endsWith(`:${port}`)) {
        const pid = Number(parts[4])
        if (Number.isInteger(pid) && pid > 0) return pid
      }
    }

    return null
  }

  const output = await runCommand('lsof', ['-nP', `-iTCP:${port}`, '-sTCP:LISTEN', '-t'])
  const pid = Number(output.trim().split(/\r?\n/)[0])
  return Number.isInteger(pid) && pid > 0 ? pid : null
}

/** The executable name for a process id, or null. */
async function describeProcess(pid) {
  if (!pid) return null

  if (process.platform === 'win32') {
    const output = await runCommand('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'])
    const match = output.match(/^"([^"]+)"/)
    return match ? match[1] : null
  }

  const output = await runCommand('ps', ['-p', String(pid), '-o', 'comm='])
  return output.trim() || null
}

/**
 * Everything the startup and stop scripts need to know about a port:
 * whether it is taken, by which process, and whether that process is us.
 */
async function inspectPort(port) {
  const inUse = await isPortInUse(port)

  if (!inUse) {
    return {
      inUse: false,
      pid: null,
      processName: null,
      health: { reachable: false, isRefound: false, database: null },
    }
  }

  const [pid, health] = await Promise.all([findListenerPid(port), probeHealth(port)])
  const processName = await describeProcess(pid)

  return { inUse: true, pid, processName, health }
}

/**
 * The port the backend is configured to use.
 *
 * server.js has already loaded backend/.env through dotenv, so process.env
 * wins. The root scripts run without dotenv, so they fall back to reading
 * backend/.env directly. This file is never written to, only read.
 */
function readConfiguredPort() {
  if (process.env.PORT) {
    const fromEnvironment = Number(process.env.PORT)
    if (Number.isInteger(fromEnvironment) && fromEnvironment > 0) {
      return fromEnvironment
    }
  }

  try {
    const envFile = path.join(__dirname, '..', '.env')
    const match = fs.readFileSync(envFile, 'utf8').match(/^s*PORTs*=s*(d+)s*$/m)
    if (match) {
      return Number(match[1])
    }
  } catch {
    // No .env file, or it is unreadable: fall through to the default.
  }

  return 5000
}

function banner(title) {
  const line = '='.repeat(68)
  return [line, title, line]
}

function processLabel(info) {
  if (!info.pid) return 'unknown (could not read the process list)'
  return info.processName ? `${info.pid} (${info.processName})` : String(info.pid)
}

/**
 * The message printed when the port is already taken. A healthy ReFound
 * instance is good news; anything else needs the user to look before acting.
 */
function describeOccupant(port, info) {
  const lines = []

  if (info.health.isRefound) {
    lines.push(...banner('ReFound backend is already running'))
    lines.push(`Port            : ${port}`)
    lines.push(`Process id      : ${processLabel(info)}`)
    lines.push(`Health check    : ok (database: ${info.health.database})`)
    lines.push(`Website         : http://localhost:${port}/`)
    lines.push(`Health endpoint : http://localhost:${port}/api/health`)
    lines.push('')
    lines.push('A second instance was NOT started, so nothing crashed.')
    lines.push('To restart it:  npm run stop   then   npm start')
    return lines
  }

  lines.push(...banner(`Port ${port} is already in use`))
  lines.push(`Port            : ${port}`)
  lines.push(`Process id      : ${processLabel(info)}`)
  lines.push(
    `Health check    : ${
      info.health.reachable
        ? 'responded, but it is not a ReFound backend'
        : 'no response from /api/health'
    }`
  )
  lines.push('')
  lines.push('Something that is not a healthy ReFound backend holds this port.')
  lines.push('It may be a stale ReFound process, or an unrelated program.')
  lines.push('')
  lines.push('Check what it is before stopping anything:')
  lines.push(`  Get-Process -Id ${info.pid || '<pid>'} | Format-List Name, Path, StartTime`)
  lines.push('')
  lines.push('If you confirm it is a stale ReFound backend, stop just that process:')
  lines.push('  npm run stop -- --force')
  lines.push('')
  lines.push('Or leave it alone and use another port for this run:')
  lines.push(`  $env:PORT=${port + 1}; npm start`)

  return lines
}

module.exports = {
  readConfiguredPort,
  isPortInUse,
  probeHealth,
  findListenerPid,
  describeProcess,
  inspectPort,
  describeOccupant,
}
