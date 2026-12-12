# ReFound - ADBMS Requirements, Design, and Implementation Log

This document is the design log for the ReFound database layer. It explains
every mandatory ADBMS requirement, the design decisions behind it, the file that
implements it, how to run the demonstration, and the actual measured results.

It is written so that a BSCS student can explain the project during a viva:
beginner-friendly wording, but with the proper technical terms.

**Current status: ADBMS Stages 1-8 are complete and verified.** The frontend and
the full REST application are intentionally not built yet. The database layer is
ready for them.

The local MongoDB instance runs as a single-node replica set `rs0` with a
writable primary, so multi-document transactions work without changing the
configuration. MongoDB Atlas is not used.

---

## 1. Local environment

| Item | Value |
| --- | --- |
| MongoDB URI | `mongodb://127.0.0.1:27017/refound` |
| Database | `refound` |
| Replica set | `rs0` (already configured; must not be changed) |
| Collections | `users`, `items`, `claims` |
| Server | MongoDB 9.0.8, local Windows installation |
| Data after seeding | 60 users, 10,000 items, 3,712 claims |

Verified at the end of the work:

```text
setName=rs0 primary=true
users count=60 validator=present level=strict action=error
  indexes: _id_, users_email_unique
items count=10000 validator=present level=strict action=error
  indexes: _id_, items_reporter_id, items_listing_filter_sort
claims count=3712 validator=present level=strict action=error
  indexes: _id_, claims_item_id, claims_claimant_status
```

---

## 2. Architecture: one reusable database layer, not eight demos

The requirement was that the eight features must not be isolated scripts that
the real application later replaces. The design therefore separates three
things:

| Layer | Location | Responsibility |
| --- | --- | --- |
| Shared plumbing | `database/lib/` | connection, email normalisation, temporary fixtures, console output |
| Reusable database logic | `database/lib/`, `database/queries/`, `database/indexes/` | query builders, pipelines, transaction helper, concurrency guard, role policy, indexes |
| Demonstrations | `database/queries/*.js`, `database/indexes/verify-indexes.js` | connect, run the reusable code, print evidence, clean up |

Examples of genuine reuse:

- `database/lib/item-queries.js` defines the listing filter, sort, and
  projection **once**. `database/indexes/indexes.js` chooses the compound index
  from it, `database/queries/explain.js` explains the same query, and
  `database/queries/pagination.js` paginates it.
- `database/lib/roles.js` is pure policy with no Express and no database code.
  `backend/middleware/auth.js` adapts it to Express middleware, and
  `database/queries/roles.js` tests the same functions against real documents.
- `database/queries/transactions.js` exports `approveClaimWithTransaction()`
  and `database/queries/concurrency.js` exports
  `attemptClaimWithReservation()`; the future `claimController` can call them
  directly instead of re-implementing transaction logic.
- `database/queries/aggregation.js` exports every pipeline as a function, so
  the future `adminController` runs exactly the pipelines shown in the demo.
- The seed script imports the enum lists from
  `database/schema/validators.js`, so generated data cannot drift away from the
  installed validators.

The future application imports these modules; it does not replace them.

---

## 3. Data model

### users

| Field | BSON type | Rules |
| --- | --- | --- |
| `_id` | ObjectId | required |
| `name` | string | required, 2-100 characters |
| `email` | string | required, valid email pattern, max 254, normalised to lowercase |
| `passwordHash` | string | required, 20-100 characters (bcrypt hash only) |
| `role` | string | required, enum: `student`, `admin` |
| `createdAt` | date | required |
| `updatedAt` | date | required |

`users.email` additionally has a **unique index**, so one email address can only
own one account.

### items

| Field | BSON type | Rules |
| --- | --- | --- |
| `_id` | ObjectId | required |
| `itemName` | string | required, 3-120 characters |
| `description` | string | required, 10-1000 characters |
| `category` | string | required, enum: `electronics`, `documents`, `keys`, `bags`, `other` |
| `type` | string | required, enum: `lost`, `found` |
| `location` | string | required, 2-120 characters |
| `date` | date | required (when the item was lost or found) |
| `status` | string | required, enum: `active`, `claimed`, `recovered` |
| `reporterId` | ObjectId | required, references `users._id` |
| `imageUrl` | string | optional, max 500 characters |
| `createdAt` | date | required |
| `updatedAt` | date | required |

### claims

| Field | BSON type | Rules |
| --- | --- | --- |
| `_id` | ObjectId | required |
| `itemId` | ObjectId | required, references `items._id` |
| `claimantId` | ObjectId | required, references `users._id` |
| `explanation` | string | required, 10-1000 characters |
| `status` | string | required, enum: `pending`, `approved`, `rejected` |
| `createdAt` | date | required |
| `updatedAt` | date | required |

### Relationships

- One **user** reports many **items** (`items.reporterId` -> `users._id`).
- One **item** receives many **claims** (`claims.itemId` -> `items._id`).
- One **user** submits many **claims** (`claims.claimantId` -> `users._id`).

MongoDB does not enforce foreign keys. Reference integrity is guaranteed by the
application flow (and by the seed script, which creates users before items and
items before claims). The validators enforce that reference fields are
ObjectIds.

### Design decisions explained simply

- **Three collections** keep users, items, and claims independent and make
  queries and aggregation straightforward. Embedding claims inside items would
  duplicate data and make status updates messy.
- **ObjectId references** are the normal MongoDB modelling choice and work with
  `$lookup` in Stage 4.
- **Enums** stop typos such as `role: "superadmin"` or `status: "waiting"`.
- **`additionalProperties: false`** rejects unexpected fields, so documents stay
  predictable.
