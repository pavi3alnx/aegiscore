# Entity design (proposed, not migrated)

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
```

| Entity / table | Principal fields and constraints |
| --- | --- |
| User / users | id PK, email unique, password_hash, display_name, is_active, created_at |
| Role / roles | id PK, name unique: REQUESTER, APPROVER, ADMIN |
| UserRole / user_roles | user_id FK, role_id FK; composite PK |
| Request / requests | id PK, requester_id FK, type EXPENSE/ACCESS, category, reason, amount decimal(18,2), status PENDING/APPROVED/REJECTED, required_stages, active_stage nullable, submitted_at, updated_at |
| ApprovalAssignment / approval_assignments | id PK, request_id FK, stage, approver_id FK; unique(request_id, stage), unique(request_id, approver_id) |
| ApprovalDecision / approval_decisions | id PK, assignment_id unique FK, actor_id FK, outcome APPROVED/REJECTED, rejection_reason nullable, decided_at |
| AuditEvent / audit_events | id PK, actor_id FK, action REQUEST_SUBMITTED/STAGE_APPROVED/REQUEST_REJECTED, occurred_at, stage nullable, request_id FK, previous_state JSON nullable, new_state JSON |

Supporting join and assignment tables provide multiple roles and explicit stage ownership. Use UUID identifiers. Map Prisma models and fields to plural snake_case tables and snake_case columns. Enum values use UPPER_SNAKE_CASE.

Plan checks for strictly positive amount (amount > 0), stage in (1,2), required_stages in (1,2), threshold/stage-count consistency and nonblank rejection reasons. Terminal requests have no active stage. Enforce assignment count, stage eligibility, actor matching assigned approver, role membership, no self approval and sequential execution transactionally; cross-table rules require service checks or deliberately designed database triggers, not ordinary CHECK constraints. Distinct stage assignees plus unique decisions prevent repeat and dual-stage approval.

Index requests(requester_id, submitted_at), approval_assignments(approver_id, request_id), audit_events(request_id, occurred_at), audit_events(occurred_at), and user_roles(role_id). Consider an audit new-state status expression index after query measurement. Foreign keys should restrict deletion of referenced users/requests/assignments; no cascading deletion of history. API does not expose deletion of decisions or events.

Request `category` and `reason` are separate required fields. `submitted_at` is the server-recorded submission timestamp. Use decimal(18,2) and decimal arithmetic throughout; never calculate amounts with floating-point values. Decision `rejection_reason` is separate from the original request `reason` and is required and nonblank for rejection.

Implementation assumption: `users.is_active` represents account eligibility. The server validates every submitted approver ID against active status and APPROVER membership, excludes the requester, and requires different approvers for stages 1 and 2. Frontend IDs are untrusted.

Audit `stage` records the stage acted on (1 or 2) for a decision and is null for submission. It is distinct from the next active stage in `new_state`. Category filters join the associated request; state filters use the event snapshot and date filters use `occurred_at`.
