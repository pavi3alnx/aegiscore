# Database setup and verification

The API uses PostgreSQL, Prisma ORM 7.10.1, Node.js, TypeScript, and the PostgreSQL driver adapter. PostgreSQL 18 was used for local verification; other versions have not been verified here.

## Safe local database setup

Create a dedicated database named `aegiscore_demo` in local PostgreSQL. Do not reuse the existing `aegiscore` database. From `apps/api`, copy `.env.example` to `.env` and set:

- `DATABASE_URL` to the dedicated local database (percent-encode reserved characters in username/password components).
- `NODE_ENV=development`.
- `SEED_TARGET_DATABASE` to exactly match the database name in `DATABASE_URL`.
- A local-only `SEED_PASSWORD` only when the target is the isolated `aegiscore_test` database. It must not exceed bcrypt's 72-byte input limit.
- `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, and optionally `JWT_TTL_SECONDS` for API login.

The seed refuses a target named `aegiscore` and refuses to proceed unless `SEED_TARGET_DATABASE` matches the parsed database name. It does not print the URL or credentials.

```powershell
npm ci
Copy-Item .env.example .env
# Edit .env locally and create aegiscore_demo first.
npm run db:demo-credentials
npm run db:validate
npm run db:generate
npm run db:migrate
npm run db:seed
npm run demo:verify
```

The seed is transactional and repeatable. It upserts ten `example.com` demo users and their roles, updates their bcrypt hashes from the local credential file, and adds four deliberate demo requests when their fixed IDs are absent. Legacy `@aegiscore.example` users and test requests are seeded only for `aegiscore_test`. Existing requests and audit rows are not deleted or reset.

`npm run db:demo-credentials` creates `apps/api/.demo-credentials.txt`, which is ignored by Git. It stores ten unique random passwords locally in role/email/password columns; the command never prints them. `npm run db:demo-credentials -- --rotate` intentionally replaces all ten passwords; follow it with `npm run db:seed` against the same dedicated database. The database contains only bcrypt hashes for demo and fixture users.

To remove only known legacy fixture data from a demo database before replacing old fixture rows with the new demo examples, inspect the target and run `npm run db:demo-reset-fixtures -- --confirm-fixture-cleanup` with `DATABASE_URL` and `SEED_TARGET_DATABASE` both targeting `aegiscore_demo`. This explicit command refuses other database names and rolls back if fixture IDs/accounts are linked to unrelated records. Ordinary seed never performs cleanup.

## Schema and data integrity

The schema includes User, Role, UserRole, Request, ApprovalAssignment, ApprovalDecision, AuditEvent, RevokedToken, and SubmissionReceipt. Amounts use positive PostgreSQL `decimal(18,2)`. Request UUID is internal; a PostgreSQL sequence generates a unique display reference. UTC instants use `timestamptz(3)`.

Foreign keys restrict deletion. Unique constraints protect roles, request references, request-stage and request-approver assignments, one decision per assignment, and requester-scoped idempotency receipts. SQL checks protect positive amounts, stage and threshold consistency, terminal active-stage state and rejection reasons. Transactional service checks protect active approver eligibility, no self-approval, distinct approvers, sequential stages, last-active-admin retention, and pending-assignment role removal.

Audit events include actor, action, request, timestamp and before/after workflow snapshots. Database triggers reject UPDATE, DELETE and TRUNCATE; no API mutation route exists. Prisma schema cannot express every SQL check or trigger, so use migrations and do not replace them with `db push`. Audit rows are request-related; role replacement is not stored in this model because it requires a request reference. The reassignment migration adds `APPROVER_REASSIGNED` and stores previous/new approver IDs in existing state snapshots without changing the append-only trigger.

## Verification commands

From `apps/api`, against a dedicated seeded test database only:

```powershell
npm run db:validate
npm run db:migrate
npm run db:seed
npm run db:seed
npm run demo:verify
npm run test:auth
npm run test:db
npm run test:workflow
npm run test:hardening
npm run typecheck
npm run format:check
```

The second seed run checks idempotency; verify the ten demo email count and fixture count remain unchanged. `demo:verify` posts each credential to the real login route and reports only the number verified. Authentication tests temporarily update fixture roles/status and restore them; workflow/hardening tests write append-only audit events and require an isolated database. Do not run these suites against production or shared data.

## Known limitations

The workflow advisory lock is intentionally coarse for this assessment. Submission receipts have no retention policy. The process-local login rate limiter is unsuitable for multiple API instances without shared storage. Production TLS, runtime-role grants and separate migration ownership require deployment-specific setup and review.