- **`versionKey: false` in Mongoose** stops the internal `__v` field from
  violating the strict validator.
- **Passwords are never stored in plain text.** Only `passwordHash` exists.
  bcrypt hashing is added with login in the application phase.
- **Email uniqueness is an index concern** (Stage 2), while email format is a
  validation concern (Stage 1). Each job is handled by the right mechanism.

---

## 4. MongoDB validation vs Mongoose validation

This distinction comes up in almost every ADBMS viva.

| | MongoDB `$jsonSchema` validator | Mongoose schema validation |
| --- | --- | --- |
| Where it runs | Inside `mongod`, the database server | Inside the Node.js process, before the write is sent |
| Can be bypassed by | Nobody - every insert/update passes through it | Any client that writes directly (mongosh, another app) |
| Error style | `Document failed validation`, error code 121 | `ValidationError` with field-level messages |
| Purpose here | The real security/integrity boundary | A friendly second layer for API users and developers |

ReFound uses both, with matching rules. If a bug in the application forgets a
check, MongoDB still rejects the document. If MongoDB rejects a document,
Mongoose usually explains the problem first in readable language.

Example: the `users.role` enum is `student`/`admin` in
`database/schema/validators.js` and in `backend/models/User.js`. Installing the
validator twice is safe because the installer uses `collMod` on an existing
collection instead of recreating it.

---

## 5. Requirement 1: `$jsonSchema` validation

### What it does

MongoDB stores validators as collection metadata. Every insert and update is
checked against the JSON Schema before it is accepted. With
`validationAction: "error"`, an invalid write fails with error code 121.

### Why ReFound needs it

The database must not depend on the frontend or on one Node.js process for
correctness. Roles, item statuses, categories, and references have to be valid
even if data is inserted from `mongosh` or a future script.

### Collections and fields

All three collections. Rules include required fields, BSON types, string
lengths, email pattern, and enums for `users.role`, `items.category`,
`items.type`, `items.status`, `claims.status`.

### Files

| File | Role |
| --- | --- |
| `database/schema/validators.js` | defines and installs the three validators (idempotent) |
| `database/schema/verify-validators.js` | proves valid documents are accepted and invalid ones rejected |
| `backend/models/User.js`, `Item.js`, `Claim.js` | Mongoose models mirroring the same rules |

### Run it

```powershell
cd D:\ReFound\database
npm run validate
npm run verify:validators
```

### Actual verification results

```text
Validator installed on "users"
Validator installed on "items"
Validator installed on "claims"
All validators installed successfully.

Validators found on users, items, and claims.
  VALID users document accepted.
  VALID items document accepted.
  VALID claims document accepted.
  INVALID users rejected: Document failed validation
  INVALID items rejected: Document failed validation
  INVALID claims rejected: Document failed validation
Validator verification passed.
Temporary test documents removed.
```

### Viva explanation

`$jsonSchema` is a MongoDB collection validator. It describes required fields,
BSON types, enums, and length limits. `validationLevel: "strict"` means it
applies to inserts and updates; `validationAction: "error"` means a bad document
is refused with code 121 instead of only being logged. Running the installer
again is safe because it updates the existing validator with `collMod` and never
touches the stored documents.

---

## 6. Requirement 2: Indexes

### What it does

An index is a sorted data structure that lets MongoDB find documents without
reading every document. ReFound uses five indexes:

| Collection | Index name | Keys | Unique | Purpose |
| --- | --- | --- | --- | --- |
| users | `users_email_unique` | `email: 1` | yes | login/registration lookup and duplicate email rejection |
| items | `items_reporter_id` | `reporterId: 1` | no | student "My Reports" |
| items | `items_listing_filter_sort` | `type: 1, category: 1, status: 1, date: -1` | no | browse listings filtered and sorted newest-first |
| claims | `claims_item_id` | `itemId: 1` | no | all claims for one item |
| claims | `claims_claimant_status` | `claimantId: 1, status: 1, createdAt: -1` | no | "My Claims", optionally filtered by status |

The automatically created `_id_` index stays as well.

### Why ReFound needs it

- Without the unique email index, two accounts could register with the same
  address.
- Without the compound item index, every listing request reads all 10,000 items
  and sorts them in memory (Stage 3 measures this).
- Without the claim indexes, "claims for this item" and "my claims" would scan
  the whole claims collection.

### Why this field order (compound indexes)

A compound index can be used from left to right. Equality filters should come
first, then the field used for sorting:

- Listing query: `{ type, category, status }` (all equality) sorted by
  `date: -1` -> index `{ type: 1, category: 1, status: 1, date: -1 }`.
- My Claims query: `{ claimantId, status }` filtered and sorted by
  `createdAt: -1` -> index `{ claimantId: 1, status: 1, createdAt: -1 }`.

Swapping the order (for example putting `date` first) would stop MongoDB from
using the index for the equality filters, so the index would no longer match the
real query.

### Avoiding redundant indexes

- `items_reporter_id` is single-field on purpose: it supports a query that the
  compound listing index cannot serve (no `type` filter).
- `items_listing_filter_sort` already covers any query that filters by `type`
  alone (prefix rule), so no extra `{ type: 1 }` index was added.
- `claims_item_id` and `claims_claimant_status` support different prefixes, so
  neither duplicates the other.
- `npm run indexes` reports any unexpected index under "Indexes not managed by
  this script" instead of silently deleting it.

### Unique index and email normalisation

MongoDB compares index keys byte by byte, so `Ali@Campus.edu` and
`ali@campus.edu` are different values. ReFound handles this by normalising the
address **before every write**:

