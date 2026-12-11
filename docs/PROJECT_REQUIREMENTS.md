# ReFound — Project Requirements

This document records the eight mandatory MongoDB-related features required for
the ReFound university project. **Nothing in this document is implemented yet.**
It is a specification and planning reference for the implementation phase.

The local MongoDB instance is configured as a single-node replica set (`rs0`),
which is required for multi-document transactions.

---

## 1. `$jsonSchema` Validation

**What it means**
MongoDB collection validators built with the `$jsonSchema` operator enforce the
shape, types, required fields, and allowed values of documents at the database
level. Documents that violate the schema must be rejected with a write error.

**Why it is required**
Validation guarantees that malformed or incomplete item, user, and claim records
never enter the database, protecting data integrity independently of the
application layer.

**Planned implementation location**
- `backend/models/` — schema definitions and any shared validation helpers.
- Validation will be attached when collections are created or updated
  (`collMod` / `createCollection` with `validator` and `validationLevel` /
  `validationAction`).
- Demonstration script: `backend/scripts/validate.js`.

**How it will be demonstrated**
Insert a valid document (succeeds), then insert an intentionally invalid document
(succeeds if it bypasses the app). Show that a document missing a required field
or using a wrong type is rejected by MongoDB, and capture the resulting
`MongoServerError` / write error.

---

## 2. Single-field Index and Compound or Unique Index

**What it means**
Indexes speed up reads by maintaining ordered lookup structures. A single-field
index covers one field; a compound index covers multiple fields in a defined
order; a unique index also enforces uniqueness.

**Why it is required**
The project must show that indexes reduce the number of scanned documents for
common queries and that uniqueness is enforced where appropriate (for example,
one claim decision per item or unique user emails).

**Planned implementation location**
- `backend/models/` for Mongoose index declarations.
- `backend/scripts/indexes.js` for explicit index creation and verification.
- Likely indexes:
  - Single-field: `items.status`, `items.category`, `items.createdAt`.
  - Compound: `items.status + items.category + items.createdAt`.
  - Unique: `users.email`, and a uniqueness constraint on claims where relevant.

**How it will be demonstrated**
Create the indexes, list them with `getIndexes()`, and compare query performance
against the same query without the index. Show a duplicate insert rejected by a
unique index.

---

## 3. Query Optimization with `.explain("executionStats")`

**What it means**
`explain("executionStats")` reports how MongoDB executes a query: the winning
plan, whether an index was used (`IXSCAN`) or a collection scan occurred
(`COLLSCAN`), documents examined, keys examined, and execution time.

**Why it is required**
The project must prove that queries are optimized rather than scanning the whole
collection, and that indexes materially change the chosen execution plan.

**Planned implementation location**
- Query logic in `backend/controllers/` and `backend/services/`.
- Demonstration script: `backend/scripts/explain.js`.
- Results can be surfaced through an admin/diagnostic route later.

**How it will be demonstrated**
Run the same item search with and without the supporting index. Show that the
baseline uses `COLLSCAN` with high `totalDocsExamined`, while the indexed version
uses `IXSCAN` with far fewer documents examined, then compare
`executionTimeMillis`.

---

## 4. Aggregation Pipeline (`$match`, `$group`, `$sort`, `$lookup`)

**What it means**
The aggregation framework processes documents through a pipeline of stages.
This requirement uses `$match` to filter, `$group` to summarize, `$sort` to order,
and `$lookup` to join related collections.

**Why it is required**
Administrators need recovery statistics and joined views of items, claims, and
users. Aggregation demonstrates advanced data processing beyond simple reads.

**Planned implementation location**
- `backend/controllers/adminController.js` and/or `backend/services/`.
- Exposed later under admin statistics endpoints.
- Demonstration script: `backend/scripts/aggregation.js`.

**How it will be demonstrated**
Produce status/category counts per month with `$match` + `$group` + `$sort`, and
join claims to items and users with `$lookup`. Show the resulting summary
documents used by the admin dashboard.

---

## 5. Multi-document Transactions (Commit and Rollback)

**What it means**
A transaction groups several writes so they either all commit or all roll back,
preserving consistency across collections. Transactions require a replica set or
sharded cluster.

