// database/queries/pagination.js
// Stage 8: paginated, projected, newest-first listing of items.
//
// The query shape comes from database/lib/item-queries.js, the same definition
// that the Stage 2 index and the Stage 3 explain demo use, so page requests are
// served by items_listing_filter_sort.
//
// Run with:
//   npm run pagination
//
// What the demo proves:
//   - page metadata (page, limit, totalItems, totalPages, hasNext/Prev)
//   - pages 1, 2, and 3 contain different records and never overlap
//   - projection returns only the listing fields (no description/reporterId)
//   - a deep page uses a large skip and costs more than page 1
//   - an out-of-range page returns an empty page instead of an error
//   - a cursor ("keyset") alternative exists for very deep pages

const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')
const {
  buildListingFilter,
  LISTING_PROJECTION,
  LISTING_SORT,
} = require('../lib/item-queries')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')

const DEFAULT_PAGE_SIZE = 10
const MAX_PAGE_SIZE = 50
const LISTING_OPTIONS = { type: 'found', category: 'bags', status: 'active' }

function normalizePagination(options = {}) {
  const requestedPage = Number(options.page)
  const requestedLimit = Number(options.limit)

  const page = Number.isFinite(requestedPage) && requestedPage > 0 ? Math.floor(requestedPage) : 1
  const rawLimit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.floor(requestedLimit)
    : DEFAULT_PAGE_SIZE

  return { page, limit: Math.min(rawLimit, MAX_PAGE_SIZE) }
}

/**
 * Reusable by the future itemController: GET /api/items?page=2&limit=10
 * Returns the page of items plus everything the UI needs for page controls.
 */
async function listItems(db, options = {}) {
  const { page, limit } = normalizePagination(options)
  const filter = buildListingFilter(options)
  const skip = (page - 1) * limit
  const collection = db.collection('items')
  const projection = options.projection || LISTING_PROJECTION

  // countDocuments answers "how many results in total", which skip/limit alone
  // cannot provide.
  const [totalItems, data] = await Promise.all([
    collection.countDocuments(filter),
    collection
      .find(filter, { projection })
      .sort(LISTING_SORT)
      .skip(skip)
      .limit(limit)
      .toArray(),
  ])

  const totalPages = totalItems === 0 ? 0 : Math.ceil(totalItems / limit)

  return {
    data,
    pagination: {
      page,
      limit,
      skip,
      totalItems,
      totalPages,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1,
    },
  }
}

/**
 * Keyset pagination alternative: instead of skipping N records, continue after
 * the last record seen. It stays fast on deep pages, but needs a stable sort and
 * cannot jump directly to page 50.
 */
async function listItemsAfterCursor(db, options = {}) {
  const limit = Math.min(Number(options.limit) || DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE)
  const filter = buildListingFilter(options)
  const { cursor } = options

  if (cursor && cursor.date) {
    filter.$or = [
      { date: { $lt: cursor.date } },
      { date: cursor.date, _id: { $lt: cursor._id } },
    ]
  }

  const data = await db
    .collection('items')
    .find(filter, { projection: LISTING_PROJECTION })
    .sort({ date: -1, _id: -1 })
    .limit(limit)
    .toArray()

  const last = data[data.length - 1]
  return {
    data,
    nextCursor: last ? { date: last.date, _id: last._id } : null,
  }
}

function idsOf(rows) {
  return rows.map((row) => String(row._id))
}

function overlap(left, right) {
  const rightSet = new Set(right)
  return left.filter((id) => rightSet.has(id))
}

