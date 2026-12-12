// database/queries/aggregation.js
// Stage 4: reusable aggregation pipelines for the ReFound dashboard.
//
// Each pipeline is exported as a plain function that returns an array, so the
// future adminController can run exactly the same pipeline through Mongoose or
// the native driver. The demo runner at the bottom only handles connecting and
// printing; it contains no query logic of its own.
//
// Pipelines:
//   itemsByCategoryAndTypePipeline  lost/found counts per category
//   claimsByStatusPipeline         pending/approved/rejected counts
//   recoveryStatisticsPipeline     active/claimed/recovered + recovery rate
//   categoryRecoveryPipeline       recovery rate per category
//   itemsWithClaimsPipeline        $lookup items -> claims
//   adminClaimReviewPipeline       $lookup claims -> items -> claimants
//
// Run with:
//   npm run aggregation

const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')

// ---------------------------------------------------------------------------
// Pipelines (reusable)
// ---------------------------------------------------------------------------

// "How many lost and found items exist in each category?"
// $match narrows to one type when the dashboard asks for it, $group counts,
// and $sort makes the chart order stable.
function itemsByCategoryAndTypePipeline(options = {}) {
  const { type } = options
  const pipeline = []

  if (type) {
    pipeline.push({ $match: { type } })
  }

  pipeline.push(
    { $group: { _id: { category: '$category', type: '$type' }, count: { $sum: 1 } } },
    {
      $project: {
        _id: 0,
        category: '$_id.category',
        type: '$_id.type',
        count: 1,
      },
    },
    { $sort: { category: 1, type: 1, count: -1 } }
  )

  return pipeline
}

// "How many claims are pending, approved, or rejected?"
function claimsByStatusPipeline() {
  return [
    { $group: { _id: '$status', count: { $sum: 1 } } },
    { $project: { _id: 0, status: '$_id', count: 1 } },
    { $sort: { count: -1, status: 1 } },
  ]
}

// "What percentage of reports are recovered?"
// $group with $cond counts each status in one pass; $project computes the rate.
function recoveryStatisticsPipeline() {
  return [
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        active: { $sum: { $cond: [{ $eq: ['$status', 'active'] }, 1, 0] } },
        claimed: { $sum: { $cond: [{ $eq: ['$status', 'claimed'] }, 1, 0] } },
        recovered: { $sum: { $cond: [{ $eq: ['$status', 'recovered'] }, 1, 0] } },
      },
    },
    {
      $project: {
        _id: 0,
        total: 1,
        active: 1,
        claimed: 1,
        recovered: 1,
        recoveryRate: { $round: [{ $divide: ['$recovered', '$total'] }, 4] },
      },
    },
  ]
}

// Per-category recovery statistics for the admin dashboard table.
function categoryRecoveryPipeline() {
  return [
    {
      $group: {
        _id: '$category',
        total: { $sum: 1 },
        recovered: { $sum: { $cond: [{ $eq: ['$status', 'recovered'] }, 1, 0] } },
      },
    },
    {
      $project: {
        _id: 0,
        category: '$_id',
        total: 1,
        recovered: 1,
        recoveryRate: { $round: [{ $divide: ['$recovered', '$total'] }, 4] },
      },
    },
    { $sort: { recoveryRate: -1, category: 1 } },
  ]
}

// "Show claimed items together with their claims."
// $lookup is the aggregation equivalent of a SQL LEFT JOIN: it matches
// items._id against claims.itemId and collects the matching claims in an array.
function itemsWithClaimsPipeline(options = {}) {
  const { status = 'claimed', limit = 8 } = options

  return [
    { $match: { status } },
    {
      $lookup: {
        from: 'claims',
        localField: '_id',
        foreignField: 'itemId',
        as: 'claims',
      },
    },
    { $addFields: { claimCount: { $size: '$claims' } } },
    { $sort: { claimCount: -1, date: -1 } },
    { $limit: limit },
    {
      $project: {
        _id: 1,
        itemName: 1,
        category: 1,
        type: 1,
        location: 1,
        date: 1,
        status: 1,
        claimCount: 1,
        claims: {
          $map: {
            input: '$claims',
            as: 'claim',
            in: {
              status: '$$claim.status',
              createdAt: '$$claim.createdAt',
            },
          },
        },
      },
    },
  ]
}

// Administrator claim review screen: claims joined to their item and claimant.
// `status` may be omitted to review every claim; `skip`/`limit` add pagination.
function adminClaimReviewPipeline(options = {}) {
  const { status = 'pending', limit = 8, skip = 0 } = options
  const pipeline = []

  if (status) {
    pipeline.push({ $match: { status } })
  }

  pipeline.push({ $sort: { createdAt: -1 } })

  if (skip > 0) {
    pipeline.push({ $skip: skip })
  }

  pipeline.push(
    { $limit: limit },
    {
      $lookup: {
        from: 'items',
        localField: 'itemId',
        foreignField: '_id',
        as: 'item',
      },
    },
    { $unwind: '$item' },
    {
      $lookup: {
        from: 'users',
        localField: 'claimantId',
        foreignField: '_id',
        as: 'claimant',
      },
    },
    { $unwind: '$claimant' },
    {
      $project: {
        _id: 1,
        status: 1,
        createdAt: 1,
        explanation: 1,
        item: {
          _id: '$item._id',
          itemName: '$item.itemName',
          category: '$item.category',
          location: '$item.location',
          itemStatus: '$item.status',
        },
        claimant: {
          _id: '$claimant._id',
          name: '$claimant.name',
          email: '$claimant.email',
        },
      },
    }
  )

  return pipeline
}

