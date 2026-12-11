# ReFound — Smart Campus Lost & Found System

> **Lost something? Find your way back to it.**

ReFound is a Smart Campus Lost & Found System that lets university students
report lost belongings, report found belongings, search for items, and submit
recovery claims. Administrators manage reports, verify claims, and monitor
recovery statistics.

**Current Status: Initial Project Setup — Application Functionality Not Yet Implemented.**

This repository contains the project structure, configuration, dependencies, and
documentation only. Features are placeholders for the implementation phase.

---

## Objectives

- Give students one place to report lost and found belongings.
- Help owners discover and reclaim their items through a clear claim workflow.
- Give administrators tools to manage reports, verify claims, and monitor recovery.
- Demonstrate a complete, well-structured full-stack application backed by MongoDB,
  including validation, indexing, query optimization, aggregation, transactions,
  concurrency handling, role-based access control, and pagination at scale.

---

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | React.js, Vite |
| Routing | React Router DOM |
| HTTP client | Axios |
| Styling | Tailwind CSS |
| Backend | Node.js, Express.js (JavaScript) |
| Database | MongoDB (local), Mongoose |
| Planned authentication | JWT, bcrypt |

---

## Folder structure

```text
ReFound/
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   │   ├── common/
│   │   │   ├── layout/
│   │   │   └── dashboard/
│   │   ├── pages/
│   │   │   ├── auth/
│   │   │   ├── student/
│   │   │   └── admin/
│   │   ├── services/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── App.jsx
│   │   ├── main.jsx
│   │   └── index.css
│   ├── .env.example
│   ├── index.html
│   ├── vite.config.js
│   └── package.json
├── backend/
│   ├── config/          # db.js (Mongoose connection)
│   ├── models/          # User, Item, Claim (placeholders)
│   ├── controllers/     # auth, item, claim, admin (placeholders)
│   ├── routes/          # auth, item, claim, admin (placeholders)
│   ├── middleware/      # authMiddleware, roleMiddleware (placeholders)
│   ├── services/        # reserved for business services
│   ├── utils/           # reserved for shared helpers
│   ├── scripts/         # reserved for MongoDB demonstration scripts
│   ├── app.js
│   ├── server.js
│   ├── .env.example
│   └── package.json
├── docs/
│   └── PROJECT_REQUIREMENTS.md
├── .gitattributes
├── .gitignore
└── README.md
```

---

## Requirements

- Node.js (LTS or current) and npm
- MongoDB installed and running locally
- Git (for version control)

---

## Installation

From the repository root:

```bash
cd frontend
npm install

cd ../backend
npm install
```

---

## Environment configuration

Environment files are **not** committed. Copy the examples and adjust locally.

Backend — copy `backend/.env.example` to `backend/.env`:

```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/refound
JWT_SECRET=replace_with_a_local_secret
```

Frontend — copy `frontend/.env.example` to `frontend/.env` if you need to
override the API URL:

```env
VITE_API_BASE_URL=http://localhost:5000/api
```

If `backend/.env` is absent, the backend falls back to the local MongoDB URI
above and port `5000`.

---

## Local MongoDB

- This project uses a **local MongoDB** instance, not MongoDB Atlas.
- Connection string: `mongodb://127.0.0.1:27017/refound`
- The MongoDB service is expected to run on `127.0.0.1:27017`.
- The local instance is configured as a **single-node replica set (`rs0`)**,
  which supports multi-document transactions.
- No sample data, collections, or indexes are created during setup.

Check the service on Windows:

```powershell
Get-Service MongoDB
```

If transactions are unavailable later, see
[`docs/PROJECT_REQUIREMENTS.md`](docs/PROJECT_REQUIREMENTS.md) for the planned
replica set requirements.

---

## Running the frontend

```bash
cd frontend
npm run dev
```

Vite serves the app at `http://localhost:5173`. The landing page shows the
ReFound name and tagline.

---

## Running the backend

```bash
cd backend
npm run dev
```

The API listens at `http://localhost:5000` and exposes:

```http
GET /api/health
```

Example response:

```json
{ "status": "ok", "message": "ReFound backend is running" }
```

The backend starts even if MongoDB is temporarily unavailable, so the health
endpoint always responds.

---

## The eight mandatory MongoDB requirements

Full details are in [`docs/PROJECT_REQUIREMENTS.md`](docs/PROJECT_REQUIREMENTS.md).

1. **`$jsonSchema` validation** — reject invalid documents at the database level.
2. **Single-field index and compound or unique index** — improve lookups and
   enforce uniqueness.
3. **Query optimization with `.explain("executionStats")`** — prove indexed plans
   reduce documents examined.
4. **Aggregation pipeline** — `$match`, `$group`, `$sort`, and `$lookup` for admin
   statistics and joined views.
5. **Multi-document transactions** — commit and rollback across collections.
6. **Concurrency handling** — atomic conditional updates prevent double actions.
7. **Role-based access control** — separate student and admin permissions.
8. **10,000+ sample documents, pagination, and projection** — realistic scale with
   efficient, paged responses.

All eight are **planned, not implemented**.

---

## Development status

**Initial project setup complete.** The structure, configuration, documentation,
and dependencies are in place. Models, controllers, routes, authentication,
database operations, seed scripts, and the UI remain placeholders to be built
during development.