- `backend/models/User.js` uses `trim: true` and `lowercase: true`.
- `database/lib/email.js` exposes `normalizeEmail()` for seed and test scripts.
- The unique index is then a plain binary unique index on the canonical value.

This means duplicate detection works exactly for the stored form. The docs also
note the alternative: a case-insensitive collation index. It was not chosen
because every query would then have to repeat the same collation, which is easy
to forget. Normalising at the write boundary keeps queries simple.

Caveat worth stating in a viva: a direct `mongosh` insert that skips
normalisation can store a differently-cased address, because the validator only
checks the email *pattern*. That is why the normalisation helper and the
Mongoose options exist.

### Files

| File | Role |
| --- | --- |
| `database/indexes/indexes.js` | index definitions, idempotent installer, verification |
| `database/indexes/verify-indexes.js` | live proof of the indexes, E11000, and `IXSCAN` |
| `database/lib/email.js` | canonical email form |

### Run it

```powershell
cd D:\ReFound\database
npm run indexes
npm run verify:indexes
```

### Actual verification results

Installer run twice; second run:

```text
UNCHANGED    users.users_email_unique (already exists)
UNCHANGED    items.items_reporter_id (already exists)
UNCHANGED    items.items_listing_filter_sort (already exists)
UNCHANGED    claims.claims_item_id (already exists)
UNCHANGED    claims.claims_claimant_status (already exists)

Expected indexes      : 5
Verification problems : 0
Unmanaged indexes     : 0
All Stage 2 indexes verified successfully.
```

Duplicate email proof:

```text
Normalised email under test: duplicate.index.1797059321169@campus.refound
  First insert accepted  (_id=6b1cf2f982e5995f16f42869)
Rejected error code   : 11000
Rejected error name   : E11000 duplicate key error
Duplicate key pattern : {"email":1}
Duplicate key value   : {"email":"duplicate.index.1797059321169@campus.refound"}
Colliding index       : users_email_unique
  Second insert rejected by MongoDB, as required.

users count before test   : 60
users count after cleanup : 60
```

Email lookup plan:

```text
Winning plan        : EXPRESS_IXSCAN(users_email_unique)
Documents examined  : 1
Index keys examined : 1
Execution time (ms) : 3
```

`EXPRESS_IXSCAN` is the MongoDB 9 name for the simplified index-scan plan; it is
still an index scan, not a collection scan.

### Viva explanation

- **Single-field index**: one sorted list of one field, e.g. `reporterId`. It
  turns "find items reported by this student" into a direct lookup.
- **Compound index**: a sorted list of several fields in a fixed order. It can
  serve an equality filter on a prefix plus a sort on the next field.
- **Unique index**: like a normal index but MongoDB refuses a second document
  with the same key, raising `E11000 duplicate key error`.
- **Why the order matters**: the index is sorted by the first field, then the
  second inside equal first values, and so on. A query must use the leftmost
  fields to benefit.

---

## 7. Requirement 3: Query performance and `explain("executionStats")`

### What it does

`explain()` asks MongoDB to describe how it will execute a query instead of
just returning rows. With `verbosity: "executionStats"` it also reports what
actually happened: how many documents and index entries were examined, how long
it took, and how many documents were returned.

The demonstration runs the real ReFound listing query:

```javascript
find({ type: "lost", category: "electronics", status: "active" })
  .sort({ date: -1 })
  .limit(20)
  .project(listing fields)
```

It measures the query with the compound index removed, recreates the index, and
measures again.

### Why ReFound needs it

The listing page is the most frequently used screen. The viva asks for evidence
that the index matters, not just an assertion. `explain` provides that evidence
from the real dataset.

### Collections and fields

`items` collection, fields `type`, `category`, `status`, `date`, and the
projected listing fields.

### Files

| File | Role |
| --- | --- |
| `database/queries/explain.js` | drops/restores the compound index and compares explain output |
| `database/lib/item-queries.js` | defines the exact filter, sort, and projection |
| `database/indexes/indexes.js` | index definition that is restored afterwards |

### Run it

```powershell
cd D:\ReFound\database
npm run seed      # if the dataset is not present
npm run explain
```

The script drops and then recreates **only**
`items_listing_filter_sort`. It never drops the collection or any documents, and
a `finally` block restores the index even if the script fails.

### Actual verification results

Before (no supporting compound index):

```text
RUN  PLAN                                   DOCSEXAMINED  KEYSEXAMINED  TIMEMS  RETURNED
1    PROJECTION_SIMPLE -> SORT -> COLLSCAN  10000         0             12      20
2    PROJECTION_SIMPLE -> SORT -> COLLSCAN  10000         0             14      20
3    PROJECTION_SIMPLE -> SORT -> COLLSCAN  10000         0             14      20
```

After (index recreated):

```text
RUN  PLAN                                                                      DOCSEXAMINED  KEYSEXAMINED  TIMEMS  RETURNED
1    LIMIT -> PROJECTION_SIMPLE -> FETCH -> IXSCAN(items_listing_filter_sort)  20            20            2       20
2    LIMIT -> PROJECTION_SIMPLE -> FETCH -> IXSCAN(items_listing_filter_sort)  20            20            0       20
3    LIMIT -> PROJECTION_SIMPLE -> FETCH -> IXSCAN(items_listing_filter_sort)  20            20            0       20
```

Median comparison:

| Metric | Before | After | Change |
| --- | --- | --- | --- |
| Winning plan | `COLLSCAN` | `IXSCAN` | different algorithm |
| `totalDocsExamined` | 10,000 | 20 | -99.8% |
| `totalKeysExamined` | 0 | 20 | index entries now used |
| `executionTimeMillis` (median) | 14 | 0 | -100% |
| `nReturned` | 20 | 20 | same rows |

