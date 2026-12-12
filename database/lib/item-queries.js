// database/lib/item-queries.js
// The single definition of the ReFound "browse listings" query shape.
//
// Stage 2 chooses indexes from this file, Stage 3 explains it, and Stage 8
// paginates it. Keeping the filter, sort, and projection here means the index
// (type + category + status + date) cannot silently drift away from the query
// the application actually runs.

const { COLLECTION_VALIDATORS } = require('../schema/validators')

const ITEM_CATEGORIES = COLLECTION_VALIDATORS.items.$jsonSchema.properties.category.enum
const ITEM_TYPES = COLLECTION_VALIDATORS.items.$jsonSchema.properties.type.enum
const ITEM_STATUSES = COLLECTION_VALIDATORS.items.$jsonSchema.properties.status.enum

// Fields the listing cards need. Anything else (description, reporterId) is
// fetched only on the item details page, so the list stays small.
const LISTING_PROJECTION = {
  _id: 1,
  itemName: 1,
  category: 1,
  type: 1,
  location: 1,
  date: 1,
  status: 1,
}

// Newest reports first, matching the default order of every listing page.
const LISTING_SORT = { date: -1 }

function assertEnum(value, allowed, label) {
  if (value === undefined || value === null) {
    return
  }
  if (!allowed.includes(value)) {
    throw new Error(
      `Invalid ${label} "${value}". Allowed values: ${allowed.join(', ')}`
    )
  }
}

/**
 * Builds the filter used by GET /api/items (future itemController).
 *
 * The browse UI always sends `type` (Lost Items / Found Items pages) and
 * defaults `status` to "active". `category` is optional in the UI, but the
 * listing query used for index/explain/pagination demos always includes it so
 * the compound index covers filter + sort completely.
 */
function buildListingFilter(options = {}) {
  const { type, category, status = 'active' } = options

  assertEnum(type, ITEM_TYPES, 'item type')
  assertEnum(category, ITEM_CATEGORIES, 'item category')
  assertEnum(status, ITEM_STATUSES, 'item status')

  const filter = {}

  if (type) {
    filter.type = type
  }
  if (category) {
    filter.category = category
  }
  if (status) {
    filter.status = status
  }

  return filter
}

function buildListingQuery(options = {}) {
  return {
    filter: buildListingFilter(options),
    sort: LISTING_SORT,
    projection: LISTING_PROJECTION,
  }
}

module.exports = {
  ITEM_CATEGORIES,
  ITEM_TYPES,
  ITEM_STATUSES,
  LISTING_PROJECTION,
  LISTING_SORT,
  buildListingFilter,
  buildListingQuery,
}
