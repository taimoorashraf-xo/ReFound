// backend/tests/api.test.js
// End-to-end API test for ReFound.
//
// Run with:
//   cd backend
//   npm test
//
// The test starts the Express app on an ephemeral port against the real local
// MongoDB database, exercises every flow, then removes only the documents it
// created. It never deletes seed data.
//
// Requirements: the local rs0 replica set must be running (claim workflows use
// transactions), and the admin account should exist (npm run bootstrap:admin).

process.env.NODE_ENV = 'test'
process.env.JWT_SECRET = process.env.JWT_SECRET || 'refound-api-test-secret'
process.env.MONGODB_URI =
  process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/refound?replicaSet=rs0'

const assert = require('node:assert/strict')
const mongoose = require('mongoose')

const app = require('../app')
const User = require('../models/User')
const Item = require('../models/Item')
const Claim = require('../models/Claim')

const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@refound.local'
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'Admin@12345'
const RUN_ID = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const PASSWORD = 'Student@123'

let baseUrl = ''
let server = null
const created = { userIds: [], itemIds: [], claimIds: [] }
const state = {}
const results = []

function trackUser(user) {
  if (user && user._id) created.userIds.push(user._id)
}

function uniqueEmail(label) {
  return `${label}.${RUN_ID}@campus.refound`
}

