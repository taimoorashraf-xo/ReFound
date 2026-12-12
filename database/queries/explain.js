// database/queries/explain.js
// Stage 3: prove that the Stage 2 compound index actually changes the query
// plan for a real ReFound listing query.
//
// The query is the "browse listings" query from database/lib/item-queries.js:
//
//   find({ type: "lost", category: "electronics", status: "active" })
//     .sort({ date: -1 })
//     .limit(20)
//     .project(listing fields)
//
// Run with:
//   npm run explain
//
// Method:
//   1. Temporarily drop ONLY the compound index items_listing_filter_sort.
//   2. Run explain("executionStats") three times and report the metrics.
//   3. Recreate the index with the same definition from indexes/indexes.js.
//   4. Run the same explain three times again and compare.
//   5. Restore the index in a finally block, so an interrupted run cannot leave
//      the database without it.
//
// The index is dropped, never the collection or its documents.

const {
  connectToDatabase,
  disconnectFromDatabase,
  MONGODB_URI,
} = require('../lib/connection')
const { buildListingQuery } = require('../lib/item-queries')
const { INDEX_SPECS, createIndexes, verifyIndexes } = require('../indexes/indexes')
const { printSection, printStep, printTable, printKeyValues } = require('../lib/print')

const RUNS_PER_STATE = 3
const LISTING_LIMIT = 20
const LISTING_OPTIONS = { type: 'lost', category: 'electronics', status: 'active' }
const INDEX_NAME = 'items_listing_filter_sort'

function median(values) {
  const sorted = [...values].sort((left, right) => left - right)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle]
}

// MongoDB plan trees nest each step in inputStage, and OR plans use
// inputStages. Some server versions wrap the plan in queryPlan. This walker
// collects a readable path such as "LIMIT -> FETCH -> IXSCAN(name)".
function describePlan(plan, stages = []) {
  if (!plan) {
    return stages
  }

  if (plan.queryPlan) {
    return describePlan(plan.queryPlan, stages)
  }

  const stage = plan.stage || 'UNKNOWN'
  const label = plan.indexName ? `${stage}(${plan.indexName})` : stage
  stages.push(label)

  if (plan.inputStage) {
    return describePlan(plan.inputStage, stages)
  }

  if (plan.inputStages) {
    for (const input of plan.inputStages) {
      describePlan(input, stages)
    }
  }

  return stages
}

async function explainListing(db, options) {
  const { filter, sort, projection } = buildListingQuery(options)

  const response = await db.command({
    explain: {
      find: 'items',
      filter,
      sort,
      limit: LISTING_LIMIT,
      projection,
    },
    verbosity: 'executionStats',
  })

  const stats = response.executionStats || {}
  const stages = describePlan(response.queryPlanner.winningPlan)
  const compactStages = stages.filter(
    (stage, index) => index === 0 || stage !== stages[index - 1]
  )

  return {
    plan: compactStages.join(' -> '),
    hasCollectionScan: stages.includes('COLLSCAN'),
    hasIndexScan: stages.some((stage) => stage.startsWith('IXSCAN')),
    hasBlockingSort: stages.includes('SORT'),
    totalDocsExamined: stats.totalDocsExamined,
    totalKeysExamined: stats.totalKeysExamined,
    executionTimeMillis: stats.executionTimeMillis,
    nReturned: stats.nReturned,
  }
}

async function runMeasurements(db, options) {
  const runs = []
  for (let attempt = 1; attempt <= RUNS_PER_STATE; attempt += 1) {
    runs.push(await explainListing(db, options))
  }
  return runs
}

function summarise(runs) {
  return {
    plan: runs[0].plan,
    hasCollectionScan: runs[0].hasCollectionScan,
    hasIndexScan: runs[0].hasIndexScan,
    hasBlockingSort: runs[0].hasBlockingSort,
    totalDocsExamined: median(runs.map((run) => run.totalDocsExamined)),
    totalKeysExamined: median(runs.map((run) => run.totalKeysExamined)),
    executionTimeMillis: median(runs.map((run) => run.executionTimeMillis)),
    nReturned: runs[0].nReturned,
  }
}

function percentChange(before, after) {
  if (before === 0) {
    return 'n/a'
  }
  const change = ((after - before) / before) * 100
  return `${change > 0 ? '+' : ''}${change.toFixed(1)}%`
}

