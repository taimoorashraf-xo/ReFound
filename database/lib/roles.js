// database/lib/roles.js
// Stage 7: the role and permission policy for ReFound.
//
// This file contains no Express code and no database calls. It answers one
// question: "is this user allowed to do this?" Both the future API controllers
// and the demonstration scripts import the same functions, so the rules are
// implemented once.
//
// The role values MUST match the users.role enum installed by
// database/schema/validators.js: "student" or "admin".

const ROLES = Object.freeze({
  STUDENT: 'student',
  ADMIN: 'admin',
})

const PERMISSIONS = Object.freeze({
  BROWSE_ITEMS: 'items:browse',
  CREATE_ITEM: 'items:create',
  UPDATE_OWN_ITEM: 'items:update-own',
  DELETE_ANY_ITEM: 'items:delete-any',
  CREATE_CLAIM: 'claims:create',
  VIEW_OWN_CLAIMS: 'claims:view-own',
  VIEW_ANY_CLAIM: 'claims:view-any',
  DECIDE_CLAIM: 'claims:decide',
  VIEW_USERS: 'users:view',
  VIEW_STATS: 'stats:view',
})

// Students act on their own records: they may report items, claim other
// students' found items, and see their own claims. Administrators additionally
// moderate every report and decide every claim.
const ROLE_PERMISSIONS = Object.freeze({
  [ROLES.STUDENT]: Object.freeze([
    PERMISSIONS.BROWSE_ITEMS,
    PERMISSIONS.CREATE_ITEM,
    PERMISSIONS.UPDATE_OWN_ITEM,
    PERMISSIONS.CREATE_CLAIM,
    PERMISSIONS.VIEW_OWN_CLAIMS,
  ]),
  [ROLES.ADMIN]: Object.freeze([
    PERMISSIONS.BROWSE_ITEMS,
    PERMISSIONS.CREATE_ITEM,
    PERMISSIONS.UPDATE_OWN_ITEM,
    PERMISSIONS.DELETE_ANY_ITEM,
    PERMISSIONS.CREATE_CLAIM,
    PERMISSIONS.VIEW_OWN_CLAIMS,
    PERMISSIONS.VIEW_ANY_CLAIM,
    PERMISSIONS.DECIDE_CLAIM,
    PERMISSIONS.VIEW_USERS,
    PERMISSIONS.VIEW_STATS,
  ]),
})

class AccessDeniedError extends Error {
  constructor(message) {
    super(message)
    this.name = 'AccessDeniedError'
    this.code = 'FORBIDDEN'
  }
}

function getUserRole(user) {
  if (!user) {
    return null
  }
  return typeof user === 'string' ? user : user.role
}

function isValidRole(role) {
  return Object.values(ROLES).includes(role)
}

function isAdmin(user) {
  return getUserRole(user) === ROLES.ADMIN
}

function permissionsFor(user) {
  const role = getUserRole(user)
  return ROLE_PERMISSIONS[role] || []
}

function hasPermission(user, permission) {
  return permissionsFor(user).includes(permission)
}

function assertPermission(user, permission) {
  if (!hasPermission(user, permission)) {
    throw new AccessDeniedError(
      `Role "${getUserRole(user) || 'anonymous'}" cannot perform "${permission}"`
    )
  }
}

// ObjectId values are objects, so compare them as strings.
function sameId(left, right) {
  return left !== undefined && left !== null && right !== undefined && right !== null
    ? String(left) === String(right)
    : false
}

function isOwner(user, document, ownerField = 'reporterId') {
  if (!user || !document) {
    return false
  }
  return sameId(user._id, document[ownerField])
}

// Students may edit or delete only reports they created; admins may manage any.
function canManageItem(user, item) {
  if (!hasPermission(user, PERMISSIONS.BROWSE_ITEMS)) {
    return false
  }
  return isAdmin(user) || isOwner(user, item, 'reporterId')
}

// A claim is visible to its claimant, to the reporter of the claimed item, and
// to administrators. Other students cannot read it.
function canViewClaim(user, claim, item) {
  if (!claim) {
    return false
  }
  if (hasPermission(user, PERMISSIONS.VIEW_ANY_CLAIM)) {
    return true
  }
  if (!hasPermission(user, PERMISSIONS.VIEW_OWN_CLAIMS)) {
    return false
  }
  return sameId(user._id, claim.claimantId) || isOwner(user, item, 'reporterId')
}

// Only administrators decide claim outcomes.
function canDecideClaim(user) {
  return hasPermission(user, PERMISSIONS.DECIDE_CLAIM)
}

// Students claim items reported by someone else, and never their own report.
function canSubmitClaim(user, item) {
  if (!hasPermission(user, PERMISSIONS.CREATE_CLAIM) || !item) {
    return false
  }
  if (isAdmin(user)) {
    return true
  }
  return !isOwner(user, item, 'reporterId') && item.status === 'active'
}

module.exports = {
  ROLES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  AccessDeniedError,
  getUserRole,
  isValidRole,
  isAdmin,
  permissionsFor,
  hasPermission,
  assertPermission,
  sameId,
  isOwner,
  canManageItem,
  canViewClaim,
  canDecideClaim,
  canSubmitClaim,
}
