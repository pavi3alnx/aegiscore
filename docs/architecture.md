# Architecture

Use a single Express API and a React SPA backed by one PostgreSQL database. Keep this as a small monorepo without microservices, queues or a generic workflow engine. Prisma handles persistence; database constraints complement service authorization.

## Modules

| Module | Responsibility |
| --- | --- |
| Authentication | Login, logout/revocation, bcrypt verification, JWT issuance and verification |
| Users and roles | Multiple roles per user; administrator role management |
| Requests | Validate submission, ownership, amount and required stages |
| Approvals | Stored assignments, active-stage inbox and decisions |
| Audit | Append-only events and authorized history/filter queries |
| Admin | Database-backed overview, all-request list/detail, secure approver reassignment, user management and audit queries |

Routes validate inputs and invoke services. Services enforce permissions and workflow rules in database transactions. The frontend never determines authorization. Read current database roles when authorizing so role changes do not leave stale token privileges.

## Workflow

Submission creates a PENDING request, its assignments and a submission audit event atomically. Amount <= 10,000 requires stage 1; amount > 10,000 requires stages 1 and 2. Only the earliest undecided stage is actionable.

| Current state | Action | New state |
| --- | --- | --- |
| No request | Submit | PENDING, active stage 1 |
| PENDING | Approve stage 1 of two | PENDING, active stage 2 |
| PENDING | Approve final stage | APPROVED |
| PENDING | Reject active stage with reason | REJECTED |

```mermaid
stateDiagram-v2
  [*] --> PendingStage1: submit request
  PendingStage1 --> PendingStage2: approve stage 1 when two stages required
  PendingStage1 --> Approved: approve final stage when one stage required
  PendingStage1 --> Rejected: reject active stage with reason
  PendingStage2 --> Approved: approve stage 2
  PendingStage2 --> Rejected: reject active stage with reason
  Approved --> [*]
  Rejected --> [*]
```

Stage 2 assignments may exist while the request is in `PendingStage1`, but they are not actionable until the stage 1 approval transition. Every transition and its audit event commit atomically.

APPROVED and REJECTED are terminal. No editing, resubmission or cancellation is planned. Decision, request state update and audit event commit together. Lock the request row (or use equivalent conditional concurrency control) and recheck state inside the transaction; enforce one decision per assignment. Failed operations roll back without success events.

Audit snapshots contain workflow state, including status and active stage, not whole user records or credentials. Capture actor, action, server timestamp, request ID, previous state and new state. Submission has null previous state. Expose no audit update/delete routes. Existing PostgreSQL triggers reject audit updates, deletes and truncates. A privileged database owner can still alter database protections.

## Implementation assumptions

- Submission contains request type, category, amount and reason only. The API automatically assigns active APPROVER users using the least-loaded strategy, counting undecided assignments on PENDING requests including waiting later stages. Candidates tie-break by ascending stable user ID; two-stage requests receive distinct approvers and exclude the requester. Only assigned approvers can decide their active stages. Administrators may reassign undecided stages on pending requests through a version-checked transaction.
- ACCESS requests use the same positive amount threshold as EXPENSE requests; this is an implementation assumption because no separate access amount semantics were prescribed.
- Amounts use decimal units, never floating-point arithmetic; persistence uses decimal(18,2), with strictly positive amounts (amount > 0).
- Only active-stage assignments appear in the pending inbox. APPROVER removal is rejected while any undecided assignment belongs to a PENDING request.
- History is visible to the owner, any assigned approver with APPROVER role, or ADMIN. ADMIN does not gain decision powers automatically.

## Frontend pages

Login, requester history and submission, request detail/history, approver inbox and decisions, admin overview, admin user-role management and admin audit filters are implemented with the shared responsive layout. Admin statistics and audit entries come from protected APIs. Client route guards improve navigation; API authorization remains authoritative.

## Open questions

ACCESS uses the shared positive Decimal(18,2) amount threshold as an implementation assumption because no separate access amount semantics were prescribed. User provisioning remains out of scope. Audit date filters use UTC calendar days.

## Request history and audit filters

Requests have separate category and reason fields and a server-recorded submitted_at timestamp. Request history returns request details, current status and active_stage (null when terminal), submitted_at, approval decisions and their rejection_reason when rejected. The original request reason remains distinct from a decision rejection_reason.