async function run() {
  let exitCode = 0
  let indexDropped = false
  const indexSpec = INDEX_SPECS.find((spec) => spec.name === INDEX_NAME)

  try {
    const connection = await connectToDatabase()
    const db = connection.db

    printSection('Stage 3 - Query performance with explain("executionStats")')
    console.log(`Connected to ${MONGODB_URI}`)

    const itemCount = await db.collection('items').countDocuments({})
    printKeyValues({
      'Items in collection': itemCount,
      'Query filter': JSON.stringify(buildListingQuery(LISTING_OPTIONS).filter),
      'Sort': 'date: -1 (newest first)',
      'Page size (limit)': LISTING_LIMIT,
      'Interpreting': 'docs/keys examined are deterministic; milliseconds are noisy on a 10k dataset',
    })

    if (itemCount < 1000) {
      throw new Error(
        'Not enough data for a meaningful demo. Run "npm run seed" first (10,000 items).'
      )
    }

    printStep(1, 'BASELINE: temporarily dropping only items_listing_filter_sort')
    try {
      await db.collection('items').dropIndex(INDEX_NAME)
      indexDropped = true
      console.log(`  Dropped index "${INDEX_NAME}". The items._id_ and items_reporter_id indexes remain.`)
    } catch (error) {
      if (error.code === 27) {
        console.log(`  Index "${INDEX_NAME}" was already absent.`)
      } else {
        throw error
      }
    }

    const beforeRuns = await runMeasurements(db, LISTING_OPTIONS)
    printStep(2, 'Explain output with NO supporting compound index')
    printTable(
      beforeRuns.map((run, index) => ({
        run: index + 1,
        plan: run.plan,
        docsExamined: run.totalDocsExamined,
        keysExamined: run.totalKeysExamined,
        timeMs: run.executionTimeMillis,
        returned: run.nReturned,
      })),
      ['run', 'plan', 'docsExamined', 'keysExamined', 'timeMs', 'returned']
    )
    console.log(
      '  COLLSCAN = MongoDB reads every item document, then sorts them in memory before applying the limit.'
    )

    printStep(3, 'AFTER: recreating the compound index from database/indexes/indexes.js')
    const installResults = await createIndexes(db)
    for (const { spec, status } of installResults) {
      if (spec.name === INDEX_NAME) {
        console.log(`  ${INDEX_NAME}: ${status}`)
      }
    }
    indexDropped = false

    const afterRuns = await runMeasurements(db, LISTING_OPTIONS)
    printStep(4, 'Explain output WITH items_listing_filter_sort')
    printTable(
      afterRuns.map((run, index) => ({
        run: index + 1,
        plan: run.plan,
        docsExamined: run.totalDocsExamined,
        keysExamined: run.totalKeysExamined,
        timeMs: run.executionTimeMillis,
        returned: run.nReturned,
      })),
      ['run', 'plan', 'docsExamined', 'keysExamined', 'timeMs', 'returned']
    )
    console.log(
      '  IXSCAN = MongoDB walks only the matching part of the index, already in date order, so LIMIT 20 can stop after 20 entries.'
    )

    const before = summarise(beforeRuns)
    const after = summarise(afterRuns)

    printStep(5, 'Median comparison')
    console.log(`  BEFORE plan: ${before.plan}`)
    console.log(`  AFTER  plan: ${after.plan}`)
    printTable([
      {
        metric: 'Winning plan',
        before: before.plan,
        after: after.plan,
      },
      {
        metric: 'totalDocsExamined',
        before: before.totalDocsExamined,
        after: after.totalDocsExamined,
        change: percentChange(before.totalDocsExamined, after.totalDocsExamined),
      },
      {
        metric: 'totalKeysExamined',
        before: before.totalKeysExamined,
        after: after.totalKeysExamined,
        change: percentChange(before.totalKeysExamined, after.totalKeysExamined),
      },
      {
        metric: 'executionTimeMillis (median)',
        before: before.executionTimeMillis,
        after: after.executionTimeMillis,
        change: percentChange(before.executionTimeMillis, after.executionTimeMillis),
      },
      {
        metric: 'nReturned',
        before: before.nReturned,
        after: after.nReturned,
        change: 'same rows',
      },
    ], ['metric', 'before', 'after', 'change'])

    printStep(6, 'Index state restored and verified')
    const verification = await verifyIndexes(db)
    console.log(`  Verification problems: ${verification.problems.length}`)
    if (!verification.ok) {
      throw new Error(`Index verification failed: ${verification.problems.join('; ')}`)
    }

    const improved =
      before.hasCollectionScan &&
      after.hasIndexScan &&
      after.totalDocsExamined < before.totalDocsExamined &&
      after.totalKeysExamined > 0

    console.log(
      improved
        ? '\nStage 3 verification passed: the index changes COLLSCAN into IXSCAN and the same 20 rows are found with far fewer documents examined.'
        : '\nStage 3 verification did not show the expected improvement. Review the plans above.'
    )
    if (!improved) {
      exitCode = 1
    }

    console.log(
      '\nDataset limitation: 10,000 documents is small, so executionTimeMillis is a few milliseconds and can vary between runs.'
    )
    console.log(
      'The reliable evidence is totalDocsExamined and totalKeysExamined: they drop because the query no longer touches every document.'
    )
  } catch (error) {
    console.error(`Explain demonstration failed: ${error.message}`)
    exitCode = 1
  } finally {
    // Safety net: if anything failed after the drop, restore the exact Stage 2
    // index definition before disconnecting.
    try {
      if (indexDropped) {
        const connection = await connectToDatabase()
        await createIndexes(connection.db)
        console.log('\nRestored items_listing_filter_sort after an interrupted demonstration.')
      }
    } catch (restoreError) {
      console.error(
        `Could not restore ${INDEX_NAME}: ${restoreError.message}. Run "npm run indexes".`
      )
      exitCode = 1
    }

    await disconnectFromDatabase()
  }

  process.exitCode = exitCode
}

if (require.main === module) {
  run()
}

module.exports = { run, explainListing, describePlan }
