# AegisCore

Enterprise Approval Workflow & Audit Management System for a five-day individual software engineering assessment. Employees submit expense or access requests, assigned approvers decide each stage, and administrators inspect audit history.

## Current status

Task 01 reviewed. Task 02 adds the Prisma/PostgreSQL data layer, initial migration, reusable client, development seed and database integration checks. Authentication, API endpoints, approval services and frontend features are not implemented.

## Proposed stack

React, Vite, TypeScript and Tailwind CSS for the web client; Node.js, Express and TypeScript for the API; PostgreSQL and Prisma for persistence; JWT authentication and bcrypt password hashing. No stack changes proposed.

## Repository layout

- `apps/web/src`: pages, shared components, feature code and client utilities.
- `apps/api/src`: domain modules, authorization middleware and server utilities.
- `apps/api/prisma`: future Prisma schema and migrations.
- `tests`: future integration and security tests.
- `docs`: [architecture](docs/architecture.md), [entities](docs/ERD.md), [permissions](docs/permission-matrix.md), [API plan](docs/API.md).

## Setup plan (future tasks)

1. Select compatible supported Node.js/PostgreSQL and package versions; record them and a lockfile when scaffolding.
2. Initialize web and API packages using the proposed stack.
3. Supply local database URL and JWT configuration through ignored environment files; provide placeholders in a future `.env.example`. Never commit credentials.
4. Define and review the Prisma schema and database constraints, then generate migrations.
5. Implement authentication, workflow transactions, audit persistence and frontend pages; add meaningful authorization/concurrency tests.

See [database setup and verification](docs/database.md) for Task 02 commands and limitations. No application start command exists yet.

## Planning rules

Requests contain type (EXPENSE or ACCESS), separate category and reason, a strictly positive decimal amount and a server-recorded submission timestamp. Use decimal(18,2) and decimal arithmetic, never floating-point calculations. Requests up to 10,000 require one stage; larger requests require two distinct assigned approvers. Rejection requires a separate rejection reason.

Implementation assumption: requesters select eligible active approvers; the backend validates all IDs, excludes self, and enforces distinct stage assignees. Only assigned approvers can decide their stages. History includes request details, current state and stage, submission timestamp, decisions and rejection reason. Admin audit filters cover category, approval stage, request state and event date. See the design documents for filter semantics and remaining assumptions.
