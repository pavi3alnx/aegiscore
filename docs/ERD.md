# Entity relationship and data rules

The Prisma schema is `apps/api/prisma/schema.prisma`. PostgreSQL migrations are the source of truth for checks, generated request references, and append-only audit protection that Prisma cannot express directly.

```mermaid
erDiagram
  users ||--o{ user_roles : holds
  roles ||--o{ user_roles : grants
  users ||--o{ requests : submits
  requests ||--|{ approval_assignments : requires
  users ||--o{ approval_assignments : assigned
  approval_assignments ||--o| approval_decisions : receives
  users ||--o{ approval_decisions : decides
  requests ||--|{ audit_events : records
  users ||--o{ audit_events : acts
  users ||--o{ submission_receipts : owns
  requests ||--o{ submission_receipts : replays
```

| Entity / table | Fields and constraints |
| --- | --- |
| User / `users` | UUID primary key, unique email, bcrypt `password_hash`, `display_name`, `is_active`, UTC creation timestamp |
| Role / `roles` | UUID primary key, unique name: REQUESTER, APPROVER, ADMIN |
| UserRole / `user_roles` | User and role foreign keys; composite primary key supports multiple roles per user |
| Request / `requests` | UUID primary key, unique database-generated display `reference`, integer `version` default 1, requester foreign key, type EXPENSE/ACCESS, separate category and reason, positive `decimal(18,2)` amount, PENDING/APPROVED/REJECTED status, required stages, active stage, submitted and updated timestamps |
| ApprovalAssignment / `approval_assignments` | UUID primary key, request foreign key, stage and approver foreign key; unique request/stage and request/approver pairs |
| ApprovalDecision / `approval_decisions` | UUID primary key, unique assignment foreign key, assigned actor, stage, APPROVED/REJECTED outcome, rejection reason, UTC decision time; composite foreign key matches actor and stage to the assignment |
| AuditEvent / `audit_events` | UUID primary key, actor and request foreign keys, action, UTC event time, nullable acted-on stage, nullable previous-state JSON, new-state JSON |
| SubmissionReceipt / `submission_receipts` | Requester/key composite primary key, normalized-payload SHA-256 digest, request foreign key, original safe response JSON and creation timestamp |
| RevokedToken / `revoked_tokens` | SHA-256 token digest primary key and expiry timestamp; raw bearer tokens are not stored |

## Integrity and workflow rules

- PostgreSQL checks enforce positive amounts, valid stage values, threshold/stage-count consistency, terminal active-stage consistency, and a meaningful rejection reason.
- Requests at or below 10,000 have one stage. Requests above 10,000 have two distinct approvers.
- The backend automatically selects active APPROVER users. It excludes the requester, counts every undecided assignment on a PENDING request (including a waiting later stage), and breaks equal workloads by ascending stable user ID. Stage 2 is actionable only after stage 1 approval.
- Only the assigned approver can decide an active stage. The requester cannot approve their own request. These cross-table rules are enforced in the transactional service, not by ordinary CHECK constraints.
- `category` and `reason` are separate fields. Request `submitted_at` is server-recorded. `rejection_reason` is separate and required when the outcome is rejected.
- Decimal amounts remain decimal strings in API JSON and use Prisma Decimal in the backend. Floating-point arithmetic is not used.
- Foreign keys restrict deletion of referenced users, requests, assignments and history. No cascade deletes are used for business history.
- `APPROVER_REASSIGNED` is an audit action with stage 1 or 2. It records previous/new approver IDs in the new-state JSON without rewriting prior decisions or events.

## Indexes, references and audit history

Indexes cover requester history, approver assignment lookup, role lookup, audit request/time queries, audit event time, decision actor lookup, and submission receipt request lookup.

Request UUID remains the internal identifier. PostgreSQL generates a unique human-readable reference such as `AEG-REQ-2026-00001` using a non-cycling sequence; rollback gaps are valid. The frontend cannot submit a trusted reference. `version` starts at 1 and the approval service compares and increments it atomically for optimistic concurrency.

Audit events capture actor, action, request, timestamp and before/after workflow snapshots. Database triggers reject UPDATE, DELETE and TRUNCATE. API audit routes are read-only. Role replacement is not stored in `audit_events` because that model requires a request reference; general administrative events would need a separate model decision and migration.

The demo seed contains ten active accounts at reserved `example.com` addresses with 2 ADMIN, 3 REQUESTER, and 5 APPROVER accounts. The isolated `aegiscore_test` seed adds four legacy integration fixtures. Demo plaintext credentials exist only in the ignored local `apps/api/.demo-credentials.txt`; the database stores bcrypt hashes. See the [README setup and demo guide](../README.md#local-setup).
