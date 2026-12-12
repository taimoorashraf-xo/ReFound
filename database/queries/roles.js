// database/queries/roles.js
// Stage 7 demonstration: student and admin roles.
//
// This script is READ-ONLY. It uses documents created by the seed script to
// show the permission policy in action, and it exercises the real Express
// middleware in backend/middleware/auth.js with fake request objects.
//
// Run with:
//   npm run roles

const { connectToDatabase, disconnectFromDatabase, MONGODB_URI } = require('../lib/connection')
const {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  hasPermission,
  canManageItem,
  canViewClaim,
  canDecideClaim,
  canSubmitClaim,
} = require('../lib/roles')
const {
  requireAuth,
  requireAdmin,
  requireStudent,
  requirePermission,
} = require('../../backend/middleware/auth')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')

function mockResponse() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    json(payload) {
      this.body = payload
      return this
    },
  }
}

// The middleware functions are synchronous, so they can be called directly with
// a fake req/res pair. This is the same contract Express uses.
function runMiddleware(middleware, req) {
  const res = mockResponse()
  let nextCalled = false
  let nextError = null

  middleware(req, res, (error) => {
    nextCalled = true
    nextError = error || null
  })

  return {
    nextCalled,
    statusCode: res.statusCode,
    body: res.body,
    nextError,
  }
}

function outcome(result) {
  if (result.nextCalled) {
    return 'ALLOWED'
  }
  return `DENIED ${result.statusCode}`
}

