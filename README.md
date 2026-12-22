# AegisCore

Enterprise Approval Workflow & Audit Management System for a five-day individual software engineering assessment. Employees submit expense or access requests, assigned approvers decide each stage, and administrators inspect audit history.

## Current status

Task 01 reviewed. Task 02 adds the Prisma/PostgreSQL data layer, migration history, reusable client, development seed and database integration checks. Task 03 adds login, JWT verification, database-backed role authorization and administrator role management. Task 04 implements request submission, automatic least-loaded assignment, sequential decisions and requester history. Task 05 adds the React frontend foundation. Task 06 connects requester/approver workflows. Combined Tasks 07/08 add the live admin overview, user role management, filtered audit log and focused authorization/feature coverage.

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

See [database setup and verification](docs/database.md) for Task 02 commands and limitations. Run the API from apps/api with npm run dev (development) or npm start (requires TypeScript runner dependencies).

## Planning rules

Requests contain type (EXPENSE or ACCESS), separate category and reason, a strictly positive decimal amount and a server-recorded submission timestamp. Use decimal(18,2) and decimal arithmetic, never floating-point calculations. Requests up to 10,000 require one stage; larger requests require two distinct assigned approvers. Rejection requires a separate rejection reason.

The system automatically assigns active APPROVER users using the least-loaded strategy. Workload counts each undecided assignment on a PENDING request, including assignments waiting for a later stage; ties are broken by ascending stable user ID. The requester is excluded, and two-stage requests receive two distinct approvers. Only the assigned approver can decide an active stage. History includes request details, current state and stage, submission timestamp, decisions and rejection reason. Admin audit filters cover category, approval stage, request state and event date. See the design documents for filter semantics and remaining assumptions.

## Authentication setup (Task 03)

From `apps/api`, install the lockfile dependencies, generate the Prisma client and apply migrations as described in docs/database.md. Configure `.env` locally; never commit it. DATABASE_URL must point to your development database. JWT_SECRET must be a randomly generated value of at least 32 bytes (no placeholder); JWT_ISSUER and JWT_AUDIENCE are required. JWT_TTL_SECONDS defaults to 900 and must be 60-3600. PORT defaults to 3000. Use TLS outside local development.

Run `npm run dev`, `npm run test:auth`, `npm run test:db`, `npm run typecheck` and `npm run format:check` from apps/api. Integration tests require NODE_ENV=development, a dedicated seeded database and SEED_PASSWORD matching the original fixture password. Auth tests temporarily change a fixture's active status and roles and restore them in finally; do not run against shared or production data.

Development seed emails: admin@aegiscore.example (ADMIN + REQUESTER), requester@aegiscore.example (REQUESTER), approver-one@aegiscore.example and approver-two@aegiscore.example (APPROVER). Use the development-only SEED_PASSWORD configured when first seeding; changing that variable does not reset existing hashes. No real credentials are documented.

POST /api/v1/auth/login with email/password returns a short-lived bearer access token and safe user fields. Send Authorization: Bearer <token> to protected endpoints. Keep tokens in client memory, never URLs or logs; discard them on logout. POST /api/v1/auth/logout revokes the presented token persistently; tokens require login after expiry and have no refresh flow. Active status and roles are reloaded from PostgreSQL on each protected request. No registration endpoint exists.

Login is limited to 20 attempts per IP per 15 minutes using an in-memory limiter. Proxy trust is disabled; deployments behind proxies require deliberate trusted-proxy configuration and a shared limiter for multiple instances. Current `npm audit --json` checks report zero advisories in both API and web dependency trees. Database owner/runtime-role separation and TLS deployment are not verified here.

## Task 03 hardening

Role replacement retains at least one active ADMIN. A transaction-scoped PostgreSQL advisory lock serializes API role replacements, with caller authorization rechecked inside the transaction. Removing the final active ADMIN returns 409 LAST_ACTIVE_ADMIN, including self-removal. No user-deactivation API exists; any future deactivation/delete service must acquire the same lock and enforce the same invariant. Direct database-owner writes are outside this API guard.

