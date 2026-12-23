# API plan

## Implemented endpoint reference

Base path is `/api/v1`. Except for login, endpoints require `Authorization: Bearer <accessToken>`. Role checks are performed by the backend using current database roles; ADMIN does not implicitly include another role. JSON bodies and successful JSON responses use `application/json`; amounts are decimal strings.

| Method and path                                           | Access                                          | Request                                                                                        | Success response                                                                                      | Important errors                                                                                                                                                          |
| --------------------------------------------------------- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/login`                                        | Public                                          | `{email,password}`                                                                             | `200 {accessToken,tokenType,expiresIn,user}`                                                          | `400 INVALID_INPUT`, `401 INVALID_CREDENTIALS`, `429 RATE_LIMITED`                                                                                                        |
| `POST /auth/logout`                                       | Any valid active-user token                     | No body                                                                                        | `204`, empty body; current token is revoked                                                           | `401 UNAUTHENTICATED`                                                                                                                                                     |
| `GET /users/me`                                           | Any valid active-user token                     | None                                                                                           | `200 {user:{id,email,displayName,roles}}`                                                             | `401 UNAUTHENTICATED`                                                                                                                                                     |
| `POST /requests`                                          | REQUESTER                                       | `{type,category,amount,reason}`; optional `Idempotency-Key`                                    | `201 {request}` and quoted version `ETag`                                                             | `400 INVALID_INPUT` / `INVALID_IDEMPOTENCY_KEY`, `401`, `403`, `409 INSUFFICIENT_APPROVERS` / `IDEMPOTENCY_CONFLICT`                                                      |
| `GET /requests?limit=&cursor=`                            | REQUESTER                                       | Limit 1–100 (default 20); UUID cursor                                                          | `200 {requests,nextCursor}` (own requests)                                                            | `400 INVALID_INPUT`, `401`, `403`                                                                                                                                         |
| `GET /requests/:id/history`                               | Owner, assigned APPROVER, or ADMIN              | UUID path ID                                                                                   | `200 {request,decisions,auditEvents}` and version `ETag`                                              | `400 INVALID_INPUT`, `401`, `404 NOT_FOUND` (also unrelated requester)                                                                                                    |
| `POST /requests/:id/decisions`                            | APPROVER; caller must be current assigned actor | `If-Match: "<version>"`; `{decision:"APPROVE"}` or `{decision:"REJECT",rejectionReason:"..."}` | `201 {request,decision}` and new version `ETag`                                                       | `400 INVALID_INPUT`, `401`, `403 FORBIDDEN`, `404`, `409 STALE_REQUEST` / `INVALID_STAGE` / `INVALID_ASSIGNMENTS`, `428 VERSION_REQUIRED`                                 |
| `GET /approvals/inbox?limit=&cursor=`                     | APPROVER                                        | Limit 1–100 (default 20); UUID cursor                                                          | `200 {requests,nextCursor}` for caller's active undecided assignments                                 | `400 INVALID_INPUT`, `401`, `403`                                                                                                                                         |
| `GET /users?limit=&cursor=`                               | ADMIN                                           | Limit 1–100 (default 20); UUID cursor                                                          | `200 {users,nextCursor}` with safe identity, active state, roles                                      | `400 INVALID_INPUT`, `401`, `403`                                                                                                                                         |
| `PUT /users/:id/roles`                                    | ADMIN                                           | `{roles:["REQUESTER","APPROVER"]}`; empty array subject to last-admin rule                     | `200 {userId,roles}`                                                                                  | `400 INVALID_INPUT`, `401`, `403`, `404`, `409 LAST_ACTIVE_ADMIN` / `PENDING_APPROVAL_ASSIGNMENTS`                                                                        |
| `GET /admin/overview`                                     | ADMIN                                           | None                                                                                           | `200 {totalRequests,pendingRequests,approvedRequests,rejectedRequests,activeUsers,byStatus}`          | `401`, `403`                                                                                                                                                              |
| `GET /admin/requests?status=&limit=&cursor=`              | ADMIN                                           | Optional status enum, limit 1–100 (default 20), UUID cursor                                    | `200 {requests,nextCursor}` with requester and assignment summaries                                   | `400 INVALID_INPUT`, `401`, `403`                                                                                                                                         |
| `GET /admin/approvers`                                    | ADMIN                                           | None                                                                                           | `200 {approvers}` of active APPROVER users                                                            | `401`, `403`                                                                                                                                                              |
| `GET /admin/requests/:id`                                 | ADMIN                                           | UUID path ID                                                                                   | `200 {request,decisions,auditEvents}` with safe actor/requester/approver summaries and version `ETag` | `400 INVALID_INPUT`, `401`, `403`, `404 NOT_FOUND`                                                                                                                        |
| `PUT /admin/requests/:id/assignments/:stage`              | ADMIN                                           | `If-Match: "<version>"`; `{approverId:"<uuid>"}`                                               | `200 {assignment,event}`                                                                              | `400 INVALID_INPUT` / `INVALID_APPROVER`, `401`, `403`, `404`, `409 STALE_REQUEST` / `REQUEST_CLOSED` / `STAGE_COMPLETED` / `DUPLICATE_APPROVER` / `ASSIGNMENT_UNCHANGED` |
| `GET /audit?category=&stage=&state=&date=&limit=&cursor=` | ADMIN                                           | Optional filters and pagination; alternatively both `from` and `to`                            | `200 {events,nextCursor}`                                                                             | `400 INVALID_INPUT`, `401`, `403`                                                                                                                                         |

Unknown routes return `404 NOT_FOUND`. Malformed JSON returns `400 INVALID_JSON`, bodies over 16 KB return `413 BODY_TOO_LARGE`, and unexpected failures return `500 INTERNAL_ERROR` with a generic message. Errors have the form `{ "error": { "code": "...", "message": "..." } }`; stack traces and database details are not returned to clients.

### Example requests and responses

Login success (token abbreviated):

```json
{
  "accessToken": "<bearer token>",
  "tokenType": "Bearer",
  "expiresIn": 3600,
  "user": {
    "id": "<uuid>",
    "email": "requester@example.com",
    "displayName": "Demo Requester",
    "roles": ["REQUESTER"]
  }
}
```

Request submission:

```http
POST /api/v1/requests HTTP/1.1
Authorization: Bearer <accessToken>
Content-Type: application/json
Idempotency-Key: req-2026-0001