async function run() {
  let exitCode = 0

  try {
    const connection = await connectToDatabase()
    const db = connection.db

    printSection('Stage 7 - Student and admin role-based access')
    console.log(`Connected to ${MONGODB_URI}`)

    printStep(1, 'Roles stored in MongoDB match the users.role validator enum')
    const usersInfo = await db.listCollections({ name: 'users' }).next()
    const validatorRoles =
      usersInfo.options.validator.$jsonSchema.properties.role.enum || []
    const storedRoles = await db
      .collection('users')
      .aggregate([{ $group: { _id: '$role', count: { $sum: 1 } } }, { $sort: { _id: 1 } }])
      .toArray()

    printKeyValues({
      'Validator role enum': validatorRoles.join(', '),
    })
    printTable(
      storedRoles.map((row) => ({ role: row._id, users: row.count })),
      ['role', 'users']
    )
    const rolesMatchValidator = storedRoles.every((row) =>
      validatorRoles.includes(row._id)
    )
    console.log(
      rolesMatchValidator
        ? 'Every stored role is accepted by the database validator.'
        : 'WARNING: the database contains a role the validator does not allow.'
    )

    printStep(2, 'Permission matrix from database/lib/roles.js')
    const permissions = Object.values(PERMISSIONS)
    printTable(
      permissions.map((permission) => ({
        permission,
        student: hasPermission(ROLES.STUDENT, permission) ? 'yes' : '-',
        admin: hasPermission(ROLES.ADMIN, permission) ? 'yes' : '-',
      })),
      ['permission', 'student', 'admin']
    )
    console.log(
      `Students get ${ROLE_PERMISSIONS.student.length} permissions; administrators get ${ROLE_PERMISSIONS.admin.length}.`
    )

    printStep(3, 'Ownership rules applied to real seed documents')
    const owner = await db.collection('users').findOne({ role: 'student' })
    const admin = await db.collection('users').findOne({ role: 'admin' })

    if (!owner || !admin) {
      throw new Error('Seed users not found. Run "npm run seed" first.')
    }

    const claimedItem = await db.collection('items').findOne({
      reporterId: owner._id,
      type: 'found',
      status: 'claimed',
    })
    const activeOwnItem = await db.collection('items').findOne({
      reporterId: owner._id,
      type: 'found',
      status: 'active',
    })

    if (!claimedItem) {
      throw new Error(
        'No claimed item reported by the sample student was found. Run "npm run seed" to refresh the dataset.'
      )
    }

    const approvedClaim = await db.collection('claims').findOne({
      itemId: claimedItem._id,
      status: 'approved',
    })
    if (!approvedClaim) {
      throw new Error('No approved claim found for the sample item. Run "npm run seed".')
    }

    const claimant = await db.collection('users').findOne({ _id: approvedClaim.claimantId })
    const otherStudent = await db.collection('users').findOne({
      role: 'student',
      _id: { $nin: [owner._id, approvedClaim.claimantId] },
    })

    if (!claimant || !otherStudent) {
      throw new Error('Not enough distinct seed students for the ownership demo. Run "npm run seed".')
    }

    const actors = [
      { actor: `owner (${owner.name})`, user: owner },
      { actor: `claimant (${claimant.name})`, user: claimant },
      { actor: `other student (${otherStudent.name})`, user: otherStudent },
      { actor: `admin (${admin.name})`, user: admin },
    ]

    printTable(
      actors.map(({ actor, user }) => ({
        actor,
        role: user.role,
        manageClaimedItem: canManageItem(user, claimedItem) ? 'yes' : 'no',
        viewClaim: canViewClaim(user, approvedClaim, claimedItem) ? 'yes' : 'no',
        decideClaim: canDecideClaim(user) ? 'yes' : 'no',
        claimOwnActiveItem: canSubmitClaim(user, activeOwnItem) ? 'yes' : 'no',
      })),
      ['actor', 'role', 'manageClaimedItem', 'viewClaim', 'decideClaim', 'claimOwnActiveItem']
    )

    const demoRows = actors.map(({ actor, user }) => ({
      actor,
      manageClaimedItem: canManageItem(user, claimedItem),
      viewClaim: canViewClaim(user, approvedClaim, claimedItem),
      decideClaim: canDecideClaim(user),
      claimOwnActiveItem: canSubmitClaim(user, activeOwnItem),
    }))

    const ownershipRulesHold =
      demoRows[0].manageClaimedItem === true && // owner may manage own report
      demoRows[2].manageClaimedItem === false && // another student may not
      demoRows[1].viewClaim === true && // claimant sees own claim
      demoRows[2].viewClaim === false && // unrelated student does not
      demoRows[0].decideClaim === false && // students cannot decide
      demoRows[3].decideClaim === true && // admins can
      demoRows[0].claimOwnActiveItem === false && // cannot claim own report
      demoRows[3].manageClaimedItem === true // admin may manage any report

    console.log(
      ownershipRulesHold
        ? 'Ownership and role rules behave as designed for every actor.'
        : 'WARNING: a role rule did not behave as expected.'
    )

    printStep(4, 'Real Express middleware from backend/middleware/auth.js')
    const middlewareChecks = [
      {
        middleware: 'requireAuth',
        actor: 'anonymous',
        req: {},
        run: () => runMiddleware(requireAuth, {}),
      },
      {
        middleware: 'requireAdmin',
        actor: 'student',
        req: { user: owner },
        run: () => runMiddleware(requireAdmin, { user: owner }),
      },
      {
        middleware: 'requireAdmin',
        actor: 'admin',
        req: { user: admin },
        run: () => runMiddleware(requireAdmin, { user: admin }),
      },
      {
        middleware: 'requireStudent',
        actor: 'student',
        req: { user: owner },
        run: () => runMiddleware(requireStudent, { user: owner }),
      },
      {
        middleware: 'requirePermission(claims:decide)',
        actor: 'student',
        req: { user: owner },
        run: () => runMiddleware(requirePermission(PERMISSIONS.DECIDE_CLAIM), { user: owner }),
      },
      {
        middleware: 'requirePermission(claims:decide)',
        actor: 'admin',
        req: { user: admin },
        run: () => runMiddleware(requirePermission(PERMISSIONS.DECIDE_CLAIM), { user: admin }),
      },
    ]

    printTable(
      middlewareChecks.map((check) => {
        const result = check.run()
        return {
          middleware: check.middleware,
          actorRole: check.actor,
          result: outcome(result),
          detail: result.body ? result.body.code : 'next() called',
        }
      }),
      ['middleware', 'actorRole', 'result', 'detail']
    )

    const middlewareRulesHold =
      runMiddleware(requireAuth, {}).statusCode === 401 &&
      runMiddleware(requireAdmin, { user: owner }).statusCode === 403 &&
      runMiddleware(requireAdmin, { user: admin }).nextCalled === true &&
      runMiddleware(requireStudent, { user: owner }).nextCalled === true &&
      runMiddleware(requirePermission(PERMISSIONS.DECIDE_CLAIM), { user: owner }).statusCode === 403 &&
      runMiddleware(requirePermission(PERMISSIONS.DECIDE_CLAIM), { user: admin }).nextCalled === true

    console.log(
      middlewareRulesHold
        ? 'The backend middleware returns 401/403/next() exactly as intended.'
        : 'WARNING: the middleware behaved unexpectedly.'
    )

    printStep(5, 'Result')
    const countsBefore = await db.collection('users').countDocuments({})
    printKeyValues({
      'Permission rules verified': ownershipRulesHold,
      'Middleware rules verified': middlewareRulesHold,
      'Users in collection (read-only demo)': countsBefore,
    })
    console.log(
      'This demonstration never writes to the database. Roles are data; the policy is code, and both the API and these scripts import the same policy module.'
    )
    console.log(
      'JWT login and bcrypt hashing are implemented in the backend (utils/jwt.js, controllers/authController.js); authenticate() builds the same req.user shape this policy expects.'
    )

    if (!rolesMatchValidator || !ownershipRulesHold || !middlewareRulesHold) {
      exitCode = 1
    }
  } catch (error) {
    console.error(`Role demonstration failed: ${error.message}`)
    exitCode = 1
  } finally {
    await disconnectFromDatabase()
  }

  process.exitCode = exitCode
}

if (require.main === module) {
  run()
}

module.exports = { run, runMiddleware, mockResponse }
