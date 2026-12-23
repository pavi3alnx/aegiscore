# Database setup and verification

The API uses PostgreSQL, Prisma ORM 7.10.1, Node.js `>=22.12.0` (from the API package engine constraint), TypeScript, and the PostgreSQL driver adapter. PostgreSQL 18 was used for local verification; other versions have not been verified here.

## Safe local database setup

Use only a local PostgreSQL service. `aegiscore` is the development database, `aegiscore_demo` is the optional demo database, and `aegiscore_test` is reserved for integration tests. From `apps/api`, copy `.env.example` to `.env` and set:

- `DATABASE_URL` to the dedicated local database (percent-encode reserved characters in username/password components).
- `NODE_ENV=development`.
- `SEED_TARGET_DATABASE` to exactly match the database name in `DATABASE_URL`.
- A local-only `SEED_PASSWORD` only when the target is the isolated `aegiscore_test` database. It must not exceed bcrypt's 72-byte input limit.
- `JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, and optionally `JWT_TTL_SECONDS` for API login.

The seed accepts only these local database names, verifies that `SEED_TARGET_DATABASE` matches the parsed URL, and requires `ALLOW_AEGISCORE_SEED=1` to seed `aegiscore`. The development reset has a separate confirmation flag and rejects non-loopback database hosts. Neither command prints the URL or credentials.

`apps/api/prisma.config.ts` loads `DATABASE_URL` from the environment and points Prisma at `prisma/schema.prisma`, `prisma/migrations`, and the seed command `tsx prisma/seed.ts`. The Prisma generator writes the client to `src/generated/prisma`. From a PowerShell prompt in `apps/api`, install and prepare an existing, explicitly selected local database as follows. `db:migrate` deploys checked-in migrations; it does not create a database, reset data, or use `db push`.

```powershell
npm ci
Copy-Item .env.example .env # only if .env does not already exist
# Edit .env locally; create the chosen PostgreSQL database beforehand.
npm run db:validate
npm run db:generate
npm run db:migrate
```

For the optional demo database, generate local credentials once if needed, then run seed with a process-local target confirmation. The target must match the database name parsed from `DATABASE_URL`:

```powershell
$env:SEED_TARGET_DATABASE = 'aegiscore_demo'
npm run db:demo-credentials # omit --rotate unless password rotation is intended
npm run db:seed
Remove-Item Env:SEED_TARGET_DATABASE
npm run demo:verify # requires the API to be running and uses the local credential file
```

For normal development database `aegiscore`, seed additionally requires process-local `ALLOW_AEGISCORE_SEED=1`; it upserts the ten demo users and creates no requests. For `aegiscore_test`, seed requires a local `SEED_PASSWORD` (bcrypt limit 72 UTF-8 bytes) and creates the four legacy integration users/requests as well as the demo users. Never point integration tests at a shared or production database.

### Package scripts

These commands are defined in `apps/api/package.json`:

| Script                   | Exact command                                                                                                                                                                                                                                                                                 | Purpose                                                                                                                     |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `db:validate`            | `prisma validate`                                                                                                                                                                                                                                                                             | Validate Prisma schema/configuration.                                                                                       |
| `db:generate`            | `prisma generate`                                                                                                                                                                                                                                                                             | Generate Prisma Client from schema.                                                                                         |
| `db:migrate`             | `prisma migrate deploy`                                                                                                                                                                                                                                                                       | Apply pending checked-in migrations.                                                                                        |
| `db:seed`                | `prisma db seed`                                                                                                                                                                                                                                                                              | Run the configured Prisma seed from `prisma.config.ts`.                                                                     |
| `db:demo-credentials`    | `tsx scripts/generate-demo-credentials.ts`                                                                                                                                                                                                                                                    | Create ignored local demo credential file; `--rotate` changes passwords.                                                    |
| `db:reset-development`   | `tsx scripts/reset-development.ts`                                                                                                                                                                                                                                                            | Destructive development-only reset; requires explicit CLI confirmation and guarded local target. Not part of routine setup. |
| `db:demo-reset-fixtures` | `tsx scripts/reset-demo-fixtures.ts`                                                                                                                                                                                                                                                          | Explicitly remove recognized fixture rows from the guarded demo database.                                                   |
| `demo:verify`            | `tsx scripts/verify-demo-logins.ts`                                                                                                                                                                                                                                                           | Verify generated demo credentials against the running login route without printing passwords.                               |
| `test:auth`              | `tsx --test tests/auth.test.ts`                                                                                                                                                                                                                                                               | Authentication and role authorization tests.                                                                                |
| `test:db`                | `tsx --test tests/database.test.ts`                                                                                                                                                                                                                                                           | Database constraints and seeded relationship tests.                                                                         |
| `test:workflow`          | `tsx --test tests/workflow.test.ts`                                                                                                                                                                                                                                                           | Request and approval workflow tests.                                                                                        |
| `test:hardening`         | `tsx --test tests/business-rules.test.ts`                                                                                                                                                                                                                                                     | Business-rule and concurrency hardening tests.                                                                              |
| `test:admin`             | `tsx --test tests/admin-requests.test.ts`                                                                                                                                                                                                                                                     | Admin request and reassignment tests.                                                                                       |
| `typecheck`              | `tsc --noEmit`                                                                                                                                                                                                                                                                                | API TypeScript check.                                                                                                       |
| `format:check`           | `prettier --end-of-line auto --check src/app.ts src/server.ts src/lib/config.ts src/lib/errors.ts src/lib/demo-users.ts src/modules/admin/_.ts src/modules/auth/_.ts src/modules/users/_.ts src/middleware/authorize.ts tests/_.test.ts scripts/_.ts prisma/seed.ts src/modules/requests/_.ts | API source formatting check.                                                                                                |

