# ReFound - Smart Campus Lost & Found System

> **Lost something? Find your way back to it.**

ReFound is a university ADBMS project that lets students report lost
belongings, report found belongings, browse listings, submit recovery claims,
and lets administrators manage reports and claims.

**Current status: full-stack application complete and verified.** All eight ADBMS
requirements, the Express + Mongoose REST API, the HTML/CSS/Vanilla JS frontend,
and the automated 49-test API suite are implemented and verified against the
local MongoDB `rs0` replica set.

---

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Backend | Node.js, Express.js, Mongoose |
| Database | MongoDB Community Server (local), replica set `rs0` |
| Database driver | MongoDB Node.js driver through Mongoose |
| Authentication | JWT (`jsonwebtoken`), `bcrypt` password hashing |

There is no frontend framework, no build step, and no MongoDB Atlas. The
database scripts run directly with `node`.

---

## Repository structure

```text
ReFound/
|
+-- package.json                    (root launcher: start / stop / status / test)
+-- scripts/
|   +-- status.js                   is the backend already running?
|   +-- stop.js                     stop the ReFound backend, and nothing else
|
+-- frontend/                       (10 static pages, shared nav + page guards)
|   +-- *.html
|   +-- css/style.css
|   +-- js/*.js
|   +-- assets/images/
|
+-- backend/
|   +-- server.js, app.js, package.json
|   +-- config/db.js
|   +-- routes/                     (auth, items, claims, admin endpoints)
|   +-- controllers/                (request handlers)
|   +-- middleware/auth.js          (role/permission middleware - Stage 7)
|   +-- models/                     (Mongoose models mirroring the validators)
|   +-- utils/
|   |   +-- serverStatus.js         port + health checks used at startup
|   +-- tests/                      (api.test.js, serverStatus.test.js)
|
+-- database/
|   +-- lib/
|   |   +-- connection.js           shared MongoDB connection helper
|   |   +-- email.js                email normalisation (lowercase + trim)
|   |   +-- fixtures.js             temporary documents for demos
|   |   +-- item-queries.js         the single listing query definition
|   |   +-- print.js                console formatting helpers
|   |   +-- roles.js                role and permission policy (Stage 7)
|   +-- schema/
|   |   +-- validators.js           $jsonSchema validators (Stage 1)
|   |   +-- verify-validators.js    validation proof (Stage 1)
|   +-- indexes/
|   |   +-- indexes.js              all indexes (Stage 2)
|   |   +-- verify-indexes.js       index proof + E11000 proof (Stage 2)
|   +-- seed/
|   |   +-- seed.js                 10,000+ item dataset (Stage 8)
|   +-- queries/
|       +-- explain.js              COLLSCAN vs IXSCAN (Stage 3)
|       +-- aggregation.js          dashboards pipelines (Stage 4)
|       +-- transactions.js         commit + rollback (Stage 5)
|       +-- concurrency.js          competing claims (Stage 6)
|       +-- roles.js                role rules demo (Stage 7)
|       +-- pagination.js           pagination + projection (Stage 8)
|
+-- docs/PROJECT_REQUIREMENTS.md    full design log + viva preparation
+-- README.md
+-- .gitignore
```

Database demonstrations are kept out of the backend application code. The
backend models, the validators, and the database scripts share the same
collection names, field names, and enum values.

---

## Prerequisites

- Node.js 18 or newer and npm
- MongoDB Community Server installed and running locally
- Git

---

## Local MongoDB

- Connection string: `mongodb://127.0.0.1:27017/refound`
- Database name: `refound`
- Replica set: `rs0` with a writable primary (already configured; do not change)
- Collections: `users`, `items`, `claims`

Check the service and replica set:

```powershell
Get-Service MongoDB
mongosh "mongodb://127.0.0.1:27017/refound" --quiet --eval "db.hello().setName"
```

`db.hello().setName` must print `rs0`. Transactions (Stage 5) need this replica
set.

---

## Environment configuration