// ---------------------------------------------------------------------------
// Demo runner
// ---------------------------------------------------------------------------

async function aggregate(db, collection, pipeline) {
  return db.collection(collection).aggregate(pipeline, { allowDiskUse: true }).toArray()
}

async function runAggregationDemo(options = {}) {
  const log = options.log !== false
  const connection = await connectToDatabase()
  const db = connection.db

  try {
    const itemCount = await db.collection('items').countDocuments({})
    if (itemCount === 0) {
      throw new Error('No items found. Run "npm run seed" before the aggregation demo.')
    }

    const results = {}

    results.itemsByCategoryAndType = await aggregate(
      db,
      'items',
      itemsByCategoryAndTypePipeline()
    )
    results.claimsByStatus = await aggregate(db, 'claims', claimsByStatusPipeline())
    results.recoveryStatistics = await aggregate(db, 'items', recoveryStatisticsPipeline())
    results.categoryRecovery = await aggregate(db, 'items', categoryRecoveryPipeline())
    results.itemsWithClaims = await aggregate(
      db,
      'items',
      itemsWithClaimsPipeline({ status: 'claimed', limit: 8 })
    )
    results.adminClaimReview = await aggregate(
      db,
      'claims',
      adminClaimReviewPipeline({ status: 'pending', limit: 8 })
    )

    if (!log) {
      return results
    }

    printSection('Stage 4 - Aggregation pipelines')
    console.log(`Connected to ${MONGODB_URI}`)

    printStep(1, 'Lost and found items grouped by category  ($match, $group, $sort)')
    printTable(
      results.itemsByCategoryAndType.map((row) => ({
        category: row.category,
        type: row.type,
        count: row.count,
      }))
    )

    const claimTotal = results.claimsByStatus.reduce((sum, row) => sum + row.count, 0)
    printStep(2, 'Claims grouped by status  ($group, $project, $sort)')
    printTable(
      results.claimsByStatus.map((row) => ({
        status: row.status,
        count: row.count,
        percentage: claimTotal > 0 ? `${((row.count / claimTotal) * 100).toFixed(1)}%` : '0%',
      })),
      ['status', 'count', 'percentage']
    )
    printKeyValues({ 'Total claims': claimTotal })

    printStep(3, 'Recovery statistics  ($group with $cond, $project, $divide, $round)')
    const recovery = results.recoveryStatistics[0] || {}
    printKeyValues({
      'Total items': recovery.total,
      'Active': recovery.active,
      'Claimed': recovery.claimed,
      'Recovered': recovery.recovered,
      'Recovery rate': `${((recovery.recoveryRate || 0) * 100).toFixed(2)}%`,
    })

    printStep(4, 'Recovery rate per category  ($group, $project, $sort)')
    printTable(
      results.categoryRecovery.map((row) => ({
        category: row.category,
        total: row.total,
        recovered: row.recovered,
        recoveryRate: `${(row.recoveryRate * 100).toFixed(2)}%`,
      }))
    )

    printStep(5, 'Items joined to their claims with $lookup')
    printTable(
      results.itemsWithClaims.map((row) => ({
        itemName: row.itemName,
        category: row.category,
        itemStatus: row.status,
        claimCount: row.claimCount,
        claimStatuses: row.claims.map((claim) => claim.status).join(', '),
      })),
      ['itemName', 'category', 'itemStatus', 'claimCount', 'claimStatuses']
    )

    printStep(6, 'Admin claim review: claims joined to item and claimant (two $lookup stages)')
    printTable(
      results.adminClaimReview.map((row) => ({
        itemName: row.item.itemName,
        itemStatus: row.item.itemStatus,
        claimant: row.claimant.name,
        claimStatus: row.status,
        createdAt: row.createdAt,
      })),
      ['itemName', 'itemStatus', 'claimant', 'claimStatus', 'createdAt']
    )

    printStep(7, 'Result')
    console.log(
      'All six pipelines ran against the live collections. The same functions can be called from adminController.'
    )
    console.log(
      '$lookup performs the join on the server, so the browser receives one ready-to-render document instead of separate item, claim, and user requests.'
    )

    return results
  } finally {
    await disconnectFromDatabase()
  }
}

if (require.main === module) {
  runAggregationDemo().catch((error) => {
    console.error(`Aggregation demonstration failed: ${error.message}`)
    process.exitCode = 1
  })
}

module.exports = {
  itemsByCategoryAndTypePipeline,
  claimsByStatusPipeline,
  recoveryStatisticsPipeline,
  categoryRecoveryPipeline,
  itemsWithClaimsPipeline,
  adminClaimReviewPipeline,
  runAggregationDemo,
}