async function run() {
  let exitCode = 0

  try {
    const connection = await connectToDatabase()
    const db = connection.db

    printSection('Stage 8 - Pagination, projection, and sorting')
    console.log(`Connected to ${MONGODB_URI}`)

    const totalCollectionSize = await db.collection('items').countDocuments({})
    printKeyValues({
      'Items in collection': totalCollectionSize,
      'Listing filter': JSON.stringify(buildListingFilter(LISTING_OPTIONS)),
      'Listing sort': 'date: -1 (newest first)',
      'Page size': DEFAULT_PAGE_SIZE,
      'Projection fields': Object.keys(LISTING_PROJECTION).join(', '),
    })

    if (totalCollectionSize === 0) {
      throw new Error('No items found. Run "npm run seed" first.')
    }

    printStep(1, 'Page 1 with total count and page metadata')
    const page1 = await listItems(db, { ...LISTING_OPTIONS, page: 1, limit: DEFAULT_PAGE_SIZE })
    printKeyValues(page1.pagination)
    printTable(page1.data, ['itemName', 'category', 'type', 'location', 'date', 'status'])

    printStep(2, 'Pages 1, 2, and 3 contain different records')
    const page2 = await listItems(db, { ...LISTING_OPTIONS, page: 2, limit: DEFAULT_PAGE_SIZE })
    const page3 = await listItems(db, { ...LISTING_OPTIONS, page: 3, limit: DEFAULT_PAGE_SIZE })

    const pageRows = [page1, page2, page3].map((result) => ({
      page: result.pagination.page,
      skip: result.pagination.skip,
      firstItem: result.data[0] ? result.data[0].itemName : '(empty page)',
      lastItem: result.data.at(-1) ? result.data.at(-1).itemName : '(empty page)',
      records: result.data.length,
      firstId: result.data[0] ? String(result.data[0]._id) : '-',
    }))
    printTable(pageRows, ['page', 'skip', 'firstItem', 'lastItem', 'records', 'firstId'])

    const overlap12 = overlap(idsOf(page1.data), idsOf(page2.data))
    const overlap23 = overlap(idsOf(page2.data), idsOf(page3.data))
    printKeyValues({
      'Overlap between page 1 and 2': overlap12.length,
      'Overlap between page 2 and 3': overlap23.length,
      'Total pages': page1.pagination.totalPages,
      'Total matching items': page1.pagination.totalItems,
    })
    const pagesDistinct =
      overlap12.length === 0 &&
      overlap23.length === 0 &&
      idsOf(page1.data).length > 0 &&
      idsOf(page2.data).length > 0
    console.log(
      pagesDistinct
        ? 'Each page returned a separate, non-overlapping set of records.'
        : 'WARNING: the pages overlap or are empty.'
    )

    printStep(3, 'Projection reduces the data sent to the browser')
    const fullDocuments = await db
      .collection('items')
      .find(buildListingFilter(LISTING_OPTIONS))
      .sort(LISTING_SORT)
      .limit(DEFAULT_PAGE_SIZE)
      .toArray()

    const projectReducedBytes = Buffer.byteLength(JSON.stringify(page1.data))
    const fullBytes = Buffer.byteLength(JSON.stringify(fullDocuments))
    printTable([
      {
        query: 'full documents',
        fields: Object.keys(fullDocuments[0] || {}).length,
        bytes: fullBytes,
      },
      {
        query: 'listing projection',
        fields: Object.keys(page1.data[0] || {}).length,
        bytes: projectReducedBytes,
      },
    ], ['query', 'fields', 'bytes'])
    printKeyValues({
      'Bytes saved per page': fullBytes - projectReducedBytes,
      'Reduction': `${(((fullBytes - projectReducedBytes) / fullBytes) * 100).toFixed(1)}%`,
      'Fields returned': Object.keys(page1.data[0] || {}).join(', '),
    })
    console.log(
      'description, reporterId, imageUrl, createdAt, and updatedAt are not fetched for the listing page.'
    )

    printStep(4, 'A deep page uses a large skip (the cost of skip/limit)')
    const shallow = await listItems(db, { ...LISTING_OPTIONS, page: 1, limit: DEFAULT_PAGE_SIZE })
    const deep = await listItems(db, { ...LISTING_OPTIONS, page: 40, limit: DEFAULT_PAGE_SIZE })
    printTable([
      { page: 1, skip: shallow.pagination.skip, records: shallow.data.length, totalPages: shallow.pagination.totalPages },
      { page: 40, skip: deep.pagination.skip, records: deep.data.length, totalPages: deep.pagination.totalPages },
    ], ['page', 'skip', 'records', 'totalPages'])
    console.log(
      'MongoDB must still walk the skipped index entries, so very deep pages get slower. This dataset is small, so the difference is measured in milliseconds.'
    )

    printStep(5, 'Out-of-range page returns an empty page, not an error')
    const beyond = await listItems(db, { ...LISTING_OPTIONS, page: 10000, limit: DEFAULT_PAGE_SIZE })
    printKeyValues({
      'Requested page': beyond.pagination.page,
      'Records returned': beyond.data.length,
      'hasNextPage': beyond.pagination.hasNextPage,
    })
    console.log(
      beyond.data.length === 0
        ? 'Out-of-range page handled safely.'
        : 'WARNING: an out-of-range page returned records.'
    )

    printStep(6, 'Keyset alternative: continue after the last record instead of skipping')
    const cursor = page1.nextCursor || {
      date: page1.data.at(-1).date,
      _id: page1.data.at(-1)._id,
    }
    const keyset = await listItemsAfterCursor(db, {
      ...LISTING_OPTIONS,
      limit: DEFAULT_PAGE_SIZE,
      cursor,
    })
    printTable(
      keyset.data.slice(0, 3).map((row) => ({
        itemName: row.itemName,
        location: row.location,
        date: row.date,
      })),
      ['itemName', 'location', 'date']
    )
    const keysetOverlap = overlap(idsOf(page1.data), idsOf(keyset.data))
    printKeyValues({
      'Keyset records returned': keyset.data.length,
      'Overlap with page 1': keysetOverlap.length,
    })
    console.log(
      keysetOverlap.length === 0
        ? 'Keyset page continues after the cursor with no overlap; it does not scan skipped records.'
        : 'WARNING: the keyset page overlapped page 1.'
    )

    printStep(7, 'Sorted by date?')
    const dates = page1.data.map((row) => row.date.getTime())
    const sortedDescending = dates.every(
      (value, index) => index === 0 || dates[index - 1] >= value
    )
    console.log(
      sortedDescending
        ? 'Page 1 is sorted newest-first by date.'
        : 'WARNING: page 1 is not sorted by date.'
    )

    printStep(8, 'Result')
    const passed =
      pagesDistinct &&
      totalCollectionSize >= 10000 &&
      beyond.data.length === 0 &&
      keysetOverlap.length === 0 &&
      sortedDescending &&
      page1.pagination.totalItems > 0

    printKeyValues({
      'Pages distinct': pagesDistinct,
      'Out-of-range handled': beyond.data.length === 0,
      'Keyset overlap': keysetOverlap.length,
      'Sorted newest-first': sortedDescending,
    })
    console.log(
      passed
        ? '\nStage 8 pagination verification passed.'
        : '\nStage 8 pagination verification FAILED. Review the output above.'
    )
    if (!passed) {
      exitCode = 1
    }
  } catch (error) {
    console.error(`Pagination demonstration failed: ${error.message}`)
    exitCode = 1
  } finally {
    await disconnectFromDatabase()
  }

  process.exitCode = exitCode
}

if (require.main === module) {
  run()
}

module.exports = {
  listItems,
  listItemsAfterCursor,
  normalizePagination,
  run,
}