A repeated run produced the same document/key counts with timings of 12-14 ms
before and 0-2 ms after.

The script also restores and re-verifies the index:

```text
[6] Index state restored and verified
  Verification problems: 0
Stage 3 verification passed: the index changes COLLSCAN into IXSCAN and the same 20 rows are found with far fewer documents examined.
```

### Honest limitation

10,000 documents is a small dataset, so `executionTimeMillis` is only a few
milliseconds and can vary between runs. The reliable, repeatable evidence is
`totalDocsExamined` and `totalKeysExamined`. The docs state this instead of
pretending the millisecond number is stable.

### Viva explanation

- **`COLLSCAN`** means "collection scan": MongoDB reads every document and
  applies the filter, then sorts in memory. That is O(collection size).
- **`IXSCAN`** means "index scan": MongoDB walks the sorted index, only visits
  matching entries, and because the index is already in `date: -1` order, the
  `LIMIT 20` can stop after 20 entries.
- **`totalDocsExamined`** counts documents fetched from the collection;
  **`totalKeysExamined`** counts index entries read. Both should be small for an
  efficient query.
- **Winning plan** is the plan the query optimiser chose after comparing
  candidates. It is the tree of stages (`LIMIT -> FETCH -> IXSCAN`) that
  actually ran.

---

## 8. Requirement 4: Aggregation pipelines

### What it does

Aggregation runs a multi-stage server-side pipeline over documents. ReFound uses
it for dashboard statistics and for joined administrator views.

### Why ReFound needs it

The admin dashboard needs counts and rates (claims by status, recovery rate per
category) and the review screen needs a claim together with its item and
claimant. Doing this in JavaScript would transfer many documents to Node.js and
then join them by hand. The pipeline sends one compact result instead.

### Collections and fields

- `items`: `category`, `type`, `status`, `date`, `itemName`, `location`.
- `claims`: `status`, `itemId`, `claimantId`, `createdAt`.
- `users`: `name`, `email` (through `$lookup`).

### Pipelines implemented

| Function | Stages | Purpose |
| --- | --- | --- |
| `itemsByCategoryAndTypePipeline()` | `$match`, `$group`, `$project`, `$sort` | lost/found counts per category |
| `claimsByStatusPipeline()` | `$group`, `$project`, `$sort` | pending/approved/rejected counts |
| `recoveryStatisticsPipeline()` | `$group` with `$cond`, `$project` | active/claimed/recovered totals and recovery rate |
| `categoryRecoveryPipeline()` | `$group`, `$project`, `$sort` | recovery rate per category |
| `itemsWithClaimsPipeline()` | `$match`, `$lookup`, `$addFields`, `$sort`, `$limit`, `$project` | items with their claims |
| `adminClaimReviewPipeline()` | `$match`, `$sort`, `$limit`, two `$lookup`, `$unwind`, `$project` | claims joined to item and claimant |

### Files

`database/queries/aggregation.js` - pipelines are exported as functions and are
ready to be called by `backend/controllers/adminController.js`.

### Run it

```powershell
cd D:\ReFound\database
npm run aggregation
```

### Actual verification results

Items grouped by category and type:

```text
CATEGORY     TYPE   COUNT
bags         found  990
bags         lost   981
documents    found  1028
documents    lost   1020
electronics  found  1008
electronics  lost   999
keys         found  994
keys         lost   964
other        found  1031
other        lost   985
```

Claims by status:

```text
STATUS    COUNT  PERCENTAGE
approved  2338   63.0%
pending   986    26.6%
rejected  388    10.5%
Total claims : 3712
```

Recovery statistics:

```text
Total items   : 10000
Active        : 6172
Claimed       : 1573
Recovered     : 2255
Recovery rate : 22.55%
```

Recovery rate per category:

```text
CATEGORY     TOTAL  RECOVERED  RECOVERYRATE
electronics  2007   478        23.82%
keys         1958   459        23.44%
documents    2048   453        22.12%
other        2016   438        21.73%
bags         1971   427        21.66%
```

`$lookup` sample (items joined to their claims):

```text
ITEMNAME              CATEGORY     ITEMSTATUS  CLAIMCOUNT  CLAIMSTATUSES
Red Hostel Room Key   keys         claimed     2           approved, pending
Charging Cable        other        claimed     2           approved, pending
Lab Manual            documents    claimed     2           approved, pending
...
```

Two-stage `$lookup` sample (claims -> item -> claimant):

```text
ITEMNAME                        ITEMSTATUS  CLAIMANT      CLAIMSTATUS  CREATEDAT
Red Hostel Room Key             claimed     Sana Ahmed    pending      2026-12-03
White Course Registration Form  active      Hassan Ahmed  pending      2026-12-03
Spectacles                      active      Fatima Khan   pending      2026-12-02
...
```

### Viva explanation

An aggregation pipeline is a list of stages, each taking the previous stage's
output:

- `$match` filters (like `WHERE`) and should be early so later stages process
  fewer documents.
- `$group` groups by a key and computes accumulators such as `$sum`, `$avg`,
  `$cond`.
- `$project` shapes the output (like `SELECT`).
- `$sort` orders the result.
- `$lookup` is a join: it matches `items._id` with `claims.itemId` and puts the
  matching claims into an array, which `$unwind` can then flatten.

The order matters: `$match` before `$lookup` keeps the join small; `$limit`
after `$sort` returns the top rows.

