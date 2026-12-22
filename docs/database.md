# Task 02 database layer

The API package uses Node 22.12+, TypeScript, Prisma 7 with the PostgreSQL driver adapter, and bcrypt. Prisma packages use the 7.x release line rather than adopting the registry's Prisma 8 release candidate. Versions are recorded in package-lock.json.

## Local setup

Use a dedicated development PostgreSQL database (verified with PostgreSQL 18). From `apps/api`, run:

```powershell
npm ci
Copy-Item .env.example .env
# Edit .env with your development database URL and sample password.
npm run db:validate
npm run db:generate
npm run db:migrate
npm run db:seed
npm run typecheck
npm run test:db
```

The seed requires NODE_ENV=development and SEED_PASSWORD. Never point it at production. Four users use reserved example-domain addresses: admin@aegiscore.example, requester@aegiscore.example, approver-one@aegiscore.example and approver-two@aegiscore.example. The admin also holds REQUESTER to demonstrate multiple roles. Passwords are bcrypt hashes; existing users and fixture requests are preserved on repeat runs (changing SEED_PASSWORD does not reset existing hashes). Tests require the same sample password used on first seeding.

Three pending fixture requests have amounts 9,999, 10,000 and 10,001, with one, one and two assignments respectively. A separate 250-unit request is rejected with a reason. Submission and rejection audit fixtures contain only workflow state. Fixed fixture IDs make request seeding repeatable. Seed writes are transactional; no approval service is implemented.

## Persistence guarantees and limits

The six entity tables use UUID primary keys; UserRole uses a composite (user_id, role_id) primary key of UUID foreign keys. All relationships use restrictive foreign keys. UserRole supports multiple roles. Unique request/stage and request/approver assignments prevent duplicates and dual-stage assignees. A unique assignment decision prevents repeat decisions; its composite foreign key enforces matching assigned actor and stage. SQL checks enforce positive decimal amounts, threshold/stage counts, valid stages, pending/terminal active-stage consistency and nonblank rejection reasons. Indexes cover requester history, approver assignment lookup, role lookup and audit request/time queries.

Timestamps use PostgreSQL timestamptz(3), storing absolute instants; API rendering should use UTC. Audit events carry an event stage separately from the snapshot's next active stage. A trigger rejects UPDATE, DELETE and TRUNCATE on audit_events. A database owner can disable triggers; use a separate migration owner and restricted runtime role before deployment. Prisma schema does not express SQL checks/triggers: preserve them in migrations and do not replace migration deployment with db push.

Role/active eligibility, no self approval, assignment coverage, stage sequencing and atomic request/decision/audit workflow changes remain future service responsibilities per the architecture. This layer does not implement business logic or authorization.

## Verification

Validated schema, generated client and generated initial SQL using Prisma migrate diff. Applied the initial migration to an isolated loopback PostgreSQL 18 cluster on port 55432 and confirmed migrate status is up to date. Seed ran twice successfully. TypeScript checks and database integration tests passed, checking fixture relationships, role multiplicity, bcrypt hashes, thresholds, positive amounts, duplicate stages/approvers/decisions, rejection reasons and audit update/delete protection. Mutation tests roll back.

The normal sandbox initially blocked Prisma binary downloads and test process spawning; verification succeeded with approved execution outside those restrictions. Existing PostgreSQL data was not used. An initial test assumed Prisma P2004 for all checks; the PostgreSQL adapter returns DriverAdapterError for CHECK violations, and the assertion was corrected to match the actual constraint error.

No endpoints, JWT, authentication flow, approval engine or frontend were implemented. Stop after Task 02 for review.

Dependency audit limitation: the install reported 14 advisories (13 high, 1 moderate) in the dependency tree. A later audit request failed DNS resolution; a compatible npm audit fix attempt could not complete promptly. No clean security-audit result is claimed. Resolve these advisories before deployment. The isolated test cluster was stopped after verification; its ignored local data is retained for repeat tests.

## Admin dashboard and security (Tasks 07/08)

The admin overview aggregates request counts by status and active users from the existing tables. The admin audit endpoint reads AuditEvent rows and joins request category/reference and actor display name; it does not update audit data. Existing append-only triggers and migration files are unchanged. Role replacement remains transactional and retains the last-active-admin and pending-approval assignment checks. Role replacements are not request audit events because the current AuditEvent relation requires a request ID. No database migration or seed change was introduced for admin dashboards.

Task 07/08 dependency review: `npm audit --json` completed for both `apps/api` and `apps/web` lockfiles and reported zero advisories in each tree. No packages were changed. Earlier audit counts in this file describe older repository snapshots and are superseded by this current result.

## Request identity and versioning corrections

Request UUID remains the internal primary key. `reference` is a unique, non-null display reference generated by PostgreSQL, such as AEG-REQ-2026-00001. A global bigint sequence (never reset annually, NO CYCLE) allocates concurrency-safe suffixes; the UTC generation year supplies the prefix. Suffixes have at least five digits and grow without truncation. Rollbacks can leave gaps. The unique index is the final duplicate-value safeguard. Future services must omit reference from trusted submission input rather than accepting frontend references. Restricted runtime roles need sequence USAGE.