Authenticated POST /api/v1/auth/logout returns 204 after storing a SHA-256 token digest and original expiry in revoked_tokens. Authentication checks this persistent denylist after JWT validation, so new requests with the token receive 401 across application instances/restarts. Login assigns a random jti so separate logins yield distinct tokens even in the same second. Existing pre-hardening tokens are also revocable through their digest. Raw bearer tokens are never stored. Expired records are removed during successful logout; if no logout occurs they can remain harmlessly until a later logout. Already-authorized in-flight requests are not cancelled.

No new environment variables or dependencies are required. npm run test:auth includes last-admin, concurrent role-removal, logout, revocation persistence and rate-limit tests; use the isolated development database described above. The process-local limiter is suitable for this single-instance local assessment. Multiple instances require shared rate-limit storage; configure only known trusted proxies before relying on forwarded client IPs, never blanket trust. No Redis was introduced.

## Core approval engine (Task 04)

POST /api/v1/requests requires REQUESTER and accepts only type, category, decimal-string amount and reason. Inside the transaction the backend automatically selects active, distinct APPROVER users, excluding the requester. Up to 10,000 requires one stage; above 10,000 requires two. Requests begin PENDING at stage 1 with version 1 and a database-generated reference.

APPROVER users see only their current assigned pending requests at GET /api/v1/approvals/inbox. POST /api/v1/requests/:id/decisions accepts APPROVE or REJECT and requires If-Match with the quoted version returned by submission/history. Stage 1 of two advances to stage 2; the final approval completes the request. Rejection requires a reason and terminates immediately. Every decision increments version exactly once. State, decision and audit events commit together; failures roll back.

GET /api/v1/requests lists the REQUESTER's own requests. GET /api/v1/requests/:id/history permits the owner, an assigned APPROVER or ADMIN and includes details, assignments, decisions/rejection reasons and audit events. No audit update/delete API exists. See docs/API.md for examples, limits and concurrency errors.

Run npm run test:workflow against a separate seeded development database; tests persist their test requests/audits because audit history is append-only. Do not run concurrently with auth fixture-mutation tests. The workflow rollback test temporarily creates and removes a test-only INSERT-failure trigger, requiring owner privileges in that isolated database. Existing npm run test:auth and npm run test:db remain unchanged and can run on their original isolated fixture database.

Assumptions: categories are meaningful free text (maximum 100 characters), since no category catalog was supplied. Request/rejection reasons are trimmed and bounded to 2,000 characters. ACCESS uses the same positive-amount workflow. Duplicate HTTP decision retries return conflict; submissions support optional requester-scoped Idempotency-Key replay. Without a key, each successful submission creates a distinct request. Existing dependency advisories, restricted-role deployment and shared rate-limiter limitations remain unresolved. No frontend or Task 05 work is included.

## Task 04 business-rule hardening

Categories remain trimmed free text (maximum 100 characters), with no fixed catalogue. EXPENSE and ACCESS share the Decimal threshold: <=10,000 one stage, >10,000 two distinct stages.

Optional Idempotency-Key on submission prevents duplicate requests: identical normalized payloads replay the original 201 response; a different payload returns 409. Keys are requester-scoped, retained indefinitely, and must match the documented 8-128 character format. Failed submissions do not reserve keys. See docs/API.md for the contract.

Removing APPROVER returns 409 PENDING_APPROVAL_ASSIGNMENTS while any undecided assignment belongs to a PENDING request, including waiting stage two. Submission, decisions and role changes share a database transaction lock to prevent races; last-admin protection remains.

Run npm run test:hardening alongside the existing suites on isolated seeded databases. Migration 20261222040000_submission_idempotency adds durable receipts. No new dependency or environment variable was added by that backend task. Receipt storage grows until a future explicit retention policy; the coarse lock limits write throughput.

## Frontend foundation (Task 05)