---

## 9. Requirement 5: Multi-document transactions

### What it does

A transaction groups several writes so they commit together or not at all.
ReFound approves a claim by:

1. changing the item from `active` to `claimed` (only if it is still `active`),
2. changing the claim from `pending` to `approved`,
3. rejecting every other pending claim for the same item.

### Why ReFound needs it

Without a transaction, a crash between steps 1 and 2 could leave an item marked
`claimed` with no approved claim, or an approved claim whose item is still
`active`. Administrators and students would see inconsistent data. Atomicity is
a database guarantee, not an application convention.

### Collections and fields

`items.status`, `claims.status`, `claims.itemId`.

### Files

| File | Role |
| --- | --- |
| `database/queries/transactions.js` | `approveClaimWithTransaction()`, rollback demo, cleanup |
| `database/lib/fixtures.js` | temporary users/items/claims used by the demo |

### Run it

```powershell
cd D:\ReFound\database
npm run transactions
```

### How it works

```javascript
const session = await db.client.startSession()
try {
  await session.withTransaction(async () => {
    // conditional item reservation
    // claim approval
    // competing claims rejected
  }, { readConcern: { level: 'snapshot' }, writeConcern: { w: 'majority' } })
} finally {
  await session.endSession()
}
```

- `session.withTransaction()` starts the transaction, commits on success, and
  aborts on any thrown error. It also retries transient errors automatically.
- `readConcern: "snapshot"` gives every read in the transaction one consistent
  snapshot.
- `writeConcern: "majority"` means a commit is durable on the replica set.
- Every database call inside the callback receives `{ session }`; a call
  without the session would run outside the transaction.
- `session.endSession()` always runs in `finally`, so the session is never
  leaked.

### Actual verification results

Successful commit (three documents):

```text
DOCUMENT         BEFORE   AFTER
item             active   claimed
approved claim   pending  approved
competing claim  pending  rejected
Transaction attempts              : 1
Competing pending claims rejected : 1
All three documents changed together: the commit was atomic.
```

Duplicate approval guard:

```text
Second approval rejected: Claim is already approved; only pending claims can be approved
```

Forced rollback:

```text
MOMENT                            CLAIM     ITEM
inside transaction (uncommitted)  approved  recovered
after abort (committed state)     pending   active
Error raised inside transaction: Intentional failure: aborting this transaction on purpose
Rollback verified: both writes were visible inside the transaction and both disappeared after the abort.

Database is consistent: no approved claim and the item is still active.
Temporary claims removed : 3
Temporary items removed  : 2
Temporary users removed  : 5
```

The rollback proof is strong because the writes are read back **inside** the
session (they are visible) and then read again **outside** the session (they are
gone). The second read proves the database undid them, not the script.

### Viva explanation

A transaction is "all or nothing". MongoDB supports multi-document transactions
on replica sets because the replica set provides the shared log and locking
needed to coordinate them. `withTransaction` handles the begin/commit/abort
lifecycle. `readConcern: snapshot` means the transaction sees a consistent
point-in-time view; `writeConcern: majority` means the commit survives a crash
of the primary.

---

## 10. Requirement 6: Concurrency handling

### What it does

Two students try to claim the same item at the same moment. Only one must win,
and the database must guarantee it.

### Why ReFound needs it

Claiming is a race by nature: two browsers can send requests within
milliseconds. A frontend "is it still available?" check cannot help, because both
browsers can pass the check before either request reaches the server. The
database must decide.

### Collections and fields

`items.status` (the reservation), `claims` (the claim record).

### Files

| File | Role |
| --- | --- |
| `database/queries/concurrency.js` | naive bug demo, atomic reservation, verification |
| `database/lib/fixtures.js` | temporary item and students |

### Run it

```powershell
cd D:\ReFound\database
npm run concurrency
```

### The bug, reproduced first

The naive handler reads the item, waits, checks the status, then writes:

```javascript
const item = await items.findOne({ _id: itemId })
// ... time passes ...
if (item.status !== 'active') return conflict
await claims.insertOne(claim)
await items.updateOne({ _id: itemId }, { $set: { status: 'claimed' } })
```

Both requests read `active` before either writes, so both create a claim:

```text
LABEL      OK    REASON
Student A  true  claimed using a stale status check
Student B  true  claimed using a stale status check
Claims created by the naive handler : 2
Race condition reproduced: the item was claimed twice because the check and the write were separate steps.
```

### The fix: atomic conditional update

```javascript
const reserved = await items.updateOne(
  { _id: itemId, status: 'active' },   // the condition
  { $set: { status: 'claimed' } },    // the change
  { session }
)
if (reserved.modifiedCount !== 1) throw new ClaimConflictError(...)
```

The filter and the update are one atomic operation. MongoDB matches and updates
under a document-level lock; a competing update re-checks the filter after the
first one commits and finds `status: "claimed"`, so it modifies nothing. The
claim insert happens in the same transaction, so a loser writes nothing at all.

### Actual verification results

```text
RACER      OUTCOME   REASON                       TRANSACTIONATTEMPTS  CLAIMID
Student A  CLAIMED   reserved and claim inserted  1                    6b1cf35618319b3042286fac
Student B  REJECTED  already_claimed              2                    -

Successful requests        : 1
Rejected requests          : 1
Claims stored for the item : 1
Item status after the race : claimed
Exactly one request reserved the item and exactly one claim exists.

RACER           OUTCOME   REASON
Late Student B  REJECTED  already_claimed
Claims stored after late request : 1
Late request rejected: the item cannot be claimed twice.
```

