# API plan

All paths use `/api/v1`. JSON request/response bodies; authenticated routes use a verified bearer JWT. Validate IDs, enum values, strings and pagination. Decimal amounts travel as strings, must be strictly positive, and use decimal(18,2) precision and decimal arithmetic without floating-point calculations. This is a contract proposal, not implemented endpoints.

| Method and path | Authorization | Proposed behavior |
| --- | --- | --- |
| POST /auth/login | Public | Verify credentials and return token; generic invalid-credential response |
| GET /users/me | Authenticated | Current identity and roles |
| GET /approvers | REQUESTER | Eligible active approver IDs/display names, excluding self; paginated |
| POST /requests | REQUESTER | Submit type, category, reason, amount and assignments [{stage, approverId}]; 201 with request |
| GET /requests | REQUESTER | Paginated own history |
| GET /approvals/inbox | APPROVER | Paginated own assigned, PENDING, active-stage requests |
| POST /requests/:id/decisions | APPROVER plus assignment | Submit outcome APPROVED/REJECTED and rejectionReason (required and nonblank for rejection); stage inferred from active assignment; 201 with decision and resulting request state |
| GET /requests/:id/history | Owner, assigned APPROVER or ADMIN | Request details, current status/activeStage, submittedAt, decisions (including rejectionReason), and ordered audit events |
| GET /audit?category=&stage=&state=&date= | ADMIN | Paginated events filtered by request category, decision stage, new-state status and event date |
| GET /users | ADMIN | Paginated user summaries and roles |
| PUT /users/:id/roles | ADMIN | Replace role set with validated role names |

Additional auth, user and approver endpoints support the required UI; user provisioning remains undecided. No public registration or password-reset scope is assumed.

Audit `state` accepts PENDING, APPROVED or REJECTED and refers to the snapshot after the event. Proposed `date` is YYYY-MM-DD in UTC, implemented as a half-open day interval; timezone needs confirmation. Lists use bounded `limit` (default 20, maximum 100) and opaque cursor, ordered by timestamp and ID for stable pagination.

Use 400 for invalid input, 401 for absent/invalid authentication, 403 for denied roles/actions, 404 for missing or hidden resources, and 409 for an already-decided stage or incompatible workflow state. Return consistent errors `{error: {code, message}}`; no stack traces or credentials. Choose 404 for request reads by unrelated users to avoid exposing existence. Failed requests must not write success audit events.

Submission and decision responses are sent only after the complete database transaction commits. Audit and decision update/delete endpoints are deliberately absent. Role changes should gain a separate administrative audit event design if that scope is approved; required request audit events always include request ID.

Submission fields `category` and `reason` are separate and required. The server records `submittedAt` (database `submitted_at`); clients do not supply the authoritative timestamp.

`GET /requests` returns paginated own request summaries including type, category, reason, amount, status, activeStage and submittedAt. `GET /requests/:id/history` returns `{request, decisions, auditEvents}`: request contains those same details and current state; decisions contain stage, actor, outcome, decidedAt and rejectionReason (database `rejection_reason`). This includes the rejection reason when rejected. `activeStage` is null for terminal requests.

For example: `GET /api/v1/audit?category=TRAVEL&stage=1&state=APPROVED&date=2026-12-22`. All provided filters combine with AND. `category` matches the associated request category; `stage` accepts 1 or 2 and matches the stage acted on in the audit event, excluding submission events whose stage is null. It does not match the next active stage. State reflects the event snapshot rather than the request?s later current state. Date applies to audit `occurred_at`, not request submission time.

Implementation assumption: requesters select approvers. The backend validates every supplied approverId for active account status and current APPROVER role, excludes the requester, requires distinct stage 1/stage 2 assignees, and validates required stage coverage. Never trust frontend approver IDs or the eligibility list alone. Only the assigned approver can decide an active stage.