{"type":"EXPENSE","category":"TRAVEL","amount":"10001.00","reason":"Customer visit"}
```

```http
HTTP/1.1 201 Created
ETag: "1"
Content-Type: application/json

{"request":{"id":"<uuid>","reference":"AEG-REQ-2026-00001","version":1,"type":"EXPENSE","category":"TRAVEL","amount":"10001.00","reason":"Customer visit","status":"PENDING","requiredStages":2,"activeStage":1,"assignments":[{"stage":1,"approverId":"<uuid>"},{"stage":2,"approverId":"<different-uuid>"}]}}
```

This is an illustrative excerpt; the implementation also returns requester and safe approver/assignment relationship fields.

Decision request and representative stale-version response:

```http
POST /api/v1/requests/<request-uuid>/decisions
Authorization: Bearer <accessToken>
If-Match: "1"
Content-Type: application/json

{"decision":"REJECT","rejectionReason":"Required evidence is missing"}
```

```json
{
  "error": {
    "code": "STALE_REQUEST",
    "message": "Request state has changed; reload before deciding"
  }
}
```

Admin reassignment (current request version is required):

```http
PUT /api/v1/admin/requests/<request-uuid>/assignments/1 HTTP/1.1
Authorization: Bearer <admin-access-token>
If-Match: "2"
Content-Type: application/json