`TRANSACTIONATTEMPTS: 2` for Student B is real evidence of MongoDB detecting a
write conflict and the driver retrying the transaction; on retry the condition
no longer matched, so the claim was never inserted.

### Viva explanation

- **Race condition**: the result depends on timing. Two operations read the
  same old value and both act on it.
- **Atomic update**: the check and the write are a single operation, so no other
  write can slip between them. `updateOne` with a status in the filter is the
  simplest example; `findOneAndUpdate` works the same way.
- **Concurrency control**: the mechanism that makes concurrent access safe.
  Here it is optimistic: try the conditional update, detect that `modifiedCount`
  is 0, and report a conflict. MongoDB adds document-level locking and
  transactions with automatic retry on transient conflicts.
- **Why not a frontend check**: the browser cannot see other browsers or other
  servers. Only the database sees the serialised order of writes.

---

## 11. Requirement 7: Student and admin roles

### What it does

ReFound has exactly two roles, matching the `users.role` validator enum:

| Role | Purpose |
| --- | --- |
| `student` | browse items, report own lost/found items, edit own reports, claim other students' active found items, view own claims |
| `admin` | everything a student can do, plus view all claims, decide claims, manage any report, view users and statistics |

The rules are implemented as a pure policy module and adapted to Express
middleware. Authentication (JWT + bcrypt) is deliberately left for the
application phase.

### Why ReFound needs it

A student must not approve their own claim or edit another student's report.
Administrators need those powers. The check must run on the server, because
hiding a button in the browser is not security.

### Collections and fields

`users.role`, `items.reporterId` (ownership), `claims.claimantId` (claim
ownership), `claims.itemId` (which item a claim belongs to).

### Files

| File | Role |
| --- | --- |
| `database/lib/roles.js` | roles, permissions, ownership rules, `AccessDeniedError` |
| `backend/middleware/auth.js` | `requireAuth`, `requireRole`, `requireAdmin`, `requireStudent`, `requirePermission` |
| `database/queries/roles.js` | read-only demo against real seed documents and the real middleware |

### Permission matrix (actual output)

```text
PERMISSION        STUDENT  ADMIN
items:browse      yes      yes
items:create      yes      yes
items:update-own  yes      yes
items:delete-any  -        yes
claims:create     yes      yes
claims:view-own   yes      yes
claims:view-any   -        yes
claims:decide     -        yes
users:view        -        yes
stats:view        -        yes
Students get 5 permissions; administrators get 10.
```

### Ownership rules (actual output)

```text
ACTOR                        ROLE     MANAGECLAIMEDITEM  VIEWCLAIM  DECIDECLAIM  CLAIMOWNACTIVEITEM
owner (Bilal Khan)           student  yes                yes        no           no
claimant (Ayesha Ahmed)      student  no                 yes        no           yes
other student (Bilal Malik)  student  no                 no         no           yes
admin (Ayesha Khan)          admin    yes                yes        yes          yes
Ownership and role rules behave as designed for every actor.
```

Reading the rows: the owner may manage their own report but cannot decide
claims; the claimant may see the claim they filed; an unrelated student cannot
see it; only the admin can decide; nobody can claim their own active item (the
owner row), while another student can.

### Express middleware (actual output)

```text
MIDDLEWARE                        ACTORROLE  RESULT      DETAIL
requireAuth                       anonymous  DENIED 401  UNAUTHENTICATED
requireAdmin                      student    DENIED 403  FORBIDDEN
requireAdmin                      admin      ALLOWED     next() called
requireStudent                    student    ALLOWED     next() called
requirePermission(claims:decide)  student    DENIED 403  FORBIDDEN
requirePermission(claims:decide)  admin      ALLOWED     next() called
The backend middleware returns 401/403/next() exactly as intended.
```

### Run it

```powershell
cd D:\ReFound\database
npm run roles
```

The demo is read-only: it writes nothing, so it cannot damage data. It uses the
seeded users (4 admins, 56 students) and a claimed item with an approved claim.

### Read-only MongoDB user: decision

A separate read-only MongoDB user was **not** created. The local `mongod` runs
without `--auth`, so creating a database user would not restrict anything; it
would only give a false sense of security, and switching on authentication could
break the existing local development connection. The requirement is optional,
and the safer choice is to document this instead of changing the local security
configuration. The role separation that matters for the application is
implemented at the API boundary and can be paired with a read-only user later if
authentication is enabled.

### Viva explanation

Roles are data (`users.role`), while permissions are code
(`database/lib/roles.js`). The backend authenticates the user (JWT, next phase),
then authorises each request with middleware and ownership checks. A student can
only manage documents whose `reporterId`/`claimantId` equals their own `_id`;
an administrator bypasses the ownership check. The database validator guarantees
that no other role value can exist.

---

## 12. Requirement 8: Large dataset, pagination, and projection

### What it does

- Seeds at least 10,000 realistic items plus users and claims.
- Lists items page by page with `skip` and `limit`, newest first.
- Returns only the fields the listing card needs (projection).
- Returns total counts and page metadata so the UI can build page controls.

### Why ReFound needs it

A lost-and-found site accumulates thousands of reports. Sending all of them to
the browser is slow and pointless: a student sees one page at a time. Total
counts are needed for page numbers, and projection keeps each response small.

### Collections and fields

`items` (all listing fields), `users` (reporters, admins), `claims` (linked
claims). Pagination filters use `type`, `category`, `status`, and sort by
`date`.

### Seed design

`database/seed/seed.js` generates:

- 60 users: 56 students + 4 admins, deterministic emails and names.
- 10,000 items: varied categories, colours, item names, 12 campus locations,
  lost/found types, consistent statuses, millisecond dates within the last 240
  days.
