# ReFound - Project Requirements and Implementation Checklist

This document maps the eight mandatory ADBMS requirements to the intended
implementation files. **Nothing is implemented yet.** It is a planning
reference for the implementation phase.

The local MongoDB instance runs as a single-node replica set `rs0` with a
writable primary, so multi-document transactions can be demonstrated without
changing the configuration. MongoDB Atlas is not used.

---

## Implementation checklist

| # | Requirement | Primary file(s) | Backend touchpoint | Status |
| --- | --- | --- | --- | --- |
| 1 | `$jsonSchema` validation | `database/schema/validators.js` | `backend/models/` | [ ] Not started |
| 2 | Single-field and compound/unique indexes | `database/indexes/indexes.js` | `backend/models/` | [ ] Not started |
| 3 | `explain("executionStats")` optimization | `database/queries/explain.js` | `backend/controllers/itemController.js` | [ ] Not started |
| 4 | Aggregation pipeline | `database/queries/aggregation.js` | `backend/controllers/adminController.js` | [ ] Not started |
| 5 | Multi-document transactions | `backend/controllers/claimController.js` | `database/` transaction demo | [ ] Not started |
| 6 | Concurrency with atomic conditional updates | `backend/controllers/claimController.js` | `database/` concurrency demo | [ ] Not started |
| 7 | Student and admin RBAC | `backend/middleware/auth.js`, `backend/routes/` | `backend/models/User.js` | [ ] Not started |
| 8 | 10,000+ documents, pagination, projection | `database/seed/seed.js` | `backend/controllers/itemController.js` | [ ] Not started |

---

## 1. `$jsonSchema` validation

- **What it means:** MongoDB collection validators enforce required fields,
  types, and allowed values. Invalid documents are rejected by the database.
- **Primary file:** `database/schema/validators.js`
- **Related files:** `backend/models/User.js`, `backend/models/Item.js`,
  `backend/models/Claim.js`
- **Planned demonstration:** insert a valid document, then attempt an invalid
  document (missing required field or wrong type) and show the write error.
- **Status:** [ ] Not started

## 2. Single-field and compound/unique indexes

- **What it means:** indexes reduce documents scanned; unique indexes enforce
  uniqueness.
- **Primary file:** `database/indexes/indexes.js`
- **Planned indexes:**
  - Single-field: `items.status`
  - Compound: `items.status + items.category + items.createdAt`
  - Unique: `users.email`, and a uniqueness rule for claims where relevant
- **Planned demonstration:** create indexes, list them with `getIndexes()`, and
  show a duplicate key rejected by the unique index.
- **Status:** [ ] Not started

## 3. Query optimization with `explain("executionStats")`

- **What it means:** inspect the winning plan, `totalDocsExamined`,
  `totalKeysExamined`, and `executionTimeMillis` with and without an index.
- **Primary file:** `database/queries/explain.js`
- **Backend touchpoint:** `backend/controllers/itemController.js` for the
  paginated and filtered item queries.
- **Planned demonstration:** show a `COLLSCAN` baseline, create the supporting
  index, then show an `IXSCAN` with fewer documents examined and lower time.
- **Status:** [ ] Not started

## 4. Aggregation pipeline

- **What it means:** process documents through `$match`, `$group`, `$sort`, and
  `$lookup` stages.
- **Primary file:** `database/queries/aggregation.js`
- **Backend touchpoint:** `backend/controllers/adminController.js` for admin
  statistics endpoints.
- **Planned demonstration:** group item counts by status/category with
  `$match` + `$group` + `$sort`, and join claims to items and users with
  `$lookup`.
- **Status:** [ ] Not started

## 5. Multi-document transactions

- **What it means:** several writes commit together or roll back together.
- **Primary file:** `backend/controllers/claimController.js`
- **Related:** a transaction demonstration script inside `database/` will show
  commit and rollback.
- **Replica set:** uses the existing `rs0` single-node replica set. No
  configuration changes are required.
- **Planned demonstration:** approve a claim and update the related item in one
  transaction, then force a failure and confirm both documents roll back.
- **Status:** [ ] Not started

## 6. Concurrency handling with atomic conditional updates

- **What it means:** concurrent requests must not double-claim an item or lose
  updates.
- **Primary file:** `backend/controllers/claimController.js`
- **Related:** `backend/controllers/itemController.js` and a concurrency
  demonstration script inside `database/`.
- **Planned demonstration:** send multiple simultaneous claim attempts for one
  item and show exactly one conditional update succeeds.
- **Status:** [ ] Not started

## 7. Student and admin role-based access control

- **What it means:** protected routes require a valid JWT; role-restricted
  routes require the correct role.
- **Primary files:** `backend/middleware/auth.js`, `backend/routes/*.js`
- **Related files:** `backend/models/User.js` (`role` field),
  `backend/controllers/authController.js`
- **Planned demonstration:** reject a request without a token, deny a student
  token on an admin route, and accept an admin token.
- **Status:** [ ] Not started

## 8. 10,000+ documents, pagination, and projection

- **What it means:** seed a large realistic dataset, return paged results, and
  project only the fields the UI needs.
- **Primary file:** `database/seed/seed.js`
- **Backend touchpoint:** `backend/controllers/itemController.js` with `limit`,
  `skip`, and `.select(...)`.
- **Planned demonstration:** seed 10,000+ items and request successive pages;
  show consistent page sizes and reduced response fields.
- **Status:** [ ] Not started

---

## Notes for viva preparation

- Keep each requirement implemented in the file listed above so the mapping is
  clear.
- Database demonstrations live in `database/`; application endpoints live in
  `backend/`.
- Screenshots or console output for each demonstration can be added to this
  document as evidence when the feature is completed.