**Why it is required**
Claim approval affects multiple documents (claim status, item status, recovery
statistics). A partial failure must not leave inconsistent state.

**Planned implementation location**
- `backend/controllers/claimController.js` and/or `backend/services/` using a
  Mongoose session (`startSession`, `withTransaction` or manual commit/abort).
- Demonstration script: `backend/scripts/transactions.js`.

**How it will be demonstrated**
Run a successful transaction and show committed changes in both collections.
Run a transaction that fails partway, show the abort/rollback, and confirm neither
collection was modified. Because the local MongoDB runs as `rs0`, transactions
are supported.

---

## 6. Concurrency Handling with Atomic Conditional Updates

**What it means**
Concurrent requests can race for the same record. Atomic conditional updates
(for example, `findOneAndUpdate` with a status precondition, or `$inc` counters)
ensure only one request wins and no lost updates occur.

**Why it is required**
Multiple students may attempt to claim the same found item, or admins may approve
concurrently. The system must prevent double claiming without relying on
application-level timing.

**Planned implementation location**
- `backend/controllers/claimController.js` and `backend/controllers/itemController.js`.
- Demonstration script: `backend/scripts/concurrency.js`.

**How it will be demonstrated**
Fire multiple concurrent claim attempts against one available item. Show that
exactly one conditional update succeeds and the others receive a conflict result,
with the item transitioning to the correct final state.

---

## 7. Student and Admin Role-Based Access Control

**What it means**
Users have roles (`student`, `admin`). Protected routes require a valid JWT, and
role-restricted routes additionally require the correct role.

**Why it is required**
Students may report items and submit claims; only admins may verify claims and
view management statistics. RBAC prevents privilege escalation.

**Planned implementation location**
- `backend/models/User.js` — `role` field.
- `backend/middleware/authMiddleware.js` — JWT verification.
- `backend/middleware/roleMiddleware.js` — role checks.
- `backend/routes/` — apply middleware per route.
- Frontend route guards can be added in `frontend/src/` during implementation.

**How it will be demonstrated**
Show that a request without a token is rejected, a student token is denied on an
admin route, and an admin token is accepted. Include both success and failure
responses.

---

## 8. 10,000+ Sample Documents, Pagination, and Projection

**What it means**
Seed at least 10,000 documents, return results in pages using `limit` and `skip`
(or range pagination), and use projection to return only required fields.

**Why it is required**
Large datasets show that pagination and projection keep responses small and fast,
and provide realistic data for index, explain, and aggregation demonstrations.

**Planned implementation location**
- `backend/scripts/seed.js` — generate users, items, and claims (10,000+).
- `backend/controllers/itemController.js` — paginated list endpoint with
  `.select(...)` projection.
- `backend/models/` — indexes supporting the paginated queries.

**How it will be demonstrated**
Seed 10,000+ records, request successive pages, and show stable pagination with
consistent page sizes. Show that projection excludes large/unneeded fields and
that paged queries remain fast with the supporting index.

---

## Summary

| # | Requirement | Primary location | Demonstration script |
| --- | --- | --- | --- |
| 1 | `$jsonSchema` validation | `backend/models/` | `scripts/validate.js` |
| 2 | Single-field and compound/unique indexes | `backend/models/`, `scripts/indexes.js` | `scripts/indexes.js` |
| 3 | `.explain("executionStats")` | `backend/controllers/`, `scripts/explain.js` | `scripts/explain.js` |
| 4 | Aggregation pipeline | `backend/controllers/adminController.js` | `scripts/aggregation.js` |
| 5 | Multi-document transactions | `backend/controllers/claimController.js` | `scripts/transactions.js` |
| 6 | Concurrency / atomic updates | `backend/controllers/` | `scripts/concurrency.js` |
| 7 | Role-based access control | `backend/middleware/`, `backend/routes/` | API requests |
| 8 | 10,000+ docs, pagination, projection | `backend/scripts/seed.js`, `backend/controllers/` | `scripts/seed.js` |

All of the above are **planned only**. The current codebase contains
placeholders and configuration, not implemented functionality.