The eight original Stitch designs are preserved unchanged in docs/ui-reference as visual references, not executable production pages. React recreates the slate sidebar, soft blue accents, white cards and workspace layout. Unsupported certification, notifications, remember-device and password-reset claims/actions are omitted. No fictional users, request records or statistics are presented as live data.

Requires Node.js 22.19+ (verified with 22.19). In apps/web:

```powershell
npm ci
Copy-Item .env.example .env
npm run dev
npm run typecheck
npm run build
npm run test
npm run format:check
```

The development server binds to http://127.0.0.1:5173. Start the existing API separately following the backend instructions. VITE_API_BASE_URL defaults to /api/v1; it is public configuration, never a secret. API_PROXY_TARGET defaults to http://127.0.0.1:3000 and configures only Vite's development proxy. No backend/CORS changes were made. Production hosting must serve the SPA with history fallback and reverse-proxy /api to the backend under the same origin; the Vite development proxy does not run in production. npm run preview serves the built UI only and needs an external API proxy for authentication. No lint script is currently configured.

Authentication calls the actual POST /auth/login, GET /users/me and POST /auth/logout contracts. The backend returns a bearer JWT in JSON and does not support HttpOnly-cookie authentication. Tokens stay in module memory only, never localStorage/sessionStorage, cookies or URLs. Refresh/closing the page loses the session and requires login again. Successful logout revokes the token before clearing memory; a network/server failure displays retry feedback without claiming revocation. A protected-request 401 clears the session, and expiry triggers a sign-in prompt. Use HTTPS in deployment and treat XSS prevention as essential even with memory-only tokens. No refresh flow or cookie contract is invented.

Use the existing development seed accounts: requester@aegiscore.example (REQUESTER), approver-one@aegiscore.example or approver-two@aegiscore.example (APPROVER), and admin@aegiscore.example (ADMIN + REQUESTER). Enter the development-only SEED_PASSWORD used when seeding that database. No credentials are prefilled or embedded. Role priority for the initial redirect is ADMIN, then APPROVER, then REQUESTER; multi-role users can navigate all granted workspaces. Users without assigned roles can access their profile. API roles remain authoritative; route guards and hidden sidebar links are only UI controls.

Frontend structure: components/ui holds shared controls and feedback states; components/layout holds the responsive shell; features/auth manages in-memory login sessions; features/requests implements requester and approver workflows; services centralizes typed API requests; routes defines permissions and guards. Task 06 connects My Requests and Approval Inbox to the authenticated API, adds request submission and authorized request history, and supports confirmed approval and rejection. Amounts remain decimal strings; <=10,000 uses one approval stage and >10,000 uses two distinct approvers. The server assigns eligible approvers and remains authoritative.

Tests use explicit mocked API fixtures under Vitest/Testing Library for login, route permissions, request form validation, thresholds, idempotent retry, history, decision confirmations, version headers and decision errors. Backend workflow tests also cover eligible-approver selection, authorization and pagination. Tests do not prove browser layout fidelity; real-device and screen-reader testing remain outstanding.

## Admin dashboard and security (Tasks 07/08)

Admins can view database-backed request totals by status and active-user count, review users with their active state and roles, and replace role sets through the existing protected API. User pagination and the server's pending-assignment and last-active-admin guards remain in effect. The audit page queries append-only request events with category, acted-on approval stage, event-state and UTC date/date-range filters. Only ADMIN can call the admin overview, user-management and audit APIs; frontend route guards are additional navigation controls, not the security boundary.

No audit schema migration was added. Existing audit rows require a request reference, so successful role replacements are not represented in request audit history; a general administrative event model would need a separate design. Role changes still preserve transactional authorization, pending-assignment and last-active-admin protections. Admin overview and audit workflows have focused frontend tests; backend authorization and audit-filter checks are part of the authentication integration suite. Run `npm run test:auth` in `apps/api` against a dedicated seeded test database, and `npm run test` in `apps/web` for the frontend workflows.
