# Entity relationship diagram and database model

The diagram and table details below are checked against `apps/api/prisma/schema.prisma` and the applied PostgreSQL migrations. A read-only inspection of local `aegiscore` on 2026-12-23 confirmed all ten application tables, the documented enum values, six applied migrations, and the append-only trigger definition. Prisma-generated migrations remain authoritative for SQL checks, the reference function, and trigger behavior.

```mermaid
erDiagram
  users {
    UUID id PK
    STRING email UK
    STRING password_hash
    STRING display_name
    BOOLEAN is_active
    TIMESTAMPTZ created_at
  }
  roles {
    UUID id PK
    ROLE_NAME name UK
  }
  user_roles {
    UUID user_id PK, FK
    UUID role_id PK, FK
  }
  requests {
    UUID id PK
    STRING reference UK
    INTEGER version
    UUID requester_id FK
    REQUEST_TYPE type
    STRING category
    STRING reason
    DECIMAL_18_2 amount
    REQUEST_STATUS status
    INTEGER required_stages
    INTEGER active_stage
    TIMESTAMPTZ submitted_at
    TIMESTAMPTZ updated_at
  }
  approval_assignments {
    UUID id PK
    UUID request_id FK
    INTEGER stage
    UUID approver_id FK
  }
  approval_decisions {
    UUID id PK
    UUID assignment_id FK, UK
    UUID actor_id FK
    INTEGER stage
    DECISION_OUTCOME outcome
    STRING rejection_reason
    TIMESTAMPTZ decided_at
  }
  audit_events {
    UUID id PK
    UUID actor_id FK
    AUDIT_ACTION action
    UUID request_id FK
    TIMESTAMPTZ occurred_at
    INTEGER stage
    JSON previous_state
    JSON new_state
  }
  revoked_tokens {
    CHAR_64 token_hash PK
    TIMESTAMPTZ expires_at
  }
  submission_receipts {
    UUID requester_id PK, FK
    VARCHAR_128 key PK
    CHAR_64 payload_hash
    UUID request_id FK
    JSON response
    TIMESTAMPTZ created_at
  }
  users ||--o{ user_roles : has
  roles ||--o{ user_roles : grants
  users ||--o{ requests : submits
  requests ||--o{ approval_assignments : has
  users ||--o{ approval_assignments : receives
  approval_assignments ||--o| approval_decisions : has
  users ||--o{ approval_decisions : acts
  requests ||--o{ audit_events : records
  users ||--o{ audit_events : authors
  users ||--o{ submission_receipts : submits
  requests ||--o{ submission_receipts : references
```

`revoked_tokens` is intentionally standalone: it stores a SHA-256 digest and expiry, not a user foreign key or raw token. It is not connected to the diagram.

## Tables

| PostgreSQL table       | Columns and constraints (Prisma names in parentheses where mapped)                                                                                                                                                                                                                                                                                            |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                | `id` UUID PK; `email` unique; `password_hash`; `display_name`; `is_active` default true; `created_at` UTC timestamptz.                                                                                                                                                                                                                                        |
| `roles`                | `id` UUID PK; `name` unique `RoleName` enum (`REQUESTER`, `APPROVER`, `ADMIN`).                                                                                                                                                                                                                                                                               |
| `user_roles`           | `user_id`, `role_id` UUID FKs; composite PK `(user_id, role_id)`; role lookup index. Enables multiple roles per user.                                                                                                                                                                                                                                         |
| `requests`             | `id` UUID PK; `reference` unique, DB-generated; `version` integer default 1; `requester_id` FK; `type` `EXPENSE`/`ACCESS`; separate `category` and `reason`; positive `amount` numeric(18,2); `status` `PENDING`/`APPROVED`/`REJECTED`; `required_stages`; nullable `active_stage`; `submitted_at`, `updated_at` UTC timestamptz. Requester/submission index. |
| `approval_assignments` | `id` UUID PK; `request_id` FK; stage; `approver_id` FK. Unique `(request_id, stage)`, `(request_id, approver_id)`, and `(id, approver_id, stage)`; approver/request index.                                                                                                                                                                                    |
| `approval_decisions`   | `id` UUID PK; unique `assignment_id`; `actor_id` FK; stage; `outcome` enum; nullable `rejection_reason`; UTC `decided_at`. Composite FK `(assignment_id, actor_id, stage)` references assignment `(id, approver_id, stage)`. Unique `(assignment_id, actor_id, stage)` and actor index.                                                                       |
| `audit_events`         | `id` UUID PK; `actor_id`, `request_id` FKs; `action` `AuditAction`; UTC `occurred_at`; nullable stage and previous-state JSON; required new-state JSON. Indexes on request/time, time, and actor. A PostgreSQL statement trigger rejects UPDATE, DELETE, and TRUNCATE.                                                                                        |
| `revoked_tokens`       | `token_hash` fixed char(64) PK; UTC `expires_at`; expiry index. Raw bearer tokens are not stored.                                                                                                                                                                                                                                                             |
| `submission_receipts`  | composite PK `(requester_id, key)`; requester and request FKs; SHA-256 `payload_hash`; saved response JSON; UTC `created_at`; key-format check and request index.                                                                                                                                                                                             |

## Enums and integrity rules

PostgreSQL enum values verified in local `aegiscore`:

- `RoleName`: `REQUESTER`, `APPROVER`, `ADMIN`.
- `RequestType`: `EXPENSE`, `ACCESS`.
- `RequestStatus`: `PENDING`, `APPROVED`, `REJECTED`.
- `DecisionOutcome`: `APPROVED`, `REJECTED`.
- `AuditAction`: `REQUEST_SUBMITTED`, `STAGE_APPROVED`, `REQUEST_REJECTED`, `APPROVAL_GRANTED`, `APPROVAL_STAGE_ADVANCED`, `REQUEST_APPROVED`, `APPROVER_REASSIGNED`.

SQL checks enforce positive amounts, amount/stage thresholds, allowed stage values, terminal versus active-stage consistency, rejection-reason presence, audit action/stage consistency, and idempotency-key format. Foreign keys use restrictive deletion. A unique decision assignment prevents more than one decision per stage assignment.

Requests at or below 10,000 require one stage; requests above 10,000 require two distinct approvers. The service selects active APPROVER users, excludes the requester, counts every undecided assignment on PENDING requests (including later waiting stages), and breaks ties by ascending stable user ID. Stage 2 is not actionable before Stage 1 approval. These cross-row authorization and workflow rules are enforced transactionally by the API, not by ordinary SQL CHECK constraints.

Amounts use Prisma Decimal / PostgreSQL `numeric(18,2)`; API amounts are decimal strings and avoid floating-point arithmetic. Request UUIDs are internal identifiers. A PostgreSQL function and non-cycling sequence generate unique references such as `AEG-REQ-2026-00001`; sequence gaps after rollbacks are valid. `version` defaults to 1 and is used in optimistic concurrency checks.

Audit rows are append-only through the database trigger. Reassignment records `APPROVER_REASSIGNED` with the actor, request, stage, prior/new workflow snapshots, and prior/new approver IDs; it does not edit old events or decisions. General user role changes are not request audit events because `audit_events.request_id` is required. See [database setup](database.md) and [API contracts](API.md).