`backend/.env` is local only and ignored by Git. A committed template exists:

```powershell
Copy-Item backend\.env.example backend\.env
```

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/refound
JWT_SECRET=replace_with_a_local_secret
```

No secret is committed to the repository.

---

## Install dependencies

```powershell
cd D:\ReFound\backend
npm install

cd D:\ReFound\database
npm install
```

The frontend has no dependencies.

---

## Database layer quick start

```powershell
cd D:\ReFound\database
npm install
npm run setup        # install validators, create indexes, seed 10,000 items
```

Then run any demonstration:

| Command | Stage | What it proves |
| --- | --- | --- |
| `npm run validate` | 1 | installs/updates the MongoDB `$jsonSchema` validators |
| `npm run verify:validators` | 1 | valid documents accepted, invalid rejected with code 121 |
| `npm run indexes` | 2 | creates and verifies all five indexes (idempotent) |
| `npm run verify:indexes` | 2 | duplicate email rejected with `E11000`, lookup uses `IXSCAN` |
| `npm run seed` | 8 | 10,000 items + users + claims, safe to run repeatedly |
| `npm run explain` | 3 | `COLLSCAN` vs `IXSCAN`, docs/keys/time compared |
| `npm run aggregation` | 4 | `$match`, `$group`, `$sort`, `$lookup` dashboard pipelines |
| `npm run transactions` | 5 | atomic claim approval + forced rollback |
| `npm run concurrency` | 6 | naive double-claim bug vs atomic conditional update |
| `npm run roles` | 7 | student/admin permission matrix + Express middleware |
| `npm run pagination` | 8 | pages, totals, projection, sorting, keyset alternative |

Every command prints its own verification summary and exits with code 0 on
success. Running each one twice produces the same result and leaves no test
documents behind.

Current local dataset after seeding: **60 users** (56 students, 4 admins),
**10,000 items**, **3,712 claims**, **5 Stage 2 indexes** (plus the automatic
`_id_` index on each collection), and all three validators installed at
`strict` / `error`.

---

## Running the application

Everything is driven from the project root. The root `package.json` is a thin
launcher: it delegates to `backend`, which serves both the REST API and the
static frontend on one port, so there is only ever one process to manage.

### 1. Ensure the administrator account exists

```powershell
cd D:\ReFound
npm run bootstrap:admin
```

This idempotent script creates or updates the local administrator account in
MongoDB (`admin@refound.local` by default, or overridden via `ADMIN_EMAIL`,
`ADMIN_PASSWORD`, and `ADMIN_NAME` environment variables).

### 2. Start the application

```powershell
cd D:\ReFound
npm start
```

- Website: `http://localhost:5000/`
- Health check: `GET http://localhost:5000/api/health`

Use `npm run dev` for auto-reload with `nodemon`.

`npm start` checks port 5000 before it binds anything:

| Situation | What happens |
| --- | --- |
| Port free | The backend connects to MongoDB and starts normally. |
| A healthy ReFound backend is already running | It reports the running instance (pid, database, URLs) and exits 0. No second instance, no `EADDRINUSE` crash. |
| Something else holds the port | It reports the pid and process name, exits 1, and tells you how to inspect it. It never stops a process for you. |

The test is `GET /api/health`, not the process name: only a reply from that
endpoint proves the listener is this application with its database connected.

### 3. Check or stop the application

```powershell
npm run status
```

```powershell
npm run stop
```

`npm run stop` only stops a process that identifies itself as a ReFound
backend through `/api/health`. If an unrelated program holds port 5000 it
refuses and prints the pid so you can check it yourself. For a ReFound process
you have already identified but which no longer answers its health endpoint
(hung or stale), use `npm run stop -- --force`.

`npm run restart` is `stop` followed by `start`.

To run on a different port for one session, without editing `.env`:

```powershell
$env:PORT=5001; npm start
```

### 4. Run the automated test suites

```powershell
cd D:\ReFound
npm test
```