{"approverId":"<active-approver-uuid>"}
```

```json
{
  "assignment": {
    "id": "<assignment-uuid>",
    "requestId": "<request-uuid>",
    "stage": 1,
    "approverId": "<active-approver-uuid>",
    "approver": {
      "id": "<active-approver-uuid>",
      "displayName": "Demo Approver",
      "email": "approver@example.com"
    }
  },
  "event": {
    "action": "APPROVER_REASSIGNED",
    "requestId": "<request-uuid>",
    "actorId": "<admin-uuid>",
    "stage": 1,
    "previousState": { "status": "PENDING", "activeStage": 1, "version": 2 },
    "newState": {
      "status": "PENDING",
      "activeStage": 1,
      "version": 3,
      "previousApproverId": "<old-approver-uuid>",
      "newApproverId": "<active-approver-uuid>"
    }
  }
}
```

Audit query example: `GET /api/v1/audit?category=TRAVEL&stage=1&state=APPROVED&date=2026-12-22&limit=20`. It returns `200 {events,nextCursor}`; filter semantics and the audit event example are documented below.

Submission rejects client-provided IDs, reference, state, version, timestamps, or assignment IDs. The server selects approvers automatically. Amount `10000.00` requires one stage; a valid amount above it requires two.

All routes described below use the implemented `/api/v1` base path. There is no public registration or password-reset endpoint.

Audit `state` accepts PENDING, APPROVED or REJECTED and refers to the event's `newState.status` snapshot. `category` matches the associated request category. `stage` accepts 1 or 2 and matches the stage acted on in the event; submission events have a null stage. `date` is YYYY-MM-DD UTC. Alternatively, supply both `from` and `to` as YYYY-MM-DD; both UTC calendar dates are included. `date` cannot be combined with `from` or `to`, and reversed or incomplete ranges are invalid. Filters combine with AND. Audit results order by event timestamp and ID descending, with `limit` defaulting to 20 and capped at 100; `cursor` is the last event UUID.

Use 400 for invalid input, 401 for absent/invalid authentication, 403 for denied roles/actions, 404 for missing or hidden resources, and 409 for an already-decided stage or incompatible workflow state. Return consistent errors `{error: {code, message}}`; no stack traces or credentials. Choose 404 for request reads by unrelated users to avoid exposing existence. Failed requests must not write success audit events.

Submission and decision responses are sent only after the complete database transaction commits. Audit and decision update/delete endpoints are deliberately absent. Existing role replacement is not represented in request audit events: the current AuditEvent model requires a request reference, so role-change audit history would need a separately reviewed event model and migration. No such migration is introduced here.

`GET /admin/overview` returns `{totalRequests, pendingRequests, approvedRequests, rejectedRequests, activeUsers, byStatus}`. Values are database counts; no dashboard statistics are synthesized in the client. `GET /users` returns `isActive` with each safe user summary. Only ADMIN can access overview, audit, user and administrator request endpoints; API authorization is independent of frontend route guards.

Submission fields `category` and `reason` are separate and required. The server records `submittedAt` (database `submitted_at`); clients do not supply the authoritative timestamp.

Administrative request reads are ADMIN-only and include requester and approver emails, all decisions with actor identities and timestamps, rejection reasons and ordered audit events. Reassignment accepts only an active APPROVER, excludes the requester, preserves distinct stage approvers, and cannot change a closed or decided stage. Stage 2 may be reassigned while waiting, but is actionable only after Stage 1 approval. Every reassignment requires the current request version in `If-Match`; stale versions return 409. The API takes the shared workflow advisory transaction lock and a request row lock, increments the request version, changes the assignment and inserts an `APPROVER_REASSIGNED` event in one transaction. The audit event records the stage, acting admin, previous/new approver IDs and previous/new state. Existing decision and audit rows are never edited or deleted.

`GET /requests` returns paginated own request summaries including type, category, reason, amount, status, activeStage and submittedAt. `GET /requests/:id/history` returns `{request, decisions, auditEvents}`: request contains those same details and current state; decisions contain stage, actor, outcome, decidedAt and rejectionReason (database `rejection_reason`). This includes the rejection reason when rejected. `activeStage` is null for terminal requests.

For example: `GET /api/v1/audit?category=TRAVEL&stage=1&state=APPROVED&date=2026-12-22`. All provided filters combine with AND. `category` matches the associated request category; `stage` accepts 1 or 2 and matches the stage acted on in the audit event, excluding submission events whose stage is null. It does not match the next active stage. State reflects the event snapshot rather than the request's later current state. Date applies to audit `occurred_at`, not request submission time.

An admin request detail response includes events shaped like this excerpt. The reassignment event identifies its actor and request, records the acted-on stage, and stores the old and new approver IDs in `newState`:

```json
{
  "id": "f1e610e1-cdfa-4c42-934c-bcd55ad5b72e",
  "action": "APPROVER_REASSIGNED",
  "actor": {
    "id": "172e4c30-5ae3-4e14-9706-2d467606b3e2",
    "displayName": "Demo Admin 1",
    "email": "admin1@example.com"
  },
  "requestId": "47a964e4-9768-4fd6-bb4d-c3ad1fc1c973",
  "occurredAt": "2026-12-23T18:00:00.000Z",
  "stage": 1,
  "previousState": {
    "status": "PENDING",
    "activeStage": 1,
    "version": 2
  },
  "newState": {
    "status": "PENDING",
    "activeStage": 1,
    "version": 3,
    "previousApproverId": "58268d45-65a2-4b28-b3ec-2ccb70588f2d",
    "newApproverId": "af1f4ed1-2ae2-4588-a7a1-8e490e17ab45"
  }
}
```

Implementation rule: the server selects active users with the APPROVER role. The requester is excluded. Workload is the count of all undecided ApprovalAssignment rows on PENDING requests, including assignments for waiting later stages. Candidates sort by ascending workload and then ascending stable user ID. For two stages, choose the first candidate, remove that user, and rank the remaining candidates from their current workload snapshot; assignments created by this request are not counted during that selection. Only the assigned approver can decide an active stage.

## Task 03 authentication contract

POST /api/v1/auth/login accepts `{email, password}` and returns 200 `{accessToken, tokenType: "Bearer", expiresIn, user: {id, email, displayName, roles}}`. Missing/invalid input returns 400; wrong credentials, unknown email and inactive account return the same 401 INVALID_CREDENTIALS response. Email is trimmed and matched to the stored email; case normalization is not imposed. Passwords longer than bcrypt's 72-byte limit are rejected. Client role fields are ignored.

GET /api/v1/users/me requires Authorization: Bearer <token> and returns `{user: {id, email, displayName, roles}}`. Missing, malformed, expired or unverifiable tokens and inactive/deleted users receive 401 UNAUTHENTICATED. JWT uses HS256 only, configured issuer/audience, subject UUID, issued-at and expiry. Roles are loaded from the database rather than trusted token claims. Successful authentication responses use Cache-Control: no-store.

GET /api/v1/users requires ADMIN and returns `{users, nextCursor}`; each safe user summary includes id, email, displayName, isActive and roles. Limit defaults to 20 (maximum 100), cursor is the last UUID and ordering is by UUID. PUT /api/v1/users/:id/roles requires ADMIN and accepts `{roles: ["REQUESTER", "APPROVER"]}`. It atomically replaces the role set, rejects duplicate/unknown names with 400 and returns `{userId, roles}`. A missing user returns 404. Empty role sets and self role changes are allowed only if at least one active ADMIN remains; otherwise 409 LAST_ACTIVE_ADMIN is returned. Role changes are not added to request audit events, consistent with their required request reference.

Authenticated users lacking the required role receive 403 FORBIDDEN. ADMIN does not implicitly gain APPROVER or REQUESTER. Login returns 429 RATE_LIMITED after 20 attempts per IP/15 minutes. JSON bodies are limited to 16kb; malformed JSON is 400 and oversized bodies are 413. Unexpected failures return a generic 500 without database details, credentials or stack traces.

Environment: JWT_SECRET (random, at least 32 bytes), JWT_ISSUER, JWT_AUDIENCE, JWT_TTL_SECONDS (default 3600; range 60-3600), DATABASE_URL and optional PORT (default 3000). The browser keeps the bearer token in per-tab session storage, restores a page-reloaded session by calling `/users/me`, and clears it on logout or token expiry. The API continues to verify expiry, active-user status and token revocation on every authenticated request. There is no refresh token; sessions end at the access token's configured expiry. The development seed requires NODE_ENV=development, SEED_TARGET_DATABASE matching the URL database name and the ignored local demo credential file. Only `aegiscore_test` also seeds four legacy integration fixtures and requires SEED_PASSWORD (bcrypt maximum 72 UTF-8 bytes). Seeding the normal `aegiscore` database requires the process-local `ALLOW_AEGISCORE_SEED=1` confirmation and creates no requests. The optional `aegiscore_demo` database receives four demonstration requests. Generate the ignored local credentials with `npm run db:demo-credentials`, then run `npm run db:seed` against the explicitly verified target. The ignored credential file contains role, email and unique passwords for ten `example.com` demo accounts and is not committed. `npm run demo:verify` checks all ten against the real login endpoint without printing passwords. No token refresh, password reset or public registration is implemented. Run backend integration tests only against the seeded `aegiscore_test` database.

## Security hardening

POST /api/v1/auth/logout requires a valid active-user bearer token and returns 204 with no body. Missing, invalid, expired or revoked tokens return the existing 401 UNAUTHENTICATED envelope. Logout stores only a SHA-256 token digest and original expires_at in revoked_tokens; middleware checks it on each authenticated request. Tokens from other logins remain valid. New tokens contain random jti values. No refresh tokens are introduced. Expired denylist records are removed transactionally during successful logouts; stale records never extend JWT validity. Existing in-flight authorized requests may finish.

PUT /api/v1/users/:id/roles serializes changes under pg_advisory_xact_lock(73103, 1), then rechecks the caller's current active ADMIN permission and the remaining active-admin count. Concurrent requests cannot both remove the final administrators through this endpoint. If a caller loses permission while waiting, 403 is returned; removing the final active ADMIN returns 409 LAST_ACTIVE_ADMIN. There is no deactivation API; future deactivation and deletion paths must participate in this lock/invariant. Direct database writes can bypass the application guard.

The existing 20 attempts/IP/15-minute process-local limiter returns 429 RATE_LIMITED with Retry-After. It is appropriate for the single-instance local assessment; multi-instance deployments require shared storage. Proxy trust remains disabled; configure explicit trusted proxies for the deployed topology before using forwarded IPs. No new configuration variables. npm run test:auth verifies the hardening and existing auth behavior.

## Task 04 endpoint contracts

POST /api/v1/requests (REQUESTER) returns 201 `{request}` with id, reference, version, type, category, amount, reason, status, activeStage, requiredStages, submittedAt, updatedAt, safe requester details and stage assignments including safe approver details. Unknown body fields are rejected, including client ID/reference/state/version/timestamps. Example body:

```json
{
  "type": "EXPENSE",
  "category": "TRAVEL",
  "amount": "10001.00",
  "reason": "Customer visit"
}
```

The server automatically creates exactly one assignment for amounts <=10,000 and exactly two distinct assignments above 10,000. Amounts must be positive decimal strings with at most 16 integer and 2 fractional digits (no rounding, exponent notation or floating-point input). Category is trimmed meaningful text up to 100 characters; reasons up to 2,000. EXPENSE and ACCESS are supported.

GET /api/v1/approvals/inbox (APPROVER) returns `{requests, nextCursor}` for PENDING requests whose undecided active-stage assignment belongs to the caller. Each row includes reference, category, amount, reason, requester, submittedAt, activeStage, version and assignments. No client user-ID selector is accepted.

GET /api/v1/requests (REQUESTER) returns `{requests, nextCursor}` scoped to the authenticated requester, including assignments and decisions. Both lists use UUID keyset ordering ascending with limit 20 by default, maximum 100; cursor is the last request UUID. This route-specific contract replaces the earlier proposed timestamp/opaque-cursor design. Unknown filters are rejected.

GET /api/v1/requests/:id/history returns `{request, decisions, auditEvents}` to owner, assigned APPROVER or ADMIN; unrelated reads return 404. It uses a repeatable-read database snapshot so concurrent decisions do not mix old request state with new events. Decisions contain outcome APPROVED/REJECTED, actorId, stage, decidedAt and rejectionReason. Timestamps serialize as UTC ISO strings and decimal amounts as strings.

Submission and history include ETag with the quoted integer version, e.g. `"1"`. POST /api/v1/requests/:id/decisions (assigned APPROVER) requires `If-Match: "1"` and body `{"decision":"APPROVE"}` or `{"decision":"REJECT","rejectionReason":"Missing evidence"}`. Returns 201 `{request, decision}` plus the new ETag. The header is an untrusted precondition compared against stored state, never a replacement version. Body version, status, actor, current stage and assignment IDs are rejected.

Errors use the existing `{error:{code,message}}` envelope: 400 INVALID_INPUT/INVALID_APPROVER for invalid fields or selections; 401 for missing/invalid/inactive authentication; 403 for roles, self-decisions or wrong active assignee; 404 for missing request or hidden history; 428 VERSION_REQUIRED for absent If-Match; 409 STALE_REQUEST for stale/duplicate/terminal decisions and INVALID_STAGE/INVALID_ASSIGNMENTS for inconsistent persisted workflow. Unexpected persistence failures return generic 500 and roll back. No failure writes a success audit event. Concurrent requests may have been authorized before a later role removal; decisions recheck active APPROVER inside the transaction.

Audit lifecycle: one REQUEST_SUBMITTED event; each approval emits APPROVAL_GRANTED and either APPROVAL_STAGE_ADVANCED or REQUEST_APPROVED; rejection emits REQUEST_REJECTED. Each event has actor/request/time/stage and previous/new workflow snapshots including version. Submission has null previous state and null event stage. The two approval events describe the same committed before/after transition and share decision timestamp/stage; they do not increment version twice. Legacy STAGE_APPROVED events remain readable. No public audit mutation routes exist.

Run npm run test:workflow, npm run test:auth, npm run test:db, npm run typecheck and npm run format:check. Workflow tests require a dedicated database with development fixtures and persist append-only test audit history; run fixture-mutation suites sequentially.

Example response fields after the first approval of a two-stage request (excerpt; the full response also contains request details, assignments and decision metadata):

```json
{
  "request": {
    "reference": "AEG-REQ-2026-00001",
    "status": "PENDING",
    "activeStage": 2,
    "requiredStages": 2,
    "version": 2
  },
  "decision": { "outcome": "APPROVED", "stage": 1, "rejectionReason": null }
}
```

## Task 04 business-rule hardening

Categories remain trimmed free text, not a mandatory catalogue: non-empty strings, maximum 100 characters, retaining meaningful-text validation. Invalid types, whitespace-only values and excessive lengths return 400 INVALID_INPUT. Both EXPENSE and ACCESS use the same Prisma Decimal threshold: 9,999 and 10,000 require one stage; 10,001 requires two distinct approvers.

POST /api/v1/requests accepts optional Idempotency-Key. Keys are case-sensitive, 8-128 ASCII characters, start with a letter/digit and otherwise allow letters, digits, period, underscore, colon and hyphen (UUIDs are suitable). Keys are scoped to the authenticated requester. Same key and equivalent validated payload replay the original 201 body and ETag, even after later decisions. The payload hash uses normalized request fields and amount formatted to two decimals; server-selected assignments are not part of the client payload hash. A different valid payload returns 409 IDEMPOTENCY_CONFLICT; malformed keys return 400 INVALID_IDEMPOTENCY_KEY. Normal input/auth validation still applies. Without a key, submissions remain independent.

SubmissionReceipt stores requester/key, SHA-256 normalized-payload digest, request reference by UUID, original safe JSON request response and creation timestamp. A composite primary key enforces requester/key uniqueness. Receipt, request, assignments and submission audit commit together; failed submissions leave no reserved key and can be retried. Replays create no new decision, request or audit event. Receipts are retained indefinitely with no automatic expiration or key reuse; storage growth needs an explicit retention policy before production. Original responses contain business data but no credentials.

Submission, decisions and role replacement acquire the existing transaction-scoped PostgreSQL advisory lock (73103, 1) before checking relevant database roles or assignments. This deliberately coarse lock is suitable for the assessment and prevents races across processes; it limits write throughput. Decision row locks and version checks remain. Removing APPROVER is rejected with 409 PENDING_APPROVAL_ASSIGNMENTS if any undecided assignment belongs to a PENDING request, including waiting stage two. Completed assignments and terminal requests do not block removal. No assignments are deleted or reassigned. Caller authorization is rechecked inside role transactions and last-active-admin protection is preserved. Future deactivation/delete paths must participate in the same locking protocol; direct privileged SQL can bypass application guards.

New migration: 20261222040000_submission_idempotency creates submission_receipts, restrictive user/request foreign keys, requester/key primary key, key-format CHECK and request lookup index. Previous migrations and append-only audit protections are unchanged. No new dependency or environment variable. Run npm run test:hardening for category/threshold, key replay/conflict/scope/concurrency/retry and pending-role protection tests, plus existing workflow/auth/database suites sequentially on isolated seeded development databases. Hardening tests retain their own fixture requests/audits and one role-removal test user.

Example request header: Idempotency-Key: 550e8400-e29b-41d4-a716-446655440000. A successful replay returns the original `{request: {...}}` and 201; conflicts use `{error: {code: "IDEMPOTENCY_CONFLICT", message: "Idempotency-Key was already used for a different submission"}}`. Role removal while assigned returns `{error: {code: "PENDING_APPROVAL_ASSIGNMENTS", message: "Resolve pending approval assignments before removing APPROVER"}}`.

## Task 06 automatic assignment

POST /api/v1/requests accepts only `type`, `category`, `amount` and `reason`; assignment-related fields are rejected. Amounts up to and including 10,000 receive one assignment. Amounts above 10,000 receive two distinct assignments, with Stage 2 becoming actionable only after Stage 1 is approved.

Under the shared PostgreSQL transaction advisory lock `(73103, 1)`, the service checks for an idempotency receipt, reads active APPROVER users other than the requester, counts each user's undecided assignments on PENDING requests (including waiting later stages), and selects by ascending workload then ascending stable user ID. Two-stage selection takes the least-loaded user first, excludes them, then chooses the least-loaded remaining user from the same locked workload snapshot. Because submissions, decisions, and role changes use the same lock, cooperating application transactions cannot make assignment choices from stale competing workload snapshots.

If fewer eligible users exist than the required stage count, the transaction returns 409 `INSUFFICIENT_APPROVERS` with the required and found counts. No request, assignment, audit event or idempotency receipt is committed. Receipt replay returns the original stored response and assignments. Assignment, request, submission audit event and receipt are committed atomically. No schema migration was needed.