- 3,712 claims: only for `found` items, approved claims on claimed/recovered
  items, pending/rejected claims where they make sense, claimants never the
  reporter.

Safety and idempotency:

- **Deterministic `_id`s**: `sha1("refound-seed-v1:item:42")` always produces the
  same ObjectId, so a re-run replaces the same document instead of adding a new
  one.
- **Bulk upserts**: `bulkWrite` with `replaceOne(..., { upsert: true })` in
  batches of 500.
- **Order**: users first, then items, then claims, so every reference exists.
- **No deletes**: existing data is never removed. Only the seed's own `_id`s are
  touched.
- **Validator-safe**: the enum lists come from
  `database/schema/validators.js`.
- **Deterministic content**: a fixed PRNG seed keeps categories/locations stable
  for comparable explain measurements; dates are anchored to the start of the
  current UTC day.

### Run it

```powershell
cd D:\ReFound\database
npm run seed
npm run seed -- --items=25000     # optional custom size
npm run pagination
```

### Actual seed results

First run:

```text
COLLECTION  UPSERTED  MATCHED  MODIFIED
users       60        0        0
items       10000     0        0
claims      3712      0        0
```

Second run (idempotency proof):

```text
COLLECTION  UPSERTED  MATCHED  MODIFIED
users       0         60       0
items       0         10000    0
claims      0         3712     0

Documents written in this run : 0
Total items in collection     : 10000
Total claims in collection    : 3712
```

No duplicates were created and nothing was deleted.

### Pagination and projection results

```text
Listing filter      : {"type":"found","category":"bags","status":"active"}
Listing sort        : date: -1 (newest first)
Page size           : 10
Projection fields   : _id, itemName, category, type, location, date, status

page        : 1
limit       : 10
skip        : 0
totalItems  : 541
totalPages  : 55
hasNextPage : true
hasPrevPage : false
```

Pages 1, 2, and 3:

```text
PAGE  SKIP  FIRSTITEM           LASTITEM            RECORDS  FIRSTID
1     0     Grey Shoulder Bag   White Shopping Bag  10       a16a9a8cb5096946689d1faf
2     10    Black Gym Bag       Shopping Bag        10       9428697a0b33cce1a014c84d
3     20    Black Shopping Bag  Grey Shoulder Bag   10       6a70a319d8a2b711707b58f4
Overlap between page 1 and 2 : 0
Overlap between page 2 and 3 : 0
```

Projection:

```text
QUERY               FIELDS  BYTES
full documents      11      4454
listing projection  7       1730
Bytes saved per page : 2724
Reduction            : 61.2%
```

Deep page and out-of-range page:

```text
PAGE  SKIP  RECORDS  TOTALPAGES
1     0     10       55
40    390   10       55

Requested page   : 10000
Records returned : 0
hasNextPage      : false
```

Keyset alternative (continue after the last seen record):

```text
Keyset records returned : 10
Overlap with page 1     : 0
```

### Viva explanation

- **`skip` and `limit`**: `skip(n)` jumps over `n` matching documents and
  `limit(k)` returns `k`. Page `p` with size `k` uses `skip((p-1)*k)`.
- **Why deep pages are slower**: the server still walks the skipped entries.
  For very large collections, "keyset pagination" (continue after the last seen
  `date`/`_id`) is faster because it never skips; it cannot jump to an arbitrary
  page, though.
- **Projection**: a second argument to `find()` listing only wanted fields. It
  reduces network bytes and memory, and it lets MongoDB avoid reading large
  fields. Here the listing page payload fell from 4,454 to 1,730 bytes.
- **Total counts**: `countDocuments(filter)` gives `totalItems`, from which
  `totalPages` and the next/previous flags are computed.
- **Sorting**: the listing is sorted by `date: -1`, which the compound index
  already provides, so no in-memory sort is needed for the supported filter.

---

## 13. How all the features work together

A single "browse and claim" flow uses almost every requirement:

1. **Stage 8** seeds thousands of realistic items and claims.
2. **Stage 1** guarantees every seeded document (and every future API write) is
   structurally valid, even if inserted outside Mongoose.
3. **Stage 2** creates the indexes that match the browse query and enforces
   unique emails.
4. **Stage 3** proves the browse query uses
   `items_listing_filter_sort` (`IXSCAN`) instead of scanning all items
   (`COLLSCAN`).
5. **Stage 8** paginates that same query with `skip`/`limit`, projection, and
   total counts.
6. **Stage 4** powers the admin dashboard with `$group`/`$sort` statistics and
   `$lookup` joins between claims, items, and users.
7. A student submits a claim: **Stage 6**'s atomic conditional reservation and
   transaction guarantee the item cannot be claimed twice.
8. An admin approves a claim: **Stage 5**'s transaction updates the claim, the
   item, and competing claims atomically, with rollback on failure.
9. **Stage 7** decides who may do each step: a student only their own records, an
   administrator everything.
10. **Stage 2**'s claim indexes keep "claims for this item" and "my claims" fast
    for those steps.

That is why the layer is reusable: the query definition, index, transaction
helper, concurrency guard, role policy, and pagination helper are modules, not
one-off demonstration code.

---

## 14. Verification summary

Every script was run twice; all runs exited with code 0 and left no temporary
documents behind.