The seed is transactional and repeatable. On `aegiscore`, it upserts only the ten `example.com` demo users and their expected roles. It creates no requests there. `aegiscore_demo` receives four deliberate examples; `aegiscore_test` also receives its four legacy integration fixture users and requests. Ordinary seed never deletes data.

`npm run db:demo-credentials` creates `apps/api/.demo-credentials.txt`, which is ignored by Git. It stores ten unique secure 12-character passwords locally in role/email/password columns; the command never prints them. `--rotate` intentionally replaces all ten passwords; follow it with seed against the same confirmed local database. The database contains only bcrypt hashes.

`npm run db:reset-development -- --confirm-development-reset` requires `NODE_ENV=development`, `SEED_TARGET_DATABASE=aegiscore`, and a loopback database URL for `aegiscore`. It takes the workflow advisory lock and deletes requests, decisions, assignments, request audit events, receipts, revoked tokens, all user-role joins, and users outside the ten demo identities in one transaction. The audit append-only trigger is temporarily disabled only inside that transaction and re-enabled before commit. Role definitions and the ten expected identities are preserved. Create and validate a backup before running it.

To remove only known legacy fixture data from a demo database before replacing old fixture rows with the new demo examples, inspect the target and run `npm run db:demo-reset-fixtures -- --confirm-fixture-cleanup` with `DATABASE_URL` and `SEED_TARGET_DATABASE` both targeting `aegiscore_demo`. This explicit command refuses other database names and rolls back if fixture IDs/accounts are linked to unrelated records. Ordinary seed never performs cleanup.

## Schema and data integrity

The schema includes User, Role, UserRole, Request, ApprovalAssignment, ApprovalDecision, AuditEvent, RevokedToken, and SubmissionReceipt. Amounts use positive PostgreSQL `decimal(18,2)`. Request UUID is internal; a PostgreSQL sequence generates a unique display reference. UTC instants use `timestamptz(3)`.

Foreign keys restrict deletion. Unique constraints protect roles, request references, request-stage and request-approver assignments, one decision per assignment, and requester-scoped idempotency receipts. SQL checks protect positive amounts, stage and threshold consistency, terminal active-stage state and rejection reasons. Transactional service checks protect active approver eligibility, no self-approval, distinct approvers, sequential stages, last-active-admin retention, and pending-assignment role removal.

Audit events include actor, action, request, timestamp and before/after workflow snapshots. Database triggers reject UPDATE, DELETE and TRUNCATE; no API mutation route exists. Prisma schema cannot express every SQL check or trigger, so use migrations and do not replace them with `db push`. Audit rows are request-related; role replacement is not stored in this model because it requires a request reference. The reassignment migration adds `APPROVER_REASSIGNED` and stores previous/new approver IDs in existing state snapshots without changing the append-only trigger.

## Verification commands

From `apps/api`, against a dedicated seeded test database only. Prepare the target explicitly; these commands mutate fixtures and the append-only audit history:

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
npm run test:admin
npm run typecheck
npm run format:check
```

The second seed run checks idempotency; verify the ten demo email count and fixture count remain unchanged. `demo:verify` posts each credential to the real login route and reports only the number verified. Authentication tests temporarily update fixture roles/status and restore them; workflow/hardening tests write append-only audit events and require an isolated database. Do not run these suites against production or shared data.

## Known limitations

The workflow advisory lock is intentionally coarse for this assessment. Submission receipts have no retention policy. The process-local login rate limiter is unsuitable for multiple API instances without shared storage. Production TLS, runtime-role grants and separate migration ownership require deployment-specific setup and review.