async function request(path, options = {}) {
  const headers = { 'Content-Type': 'application/json' }
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`
  }

  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  })

  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = { raw: text }
  }

  return { status: response.status, data }
}

async function check(name, fn) {
  try {
    await fn()
    results.push({ name, ok: true })
    console.log(`PASS  ${name}`)
  } catch (error) {
    results.push({ name, ok: false, error: error.message })
    console.log(`FAIL  ${name}`)
    console.log(`      ${error.message}`)
    if (error.actual !== undefined) {
      console.log(`      actual: ${JSON.stringify(error.actual)}`)
    }
  }
}

function todayMinus(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

function itemPayload(overrides = {}) {
  return {
    itemName: `Test ${RUN_ID} item`,
    description: `A test item created by the automated API suite (${RUN_ID}) and removed afterwards.`,
    category: 'other',
    type: 'found',
    location: 'Test Library',
    date: todayMinus(1),
    ...overrides,
  }
}

async function register(label) {
  const response = await request('/auth/register', {
    method: 'POST',
    body: {
      name: `Test ${label} ${RUN_ID}`,
      email: uniqueEmail(label),
      password: PASSWORD,
    },
  })
  assert.equal(response.status, 201, `register ${label} failed: ${JSON.stringify(response.data)}`)
  trackUser(response.data.data.user)
  return response.data.data
}

async function login(email, password) {
  return request('/auth/login', {
    method: 'POST',
    body: { email, password },
  })
}

async function createItem(token, overrides = {}) {
  const response = await request('/items', {
    method: 'POST',
    token,
    body: itemPayload(overrides),
  })
  assert.equal(response.status, 201, `create item failed: ${JSON.stringify(response.data)}`)
  const id = response.data.data.item._id
  created.itemIds.push(id)
  return response.data.data.item
}

async function claim(token, itemId, explanation = 'This is my item; the details match my records exactly.') {
  const response = await request('/claims', {
    method: 'POST',
    token,
    body: { itemId, explanation },
  })
  if (response.status === 201 && response.data.data.claim) {
    created.claimIds.push(response.data.data.claim._id)
  }
  return response
}

async function main() {
  const usersBefore = await User.countDocuments({})
  const itemsBefore = await Item.countDocuments({})
  const claimsBefore = await Claim.countDocuments({})

  server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  baseUrl = `http://127.0.0.1:${server.address().port}/api`
  console.log(`Test API server: ${baseUrl}`)
  console.log(`Database: ${process.env.MONGODB_URI}`)
  console.log('')

  // -------------------------------------------------------------------------
  // Health
  // -------------------------------------------------------------------------
  await check('GET /health reports a connected database', async () => {
    const response = await request('/health')
    assert.equal(response.status, 200)
    assert.equal(response.data.status, 'ok')
    assert.equal(response.data.database, 'connected')
  })

  // -------------------------------------------------------------------------
  // Authentication
  // -------------------------------------------------------------------------
  await check('register creates a student account and returns a token', async () => {
    state.studentA = await register('alice')
    assert.equal(state.studentA.user.role, 'student')
    assert.ok(state.studentA.token)
    assert.equal(state.studentA.user.passwordHash, undefined)
  })

  await check('duplicate registration is rejected with 409', async () => {
    const response = await request('/auth/register', {
      method: 'POST',
      body: {
        name: 'Duplicate Student',
        email: uniqueEmail('alice'),
        password: PASSWORD,
      },
    })
    assert.equal(response.status, 409)
    assert.equal(response.data.code, 'EMAIL_TAKEN')
  })

  await check('weak password is rejected with 400', async () => {
    const response = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Weak Password', email: uniqueEmail('weak'), password: 'short' },
    })
    assert.equal(response.status, 400)
    assert.equal(response.data.code, 'VALIDATION_ERROR')
  })

  await check('invalid email is rejected with 400', async () => {
    const response = await request('/auth/register', {
      method: 'POST',
      body: { name: 'Bad Email', email: 'not-an-email', password: PASSWORD },
    })
    assert.equal(response.status, 400)
  })

  await check('registration cannot self-assign the admin role', async () => {
    const response = await request('/auth/register', {
      method: 'POST',
      body: {
        name: 'Sneaky Student',
        email: uniqueEmail('sneaky'),
        password: PASSWORD,
        role: 'admin',
      },
    })
    assert.equal(response.status, 201)
    trackUser(response.data.data.user)
    assert.equal(response.data.data.user.role, 'student')
  })

  await check('login with the correct password succeeds', async () => {
    const response = await login(uniqueEmail('alice'), PASSWORD)
    assert.equal(response.status, 200)
    assert.ok(response.data.data.token)
    state.studentAToken = response.data.data.token
  })

  await check('login with a wrong password is rejected with 401', async () => {
    const response = await login(uniqueEmail('alice'), 'WrongPassword1')
    assert.equal(response.status, 401)
    assert.equal(response.data.code, 'INVALID_CREDENTIALS')
  })

  await check('GET /auth/me returns the logged-in user', async () => {
    const response = await request('/auth/me', { token: state.studentA.token })
    assert.equal(response.status, 200)
    assert.equal(response.data.data.user.email, uniqueEmail('alice'))
    assert.equal(response.data.data.user.passwordHash, undefined)
  })

  await check('GET /auth/me without a token returns 401', async () => {
    const response = await request('/auth/me')
    assert.equal(response.status, 401)
    assert.equal(response.data.code, 'UNAUTHENTICATED')
  })

  await check('GET /auth/me with an invalid token returns 401', async () => {
    const response = await request('/auth/me', { token: 'not.a.real.token' })
    assert.equal(response.status, 401)
    assert.equal(response.data.code, 'INVALID_TOKEN')
  })

  await check('logout succeeds for an authenticated user', async () => {
    const response = await request('/auth/logout', {
      method: 'POST',
      token: state.studentA.token,
    })
    assert.equal(response.status, 200)
  })

  // -------------------------------------------------------------------------
  // Items
  // -------------------------------------------------------------------------
  await check('a student can report a lost item', async () => {
    state.lostItem = await createItem(state.studentA.token, {
      type: 'lost',
      itemName: `Test Lost Wallet ${RUN_ID}`,
      category: 'other',
      location: 'Main Library',
    })
    assert.equal(state.lostItem.status, 'active')
    assert.equal(state.lostItem.reporterId, state.studentA.user._id)
  })

  await check('item creation validates required fields and lengths', async () => {
    const response = await request('/items', {
      method: 'POST',
      token: state.studentA.token,
      body: itemPayload({ description: 'short' }),
    })
    assert.equal(response.status, 400)
    assert.equal(response.data.code, 'VALIDATION_ERROR')
  })

  await check('item creation requires authentication', async () => {
    const response = await request('/items', { method: 'POST', body: itemPayload() })
    assert.equal(response.status, 401)
  })

  await check('public listing filters by type, category, status, and search', async () => {
    const response = await request(
      `/items?type=lost&category=other&status=active&search=${encodeURIComponent(RUN_ID)}&limit=5`
    )
    assert.equal(response.status, 200)
    assert.ok(response.data.pagination.totalItems >= 1)
    const found = response.data.data.some((item) => item._id === state.lostItem._id)
    assert.ok(found, 'created item was not returned by the search')
    assert.equal(response.data.data[0].description, undefined, 'listing projection leaked description')
  })

  await check('public listing supports pagination', async () => {
    const page1 = await request('/items?type=found&status=active&limit=3&page=1')
    const page2 = await request('/items?type=found&status=active&limit=3&page=2')
    assert.equal(page1.status, 200)
    assert.equal(page1.data.data.length, 3)
    assert.equal(page2.status, 200)
    const ids1 = page1.data.data.map((item) => item._id)
    const ids2 = page2.data.data.map((item) => item._id)
    assert.equal(ids1.filter((id) => ids2.includes(id)).length, 0)
    assert.ok(page1.data.pagination.totalItems > 3)
  })

  await check('item details are public and include reporter information', async () => {
    const response = await request(`/items/${state.lostItem._id}`)
    assert.equal(response.status, 200)
    assert.equal(response.data.data.item._id, state.lostItem._id)
    assert.ok(response.data.data.item.reporter.name)
    assert.equal(response.data.data.viewer, null)
  })

  await check('item details include viewer ownership context when logged in', async () => {
    const response = await request(`/items/${state.lostItem._id}`, {
      token: state.studentA.token,
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.data.viewer.isOwner, true)
    assert.equal(response.data.data.viewer.canClaim, false)
  })

  await check('unknown item id returns 404', async () => {
    const response = await request('/items/0123456789abcdef01234567')
    assert.equal(response.status, 404)
    assert.equal(response.data.code, 'ITEM_NOT_FOUND')
  })

  await check('malformed item id returns 400', async () => {
    const response = await request('/items/not-an-id')
    assert.equal(response.status, 400)
    assert.equal(response.data.code, 'INVALID_ID')
  })

  await check('the owner can edit their report', async () => {
    const response = await request(`/items/${state.lostItem._id}`, {
      method: 'PATCH',
      token: state.studentA.token,
      body: { location: 'Main Library, Floor 2' },
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.data.item.location, 'Main Library, Floor 2')
  })

  await check('another student cannot edit the report', async () => {
    state.studentB = await register('bob')
    const response = await request(`/items/${state.lostItem._id}`, {
      method: 'PATCH',
      token: state.studentB.token,
      body: { location: 'Hacked Location' },
    })
    assert.equal(response.status, 403)
    assert.equal(response.data.code, 'NOT_ITEM_OWNER')
  })

  await check('GET /items/mine returns the reporter summary', async () => {
    const response = await request('/items/mine', { token: state.studentA.token })
    assert.equal(response.status, 200)
    assert.equal(response.data.summary.total, 1)
    assert.equal(response.data.summary.lost, 1)
  })

  await check('the owner can mark a lost report recovered and reopen it', async () => {
    const recovered = await request(`/items/${state.lostItem._id}`, {
      method: 'PATCH',
      token: state.studentA.token,
      body: { status: 'recovered' },
    })
    assert.equal(recovered.status, 200)
    assert.equal(recovered.data.data.item.status, 'recovered')

    const reopened = await request(`/items/${state.lostItem._id}`, {
      method: 'PATCH',
      token: state.studentA.token,
      body: { status: 'active' },
    })
    assert.equal(reopened.status, 200)
    assert.equal(reopened.data.data.item.status, 'active')
  })

  // -------------------------------------------------------------------------
  // Claims
  // -------------------------------------------------------------------------
  await check('a student can claim an active found item', async () => {
    state.foundItem = await createItem(state.studentA.token, {
      itemName: `Test Found Backpack ${RUN_ID}`,
      category: 'bags',
      location: 'Student Center',
    })

    const response = await claim(state.studentB.token, state.foundItem._id)
    assert.equal(response.status, 201, JSON.stringify(response.data))
    state.pendingClaim = response.data.data.claim
    assert.equal(state.pendingClaim.status, 'pending')

    const item = await request(`/items/${state.foundItem._id}`)
    assert.equal(item.data.data.item.status, 'claimed')
  })

  await check('a second claim on the reserved item is rejected with 409', async () => {
    const response = await claim(state.studentB.token, state.foundItem._id)
    assert.equal(response.status, 409)
    assert.ok(['ITEM_UNAVAILABLE', 'DUPLICATE_CLAIM'].includes(response.data.code))
  })

  await check('an owner cannot claim their own item', async () => {
    state.ownFoundItem = await createItem(state.studentA.token, {
      itemName: `Test Own Item ${RUN_ID}`,
    })
    const response = await claim(state.studentA.token, state.ownFoundItem._id)
    assert.equal(response.status, 400)
    assert.equal(response.data.code, 'OWN_ITEM')
  })

  await check('a lost report cannot be claimed', async () => {
    const response = await claim(state.studentB.token, state.lostItem._id)
    assert.equal(response.status, 400)
    assert.equal(response.data.code, 'ITEM_NOT_CLAIMABLE')
  })

  await check('claim explanation must be at least 10 characters', async () => {
    const item = await createItem(state.studentA.token, {
      itemName: `Test Short Explanation ${RUN_ID}`,
    })
    const response = await claim(state.studentB.token, item._id, 'too short')
    assert.equal(response.status, 400)
    assert.equal(response.data.code, 'VALIDATION_ERROR')
  })

  await check('GET /claims/mine returns the claim with its item', async () => {
    const response = await request('/claims/mine', { token: state.studentB.token })
    assert.equal(response.status, 200)
    const row = response.data.data.find((entry) => entry._id === state.pendingClaim._id)
    assert.ok(row, 'claim missing from my claims')
    assert.equal(row.item._id, state.foundItem._id)
  })

  await check('a claim is visible to claimant, reporter, and admin but not outsiders', async () => {
    state.studentC = await register('carol')

    const claimantView = await request(`/claims/${state.pendingClaim._id}`, {
      token: state.studentB.token,
    })
    assert.equal(claimantView.status, 200)

    const reporterView = await request(`/claims/${state.pendingClaim._id}`, {
      token: state.studentA.token,
    })
    assert.equal(reporterView.status, 200)

    const outsiderView = await request(`/claims/${state.pendingClaim._id}`, {
      token: state.studentC.token,
    })
    assert.equal(outsiderView.status, 403)
    assert.equal(outsiderView.data.code, 'CLAIM_FORBIDDEN')
  })

  await check('the reporter sees who claimed their item', async () => {
    const response = await request(`/items/${state.foundItem._id}`, {
      token: state.studentA.token,
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.data.claimCount, 1)
    assert.equal(response.data.data.claims.length, 1)
    assert.equal(response.data.data.claims[0].claimant.name.startsWith('Test bob'), true)
    assert.equal(response.data.data.claims[0].explanation, undefined)
  })

  await check('a student cannot use the admin claim list', async () => {
    const response = await request('/admin/claims', { token: state.studentB.token })
    assert.equal(response.status, 403)
    assert.equal(response.data.code, 'FORBIDDEN')
  })

  await check('admin login works with the bootstrapped account', async () => {
    const response = await login(ADMIN_EMAIL, ADMIN_PASSWORD)
    assert.equal(response.status, 200, JSON.stringify(response.data))
    assert.equal(response.data.data.user.role, 'admin')
    state.adminToken = response.data.data.token
  })

  await check('admin claim list contains the pending claim', async () => {
    const response = await request('/admin/claims?status=pending&limit=50', {
      token: state.adminToken,
    })
    assert.equal(response.status, 200)
    const row = response.data.data.find((entry) => entry._id === state.pendingClaim._id)
    assert.ok(row, 'pending claim missing from admin list')
    assert.equal(row.item._id, state.foundItem._id)
    assert.ok(row.claimant.email)
  })

  await check('approving a claim recovers the item atomically', async () => {
    const response = await request(`/admin/claims/${state.pendingClaim._id}/approve`, {
      method: 'PATCH',
      token: state.adminToken,
    })
    assert.equal(response.status, 200, JSON.stringify(response.data))
    assert.equal(response.data.data.itemStatus, 'recovered')

    const item = await request(`/items/${state.foundItem._id}`)
    assert.equal(item.data.data.item.status, 'recovered')

    const claims = await Claim.find({ itemId: state.foundItem._id }).lean()
    assert.equal(claims.length, 1)
    assert.equal(claims[0].status, 'approved')
  })

  await check('approving the same claim twice returns 409', async () => {
    const response = await request(`/admin/claims/${state.pendingClaim._id}/approve`, {
      method: 'PATCH',
      token: state.adminToken,
    })
    assert.equal(response.status, 409)
    assert.equal(response.data.code, 'CLAIM_ALREADY_DECIDED')
  })

  await check('cancelling an approved claim is rejected', async () => {
    const response = await request(`/claims/${state.pendingClaim._id}`, {
      method: 'DELETE',
      token: state.studentB.token,
    })
    assert.equal(response.status, 409)
    assert.equal(response.data.code, 'CLAIM_NOT_PENDING')
  })

  await check('rejecting a claim returns the item to the listings', async () => {
    state.rejectItem = await createItem(state.studentA.token, {
      itemName: `Test Reject Item ${RUN_ID}`,
    })
    const claimResponse = await claim(state.studentC.token, state.rejectItem._id)
    assert.equal(claimResponse.status, 201)
    state.rejectClaimId = claimResponse.data.data.claim._id

    const response = await request(`/admin/claims/${state.rejectClaimId}/reject`, {
      method: 'PATCH',
      token: state.adminToken,
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.data.itemStatus, 'active')

    const item = await request(`/items/${state.rejectItem._id}`)
    assert.equal(item.data.data.item.status, 'active')
  })

  await check('a cancelled pending claim frees the item', async () => {
    const item = await createItem(state.studentA.token, {
      itemName: `Test Cancel Item ${RUN_ID}`,
    })
    const claimResponse = await claim(state.studentC.token, item._id)
    assert.equal(claimResponse.status, 201)
    const claimId = claimResponse.data.data.claim._id

    const response = await request(`/claims/${claimId}`, {
      method: 'DELETE',
      token: state.studentC.token,
    })
    assert.equal(response.status, 200, JSON.stringify(response.data))
    assert.equal(response.data.data.itemStatus, 'active')

    const reopened = await request(`/items/${item._id}`)
    assert.equal(reopened.data.data.item.status, 'active')
  })

  // -------------------------------------------------------------------------
  // Concurrency
  // -------------------------------------------------------------------------
  await check('two simultaneous claims produce exactly one winner', async () => {
    state.raceItem = await createItem(state.studentA.token, {
      itemName: `Test Race Item ${RUN_ID}`,
    })

    const [first, second] = await Promise.all([
      claim(state.studentB.token, state.raceItem._id),
      claim(state.studentC.token, state.raceItem._id),
    ])

    const statuses = [first.status, second.status].sort()
    assert.deepEqual(statuses, [201, 409])

    const claims = await Claim.find({ itemId: state.raceItem._id }).lean()
    assert.equal(claims.length, 1)
    const item = await request(`/items/${state.raceItem._id}`)
    assert.equal(item.data.data.item.status, 'claimed')
  })

  // -------------------------------------------------------------------------
  // Admin
  // -------------------------------------------------------------------------
  await check('admin statistics use the aggregation pipelines', async () => {
    const response = await request('/admin/stats', { token: state.adminToken })
    assert.equal(response.status, 200)
    const data = response.data.data
    assert.ok(data.recovery.total >= 10000)
    assert.ok(Array.isArray(data.claimsByStatus) && data.claimsByStatus.length >= 1)
    assert.ok(Array.isArray(data.itemsByCategory) && data.itemsByCategory.length >= 5)
    assert.ok(Array.isArray(data.categoryRecovery) && data.categoryRecovery.length >= 1)
    assert.ok(Array.isArray(data.userCounts))
    assert.ok(data.pendingClaims >= 0)
  })

  await check('admin report list paginates and joins reporters', async () => {
    const response = await request('/admin/reports?limit=5', {
      token: state.adminToken,
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.data.length, 5)
    assert.ok(response.data.pagination.totalItems >= 10000)
    assert.ok(response.data.data[0].reporter.name)
    assert.equal(typeof response.data.data[0].claimCount, 'number')
  })

  await check('admin can force a report status', async () => {
    const response = await request(`/admin/reports/${state.ownFoundItem._id}/status`, {
      method: 'PATCH',
      token: state.adminToken,
      body: { status: 'recovered' },
    })
    assert.equal(response.status, 200)
    const item = await request(`/items/${state.ownFoundItem._id}`)
    assert.equal(item.data.data.item.status, 'recovered')
  })

  await check('admin can delete a report and its claims', async () => {
    const item = await createItem(state.studentA.token, {
      itemName: `Test Delete Item ${RUN_ID}`,
    })
    const claimResponse = await claim(state.studentB.token, item._id)
    assert.equal(claimResponse.status, 201)

    const response = await request(`/admin/reports/${item._id}`, {
      method: 'DELETE',
      token: state.adminToken,
    })
    assert.equal(response.status, 200)
    assert.equal(response.data.data.deletedClaims, 1)

    const missing = await request(`/items/${item._id}`)
    assert.equal(missing.status, 404)
    assert.equal(await Claim.countDocuments({ itemId: item._id }), 0)
  })

  await check('admin user list searches and never exposes password hashes', async () => {
    const response = await request(`/admin/users?search=${encodeURIComponent('admin@')}`, {
      token: state.adminToken,
    })
    assert.equal(response.status, 200)
    assert.ok(response.data.data.some((user) => user.email === ADMIN_EMAIL))
    assert.doesNotMatch(JSON.stringify(response.data), /passwordHash/)
  })

  await check('all admin endpoints reject a student token', async () => {
    const checks = [
      ['/admin/stats', 'GET'],
      ['/admin/reports', 'GET'],
      ['/admin/claims', 'GET'],
      ['/admin/users', 'GET'],
    ]
    for (const [path, method] of checks) {
      const response = await request(path, { method, token: state.studentB.token })
      assert.equal(response.status, 403, `${path} did not return 403`)
    }
  })

  await check('unknown API route returns a JSON 404', async () => {
    const response = await request('/does-not-exist')
    assert.equal(response.status, 404)
    assert.equal(response.data.code, 'ROUTE_NOT_FOUND')
  })

  // -------------------------------------------------------------------------
  // Summary and cleanup
  // -------------------------------------------------------------------------
  const failed = results.filter((result) => !result.ok)
  console.log('')
  console.log(`Tests passed: ${results.length - failed.length}/${results.length}`)

  return { failed, usersBefore, itemsBefore, claimsBefore }
}

async function cleanup() {
  // Remove only documents created by this run.
  const claimIds = created.claimIds
  const itemIds = created.itemIds
  const userIds = created.userIds

  const claimFilter = []
  if (itemIds.length) claimFilter.push({ itemId: { $in: itemIds } })
  if (userIds.length) claimFilter.push({ claimantId: { $in: userIds } })
  if (claimIds.length) claimFilter.push({ _id: { $in: claimIds } })

  let deletedClaims = 0
  if (claimFilter.length) {
    deletedClaims = (await Claim.deleteMany({ $or: claimFilter })).deletedCount
  }

  let deletedItems = 0
  if (itemIds.length) {
    deletedItems = (await Item.deleteMany({ _id: { $in: itemIds } })).deletedCount
  }

  let deletedUsers = 0
  if (userIds.length) {
    deletedUsers = (await User.deleteMany({ _id: { $in: userIds } })).deletedCount
  }

  return { deletedClaims, deletedItems, deletedUsers }
}

async function run() {
  try {
    await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 })
  } catch (error) {
    console.error(`Could not connect to MongoDB: ${error.message}`)
    process.exitCode = 1
    return
  }

  let summary = null
  let cleanupResult = null

  try {
    summary = await main()
  } catch (error) {
    console.error(`Test run crashed: ${error.stack || error.message}`)
    process.exitCode = 1
  } finally {
    cleanupResult = await cleanup()

    const usersAfter = await User.countDocuments({})
    const itemsAfter = await Item.countDocuments({})
    const claimsAfter = await Claim.countDocuments({})

    console.log('')
    console.log(
      `Cleanup: removed ${cleanupResult.deletedClaims} claims, ${cleanupResult.deletedItems} items, ${cleanupResult.deletedUsers} users`
    )

    if (summary) {
      const countsMatch =
        usersAfter === summary.usersBefore &&
        itemsAfter === summary.itemsBefore &&
        claimsAfter === summary.claimsBefore
      console.log(
        `Database counts restored: users ${usersAfter}/${summary.usersBefore}, items ${itemsAfter}/${summary.itemsBefore}, claims ${claimsAfter}/${summary.claimsBefore} -> ${
          countsMatch ? 'OK' : 'MISMATCH'
        }`
      )

      if (!countsMatch) {
        process.exitCode = 1
      }
      if (summary.failed.length > 0) {
        console.log('')
        console.log('Failed tests:')
        for (const failure of summary.failed) {
          console.log(`- ${failure.name}: ${failure.error}`)
        }
        process.exitCode = 1
      }
    } else {
      process.exitCode = 1
    }

    if (server) {
      await new Promise((resolve) => server.close(resolve))
    }
    await mongoose.disconnect()
  }
}

run()