The new additive migration backfills existing requests with references using the migration's UTC year and version 1 without changing UUIDs or submission timestamps. Seed omits both fields on creation and preserves existing fixture values on repeats. The initial migration, constraints and audit triggers are unchanged.

`version` maps to PostgreSQL `version`, an integer NOT NULL DEFAULT 1. Future optimistic concurrency control can update a request only where both id and the previously read version match, incrementing version atomically in the same transaction as decision and audit writes. A zero-row update indicates a stale request. This task adds the field only; no approval services or automatic version increments are implemented.

Correction verification: Prisma validation and client generation passed; the request_identity migration deployed against the preserved PostgreSQL 18 test database and redeployment found no pending migrations. Seed execution, TypeScript checks and database tests passed. Added tests verify unique display references, duplicate-reference rejection, and default version 1 on newly inserted rows, with mutation tests rolled back. Existing constraint and audit protection tests also passed. The initial migration checksum was verified unchanged. Initial seed/tests failed due to a local Prisma 7.10.1 CLI versus 7.2.0 client mismatch; reinstalling aligned 7.2.0 packages locally (without manifest/lockfile edits) resolved that failure. Existing dependency audit limitations remain.

## Self-review findings

The reference default is server-generated, but privileged SQL/Prisma callers can still supply or change a reference. Future API input allowlists must reject client-controlled reference/version values. A unique index prevents duplicates, not arbitrary display formats. Sequence allocations can leave gaps and must not be reset; manual references that collide with future generated references cause rejected inserts rather than duplicate storage.

Version defaults to 1 and is non-null, but the database does not increment it or require positive values on explicit writes. Future services must atomically compare/increment the version; optimistic concurrency behavior is not implemented or tested here. Active-approver eligibility, self-approval prevention, assignment coverage and sequential workflow authorization remain future service checks as explicitly planned.

The development cluster uses loopback trust authentication and an owner account only for local verification. Production runtime-role privileges, sequence grants and owner separation have not been verified. timestamptz preserves instants; PostgreSQL displays them in the session timezone (the local cluster defaults to Asia/Colombo), so callers must explicitly render UTC. Seed requires development mode but cannot independently prove the supplied database is non-production.

A fresh npm audit during review completed and reported 14 vulnerabilities (13 high, 1 moderate). No security-clean claim is made and no dependency upgrade was attempted during this scoped review.

Self-review verification reran validation, generation, migration deployment, seed twice, TypeScript checks and expanded database tests against the preserved database. Tests include 12 concurrent reference allocations and direct PostgreSQL default/nullability inspection. Both migrations, seed and the same tests also passed on a separate empty database named aegiscore_review_20261222; no database was reset or deleted. The initial migration checksum still matches the applied database record. A clean npm ci, year-boundary/exhaustion behavior, restricted-role access and large-table migration performance were not tested.

## Task 04 workflow migration and verification

Historical Task 02 notes above describe the state at that review. Task 04 implements the previously deferred workflow checks, reference/version input allowlists and atomic compare/increment of version. Migration 20261222030000_workflow_audit adds APPROVAL_GRANTED, APPROVAL_STAGE_ADVANCED and REQUEST_APPROVED, keeping STAGE_APPROVED for existing data. It replaces only the event-stage CHECK to recognize the new values; UPDATE/DELETE/TRUNCATE audit protection is untouched.

All four migrations deployed successfully from empty into a separate aegiscore_workflow_20261222 local database, then seed ran. The new migration also deployed to the existing isolated fixture database. Workflow tests use their own database and preserve append-only events; baseline auth/database tests use the original fixture database, sequentially. The rollback test installs a temporary audit INSERT-failure trigger and removes it in finally; it requires owner permissions and must never run on shared data.

Use npm run test:workflow for threshold, validation, assignment, ownership, sequential approval/rejection, audit rollback and independent-client concurrency coverage. Prior migrations and existing auth/database tests are not changed. No new package dependency or environment variable is required. Production restricted-role permissions, external deployment and the existing dependency advisories remain unverified/unresolved.

## Task 04 business-rule hardening

Migration 20261222040000_submission_idempotency creates submission_receipts with requester_id/key composite primary key, restrictive user/request foreign keys, payload_hash CHAR(64), original response JSONB, created_at timestamptz, key-format CHECK and request_id index. It adds no columns to existing business entities and does not change prior migrations or audit triggers.

Receipt persistence is in the submission transaction. SHA-256 covers normalized business input, not credentials. Stored JSON contains safe business response fields. Receipts are retained indefinitely: no expiration/key reuse or cleanup job exists. A future retention policy must preserve retry guarantees.

Submission, approval/rejection and role changes share the existing transaction-level advisory lock before database role/assignment checks. This protects receipt replay and pending-role changes across processes; unique constraints provide a final duplicate safeguard. It limits concurrent write throughput. Privileged out-of-band SQL does not participate.

All five migrations deployed and seed ran against a separate aegiscore_business_20261222 test database. npm run test:hardening and the existing workflow suite ran there; auth/database regression suites use the original isolated fixture database. Tests retain append-only history and their isolated role-removal user, with no destructive reset. No dependency or environment additions.
