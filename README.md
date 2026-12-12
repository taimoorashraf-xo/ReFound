# ReFound - Smart Campus Lost & Found System

> **Lost something? Find your way back to it.**

ReFound is a university ADBMS project that lets students report lost
belongings, report found belongings, search listings, and submit recovery
claims. Administrators manage reports, verify claims, and monitor recovery
statistics.

**Current Status: Project structure and configuration only. Application
functionality is not implemented yet.**

---

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | HTML5, CSS3, Vanilla JavaScript |
| Frontend requests | Fetch API |
| Backend | Node.js, Express.js |
| Database | MongoDB (local), Mongoose |
| Authentication (planned) | JWT, bcrypt |
| Configuration | dotenv, cors |

There is no frontend framework and no build step. Each page is a standalone
HTML file that loads shared CSS and JavaScript.

---

## Folder structure

```text
ReFound/
|
+-- frontend/
|   +-- index.html
|   +-- login.html
|   +-- register.html
|   +-- dashboard.html
|   +-- lost-items.html
|   +-- found-items.html
|   +-- report-item.html
|   +-- item-details.html
|   +-- my-claims.html
|   +-- admin-dashboard.html
|   +-- css/
|   |   +-- style.css
|   +-- js/
|   |   +-- api.js
|   |   +-- app.js
|   |   +-- auth.js
|   |   +-- items.js
|   |   +-- claims.js
|   |   +-- admin.js
|   +-- assets/
|       +-- images/
|
+-- backend/
|   +-- server.js
|   +-- app.js
|   +-- package.json
|   +-- .env
|   +-- .env.example
|   +-- config/db.js
|   +-- routes/
|   |   +-- authRoutes.js
|   |   +-- itemRoutes.js
|   |   +-- claimRoutes.js
|   |   +-- adminRoutes.js
|   +-- controllers/
|   |   +-- authController.js
|   |   +-- itemController.js
|   |   +-- claimController.js
|   |   +-- adminController.js
|   +-- middleware/auth.js
|   +-- models/
|   |   +-- User.js
|   |   +-- Item.js
|   |   +-- Claim.js
|   +-- utils/
|
+-- database/
|   +-- package.json
|   +-- schema/validators.js
|   +-- indexes/indexes.js
|   +-- seed/seed.js
|   +-- queries/explain.js
|   +-- queries/aggregation.js
|
+-- docs/PROJECT_REQUIREMENTS.md
+-- README.md
+-- .gitignore
```

The three main folders have separate responsibilities:

- `frontend/` - everything related to the user interface.
- `backend/` - API, authentication, routes, controllers, and app logic.
- `database/` - MongoDB validators, indexes, seed data, and demonstration queries.

Database demonstration scripts are intentionally kept out of the backend
application code.

---

## Prerequisites

- Node.js and npm
- MongoDB installed and running locally
- Git (for version control)
- Optional: VS Code Live Server extension for serving the frontend separately

---

## Local MongoDB

- Local MongoDB is used. MongoDB Atlas is not used.
- Connection string: `mongodb://127.0.0.1:27017/refound`
- Database name: `refound`
- The local installation is already configured as a single-node replica set
  named `rs0` with a writable primary. This supports multi-document
  transactions. Do not change this configuration.

Check the Windows service:

```powershell
Get-Service MongoDB
```

No sample data, collections, or indexes are created during this setup.

---

## Environment configuration

The real environment file is local only and must never be committed.

`backend/.env` (already created locally, ignored by Git):

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/refound
JWT_SECRET=replace_with_a_local_secret
```

`backend/.env.example` is committed as a template. Copy it on any new machine:

```powershell
Copy-Item backend\.env.example backend\.env
```

---

## Install dependencies

Backend:

```powershell
cd backend
npm install
```

Database demonstration scripts (only needed before running them):

```powershell
cd database
npm install
```

The frontend has no dependencies and no install step.

---

## Start the backend

```powershell
cd backend
npm run dev
```

The backend starts on `http://localhost:5000`.

Health check:

```text
GET http://localhost:5000/api/health
```

Expected response:

```json
{ "status": "ok", "message": "ReFound backend is running" }
```

The backend also serves the plain frontend as static files, so you can open:

```text
http://localhost:5000/
```

This makes the frontend and API available from the same origin.

---

## Start the frontend separately (optional)

To serve only the frontend, open `frontend/index.html` with VS Code Live Server
(typically `http://127.0.0.1:5500`). The frontend uses the absolute API base URL
`http://localhost:5000/api`, and CORS is enabled on the backend, so both servers
can run separately.

You can override the API URL before loading `js/api.js` if needed:

```html
<script>
  window.REFOUND_API_URL = 'http://localhost:5000/api'
</script>
```

---

## Database demonstration scripts

These scripts are placeholders and will be implemented one at a time later.

```powershell
cd database
npm run validate      # $jsonSchema validation demonstration
npm run indexes       # single-field and compound/unique indexes
npm run seed          # generate 10,000+ sample documents
npm run explain       # explain("executionStats") comparison
npm run aggregation   # $match, $group, $sort, $lookup
```

---

## The eight mandatory MongoDB requirements

Full checklist: [`docs/PROJECT_REQUIREMENTS.md`](docs/PROJECT_REQUIREMENTS.md)

1. `$jsonSchema` validation that rejects invalid documents.
2. Single-field index and compound or unique index.
3. Query optimization with `explain("executionStats")`.
4. Aggregation pipeline using `$match`, `$group`, `$sort`, and `$lookup`.
5. Multi-document transactions with commit and rollback.
6. Concurrency handling with atomic conditional updates.
7. Student and admin role-based access control.
8. At least 10,000 documents, pagination, and projection.

All eight are **planned, not implemented**.

---

## Development status

**Structure ready, functionality not implemented.**

The following are intentionally left as placeholders:

- Login and registration
- JWT authentication and password hashing
- Item CRUD operations
- Claim submission and approval
- Admin functionality
- MongoDB validators and indexes
- Aggregation, transactions, and concurrency handling
- Seed data and pagination
- AI-based item matching