| Command | Runs | Result |
| --- | --- | --- |
| `npm run validate` | 2 | validators installed, idempotent |
| `npm run verify:validators` | 2 | valid accepted, invalid rejected (121), cleanup clean |
| `npm run indexes` | 2 | five indexes, second run "already exists", 0 problems |
| `npm run verify:indexes` | 2 | E11000 proof, `IXSCAN` proof, user count unchanged |
| `npm run seed` | 2 | 10,000 items, second run 0 upserted / 0 modified |
| `npm run explain` | 2 | `COLLSCAN` -> `IXSCAN`, 10,000 -> 20 docs examined |
| `npm run aggregation` | 2 | six pipelines returned live statistics |
| `npm run transactions` | 2 | commit proof, duplicate guard, rollback proof |
| `npm run concurrency` | 2 | naive double-claim, atomic single winner, late rejection |
| `npm run roles` | 2 | permission matrix, ownership rules, 401/403 middleware |
| `npm run pagination` | 2 | distinct pages, projection, totals, keyset |

Final database state:

```text
setName=rs0 primary=true
users  count=60     validator=strict/error  indexes: _id_, users_email_unique
items  count=10000  validator=strict/error  indexes: _id_, items_reporter_id, items_listing_filter_sort
claims count=3712   validator=strict/error  indexes: _id_, claims_item_id, claims_claimant_status
```

No collection was dropped, no replica set setting was changed, no existing user
data was deleted, and nothing was committed or pushed to Git.

---

## 15. Limitations and what is deliberately incomplete

| Item | Status / reason |
| --- | --- |
| Frontend pages | Built: 10 HTML pages with shared navigation, page guards, and API-driven data. |
| REST endpoints (`auth`, `items`, `claims`, `admin`) | Implemented and covered by the 49-test API suite (`cd backend && npm test`). |
| JWT login and bcrypt hashing | Implemented in `backend/utils/jwt.js` and `backend/controllers/authController.js`; middleware sets `req.user = { _id, name, email, role }`. |
| Read-only MongoDB user | Intentionally skipped; local `mongod` has no authentication enabled, so it would not restrict access safely. |
| Explain timing stability | 10,000 documents is small; millisecond numbers are noisy, so docs/keys examined are the primary evidence. |
| Seed shrinking | The script only upserts; it never deletes, so decreasing `--items` does not remove older seed documents. This is a deliberate safety choice. |
| Case-insensitive email uniqueness | Achieved by normalising before writes, not by a collation index; a raw `mongosh` insert can bypass normalisation. |
| Aggregation performance | The dashboard pipelines are efficient for this dataset; a much larger dataset may need `$match` tuning or pre-aggregated summary collections. |

---

## 16. Viva quick reference

### Commands to show, in order

```powershell
cd D:\ReFound\database
npm run verify:validators    # Stage 1: validation
npm run indexes              # Stage 2: indexes (run twice for idempotency)
npm run verify:indexes       # Stage 2: E11000 + IXSCAN
npm run explain              # Stage 3: COLLSCAN vs IXSCAN
npm run aggregation          # Stage 4: pipelines and $lookup
npm run transactions         # Stage 5: commit + rollback
npm run concurrency          # Stage 6: race and atomic fix
npm run roles                # Stage 7: student/admin
npm run pagination           # Stage 8: pages, projection, sorting
```

### One-line answers

| Question | Answer |
| --- | --- |
| Why both MongoDB and Mongoose validation? | Mongoose gives friendly errors in Node.js; MongoDB is the boundary that no client can bypass. |
| What is a single-field index? | A sorted structure on one field, used for equality/range lookups on that field. |
| What is a compound index? | A sorted structure on several fields in a fixed order; it serves equality on a prefix plus a sort on the next fields. |
| What is a unique index? | An index that refuses duplicate key values, raising `E11000 duplicate key error`. |
| What is `COLLSCAN`? | A full collection scan: every document is read. |
| What is `IXSCAN`? | An index scan: only matching index entries and their documents are read. |
| What does `explain("executionStats")` show? | The winning plan, documents examined, index keys examined, time, and rows returned. |
| What is an aggregation pipeline? | Server-side stages (`$match`, `$group`, `$sort`, `$lookup`, ...) that transform documents step by step. |
| What is `$lookup`? | The aggregation join: it matches fields between two collections and returns an array. |
| What is a transaction? | A group of writes that commit together or roll back together. |
| What is an atomic update? | A single operation that checks and changes a document without another write interleaving. |
| What is a race condition? | A bug where the result depends on timing, e.g. two claim requests both reading `active`. |
| How is concurrency controlled here? | Atomic conditional `updateOne` inside a transaction; the loser gets `modifiedCount: 0` and writes nothing. |
| What is pagination? | Returning one page at a time using `skip` and `limit` (plus `countDocuments` for totals). |
| What is projection? | Returning only selected fields from `find()`, reducing bytes and work. |
| What are the two roles? | `student` (own reports and claims) and `admin` (all reports, claim decisions, statistics). |

### Demo script for the viva (about 5 minutes)

1. Show `database/schema/validators.js`, run `npm run verify:validators`, point
   at the code-121 rejection.
2. Run `npm run indexes` twice; show the second run says "already exists", then
   run `npm run verify:indexes` and point at `E11000` and `EXPRESS_IXSCAN`.
3. Run `npm run explain`; read `COLLSCAN 10000` versus `IXSCAN 20` out loud.
4. Run `npm run aggregation`; explain `$group` and `$lookup` on the output.
5. Run `npm run transactions`; point at the rollback table (approved/recovered
   inside, pending/active after).
6. Run `npm run concurrency`; explain the naive 2 claims versus the atomic 1.
7. Run `npm run roles`; show the 403/401 middleware results.
8. Run `npm run pagination`; show page metadata, distinct pages, and the
   projection byte reduction.