Admin audit filters support category, stage, state and date together. Category comes from the associated request; stage is the event's decision stage (null for submission), not the next active stage; state is the event's new-state status; date uses the event timestamp. Exact UTC day or inclusive UTC date range is supported. Role replacement is not in this request-audit model because AuditEvent requires a request reference; general administrative events need a separate model decision.

## Task 04 implementation

Requests module separates validation, shared data projections, submission, decisions, queries and Express routes. Existing authentication/RBAC middleware protects routes. Server allowlists inputs, validates stored approvers and uses Prisma Decimal for positive Decimal(18,2) amounts. Submission creates the request, explicit assignments and initial audit in one transaction.

Decision service first locks the request using parameterized SELECT FOR UPDATE, then rereads active role, assignments, decisions and current state. The If-Match version must equal stored version. A conditional update also matches status, active stage and version, incrementing version once. The decision and audit events commit in that transaction. Separate Prisma clients in tests demonstrate duplicate and competing approve/reject attempts produce exactly one winner. Rollback tests simulate audit persistence failure and verify no state/decision leaks.

The existing unique assignment/decision constraints remain a final safeguard. Stage 2 requires a completed prior APPROVED decision by a different actor. A rejection at either stage ends the workflow; no further actions are accepted. Single-stage approvals emit APPROVAL_GRANTED + REQUEST_APPROVED; nonfinal approvals emit APPROVAL_GRANTED + APPROVAL_STAGE_ADVANCED. Both events describe one transition with the same snapshots and timestamp.

Inbox predicates use the authenticated approver and match assignment stage to active stage. Owner list is scoped in SQL. History permits owner, assigned APPROVER or ADMIN and uses RepeatableRead for consistent state/decisions/audit. Lists use bounded UUID keyset pagination.

Category is free-form meaningful text <=100 characters; request/rejection reasons <=2,000. ACCESS retains the shared amount-based workflow assumption. Optional request-submission idempotency and pending-assignment role-removal protection are implemented. No category catalog is added.

## Task 04 business-rule hardening

Submission receipts use requester/key uniqueness, a digest of normalized validated payload and an original safe JSON response. The receipt, request, assignments and audit event commit atomically. Replays use the saved response rather than the current request; conflicts return 409. Receipts do not expire. Category remains bounded free text; both request types share one Decimal threshold helper.

Submission, decisions, role replacement and admin reassignment use pg_advisory_xact_lock(73103, 1). Reassignment also locks the request row, verifies the current If-Match version, checks active approver eligibility and distinctness, increments request version, updates one undecided assignment, and appends its audit event atomically. Role removal checks all undecided assignments on PENDING requests, including waiting stage two, and rejects APPROVER removal with 409. The coarse lock preserves these invariants across processes; higher write throughput needs a reviewed finer-grained protocol.

See docs/API.md for key format/normalization and docs/database.md for receipt schema. npm run test:hardening covers both thresholds, normalized replay, conflicts, concurrent duplicates, retries and role/approval races.

## Admin dashboard and QA setup

The admin overview groups real request counts by status and counts active users. Admin user listing exposes active status and role sets; replacement retains the last-active-admin and pending-assignment safeguards. The audit API reads append-only request events and supports request category, acted-on stage, event-state, UTC date and inclusive date-range filters. Role changes are not request audit events because the current AuditEvent requires a request ID.

Development seeding creates ten active `example.com` demo accounts with per-account bcrypt hashes. On `aegiscore`, seeding requires the explicit process-only `ALLOW_AEGISCORE_SEED=1` confirmation and creates no requests; optional `aegiscore_demo` receives four deliberate examples. Legacy integration users and fixture requests are created only when the target is `aegiscore_test`. Ordinary seeding never removes unrelated records. The explicit `db:demo-reset-fixtures` command removes only recognized legacy fixture requests/accounts after a confirmation flag and only from `aegiscore_demo`. Demo plaintext passwords are generated into an ignored local file with role, email and password columns; no plaintext demo password is committed or logged. See the README for setup instructions.

Admin reassignment uses existing audit request, actor, stage, timestamp and previous/new state columns. `APPROVER_REASSIGNED` stores prior/new approver IDs in `newState`; the append-only trigger remains unchanged.