Runs both suites: 49 end-to-end API tests against the local MongoDB `rs0`
replica set, then 13 startup-safety tests for the port and health checks. The
API suite cleans up all test-created documents afterward, leaving existing seed
data untouched. The startup suite never touches MongoDB.

Run them individually with `npm run test:api` and `npm run test:startup`.
Both suites use ephemeral ports, so they are safe to run while the application
is serving port 5000.

### Root commands

| Command | What it does |
| --- | --- |
| `npm start` | Start the application (API + frontend) on port 5000 |
| `npm run dev` | Same, with `nodemon` auto-reload |
| `npm run status` | Report whether the backend is running, and nothing else |
| `npm run stop` | Stop the ReFound backend only |
| `npm run restart` | `stop` then `start` |
| `npm test` | Both test suites |
| `npm run bootstrap:admin` | Create or update the local administrator account |
| `npm run install:all` | `npm install` in `backend` and `database` |

---

## The eight mandatory MongoDB requirements

Full explanations, design decisions, actual output, and viva answers:
[`docs/PROJECT_REQUIREMENTS.md`](docs/PROJECT_REQUIREMENTS.md)

| # | Requirement | Status |
| --- | --- | --- |
| 1 | `$jsonSchema` server-side validation | Complete and verified |
| 2 | Single-field, compound, and unique indexes | Complete and verified |
| 3 | `explain("executionStats")` performance comparison | Complete and verified |
| 4 | Aggregation pipelines with `$match`, `$group`, `$sort`, `$lookup` | Complete and verified |
| 5 | Multi-document transaction with commit and rollback | Complete and verified |
| 6 | Concurrency control with atomic conditional updates | Complete and verified |
| 7 | Student/admin role-based access preparation | Complete and verified |
| 8 | 10,000-document seed, pagination, projection | Complete and verified |

Headline evidence (full output is in the docs):

```text
Stage 2: duplicate email  -> MongoDB error code 11000 (E11000 duplicate key)
Stage 3: COLLSCAN 10,000 docs examined, median 14 ms
         IXSCAN       20 docs examined, median  0 ms   (-99.8% docs)
Stage 6: naive handler    -> 2 claims for one item
         atomic update    -> 1 claim, 1 winner, 1 rejection
Stage 8: 10,000 items, 3,712 claims; second seed run upserts 0, modifies 0
         page payload 4,454 bytes -> 1,730 bytes with projection (-61.2%)
```

---

## Application features

- **Authentication**: Student registration (`POST /api/auth/register`), login (`POST /api/auth/login`), current-user profile (`GET /api/auth/me`), and logout (`POST /api/auth/logout`) using bcrypt + JWT. Public registration always assigns the `student` role.
- **Items & Listings**: Browse lost/found items with search, category/status filters, and pagination (`GET /api/items`), view item details (`GET /api/items/:id`), report items (`POST /api/items`), and update own reports (`PATCH /api/items/:id`).
- **Claims Workflow**: Students submit claims (`POST /api/claims`), view their claims (`GET /api/claims/mine`), and cancel pending claims (`DELETE /api/claims/:id`) using MongoDB transactions and atomic conditional updates.
- **Administrator Dashboard**: Aggregation-based statistics (`GET /api/admin/stats`), claim review and approval/rejection (`GET /api/admin/claims`, `PATCH /api/admin/claims/:id/approve`, `PATCH /api/admin/claims/:id/reject`), report moderation (`GET /api/admin/reports`, `PATCH /api/admin/reports/:id/status`, `DELETE /api/admin/reports/:id`), and user listing (`GET /api/admin/users`).

---

## Safety notes

- Do not drop collections or reset the `refound` database.
- Do not change the `rs0` replica set configuration.
- Do not switch to MongoDB Atlas.
- The seed script never deletes data; it only upserts its own deterministic
  `_id` values.
- Temporary demonstration documents are removed by the scripts that create them.
- `.env` is ignored by Git.
- Nothing has been committed or pushed as part of the database work; review
  `git status` and commit only with the project owner's permission.
