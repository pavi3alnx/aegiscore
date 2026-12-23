# AegisCore

AegisCore is an approval workflow and audit management application. Requesters submit expense or access requests, the API assigns active approvers automatically, approvers make sequential decisions, and administrators manage roles and review request audit history.

## Implemented features

- JWT login/logout, current database-backed roles, and administrator role management.
- Decimal-safe requests, automatic least-loaded assignment, threshold-based approval stages, idempotent submission, sequential decisions, and authorized request history.
- Requester, approver, and administrator web workspaces using live API data.
- Admin request overview, user role management, and append-only request audit search.
- PostgreSQL/Prisma persistence with integrity constraints and audit immutability protections.

See [architecture](docs/architecture.md), the [ERD source](docs/ERD.md) and its [PNG diagram](docs/ERD.png), [permissions](docs/permission-matrix.md), and [API contracts](docs/API.md) for details.

## Requirements

- Node.js 22.19 or newer and npm.
- PostgreSQL 18 was used for local verification. Other PostgreSQL versions have not been verified in this assessment.
- Git.

The committed lockfiles currently resolve React 19.3.1, Vite 7.3.8, Tailwind CSS 4.3.5, and TypeScript 5.9.3 for the web app; Express 5.3.0, Prisma ORM/Client 7.10.1, and TypeScript 7.1.2 for the API. Local final-review verification used Node.js 22.19.0, npm 10.9.3, and PostgreSQL 18.6. Use `npm ci` in each app to install the exact locked dependency tree.

## Local setup

Use a dedicated development database. The seed script refuses to run against a database named `aegiscore` and requires `SEED_TARGET_DATABASE` to match the database name in `DATABASE_URL`.

1. Create a new local database named `aegiscore_demo` using PostgreSQL or pgAdmin. Do not reuse the existing `aegiscore` database.
2. From `apps/api`, install dependencies and create a local environment file:

   ```powershell
   npm ci
   Copy-Item .env.example .env
   ```

3. Edit `apps/api/.env` locally. Set `DATABASE_URL` to `aegiscore_demo`, keep `NODE_ENV=development`, and set `SEED_TARGET_DATABASE=aegiscore_demo`. Configure `JWT_SECRET` to at least 32 random bytes and set `JWT_ISSUER` and `JWT_AUDIENCE`. `SEED_PASSWORD` is used only when seeding `aegiscore_test` for backend integration fixtures; keep it within bcrypt's 72-byte limit. Never commit `.env`.

   If a database username or password contains URL-reserved characters, percent-encode that component in `DATABASE_URL`; do not encode the URL separators. Never print the URL when diagnosing configuration.

4. Generate the local-only demo credentials, generate Prisma Client, apply migrations, and seed:

   ```powershell
   npm run db:demo-credentials
   npm run db:generate
   npm run db:migrate
   npm run db:seed
   ```

   The plaintext demo credentials are saved to the ignored file `apps/api/.demo-credentials.txt`. Each line has role, email, and password columns; generated passwords are unique and about 19 characters. The seed stores only bcrypt hashes. Repeated seeding upserts the ten demo accounts and preserves request data already present.

5. Start the API from `apps/api`:

   ```powershell
   npm run dev
   ```

6. In a separate terminal, install and start the web app:

   ```powershell
   cd apps/web
   npm ci
   Copy-Item .env.example .env
   npm run dev
   ```

   The web app listens on `http://127.0.0.1:5173` and proxies `/api` to the API at `http://127.0.0.1:3000` by default. `VITE_API_BASE_URL` is public browser configuration; do not put secrets in `VITE_*` variables.

## Demo accounts

The demo seed creates ten active accounts at reserved `example.com` addresses and four deliberate demonstration requests. Integration identities and test-only requests are seeded only into the explicitly selected `aegiscore_test` database, never into the demo seed.

| Email                    | Role      |
| ------------------------ | --------- |
| `admin1@example.com`     | ADMIN     |
| `admin2@example.com`     | ADMIN     |
| `requester1@example.com` | REQUESTER |
| `requester2@example.com` | REQUESTER |
| `requester3@example.com` | REQUESTER |
| `approver1@example.com`  | APPROVER  |
| `approver2@example.com`  | APPROVER  |
| `approver3@example.com`  | APPROVER  |
| `approver4@example.com`  | APPROVER  |
| `approver5@example.com`  | APPROVER  |

Each demo account has a distinct randomly generated password. Read the local ignored credential file on the same machine; it includes the role and email beside each password. The CLI prints only file status, not passwords. To rotate all demo passwords intentionally, run `npm run db:demo-credentials -- --rotate` and then `npm run db:seed` against the same dedicated database. Protect the file like any other password list; do not share or commit it.

The four legacy integration fixtures (`admin@aegiscore.example`, `requester@aegiscore.example`, `approver-one@aegiscore.example`, and `approver-two@aegiscore.example`) are created only when `SEED_TARGET_DATABASE=aegiscore_test`. Their shared development-only password is supplied as `SEED_PASSWORD`; it is not used by the ten demo accounts. If the configured test password exceeds 72 UTF-8 bytes, set a temporary shorter test-only value in the PowerShell process used for seeding and tests. Do not weaken authentication or place a replacement in tracked files.

Ordinary seeding never deletes accounts or requests. To remove the known legacy fixture rows from the dedicated demo database before reseeding deliberate demo requests, inspect the target and explicitly run `npm run db:demo-reset-fixtures -- --confirm-fixture-cleanup` with `DATABASE_URL` and `SEED_TARGET_DATABASE` both targeting `aegiscore_demo`. The command refuses any other database and stops if a known fixture ID/account is linked to unrelated records. It never removes the ten demo identities or credential file.

## Demo walkthrough

1. Sign in as a requester using `requester1@example.com` and its local credential-file password.
2. Submit an EXPENSE request for `2500.00`. The server chooses one active, least-loaded approver. Sign in as the returned approver and approve it.
3. Submit an ACCESS request for `10001.00`. It receives two distinct approvers. The stage-two approver can act only after stage one is approved.
4. Submit another request and have its assigned approver reject it with a reason. The reason is visible in authorized history.
5. Sign in as an admin. Review clickable live totals on Admin Dashboard, filter the all-request list, inspect full request decisions/audit history, manage user roles and filter Audit Logs. An admin can reassign an undecided stage of a pending request to an active approver; the request version and appended audit record protect the change.

Amounts at or below 10,000 require one stage; larger amounts require two distinct approvers. Workload counts every undecided assignment on a PENDING request, including later-stage assignments that are not active yet. Ties use ascending stable user ID. The requester is excluded from assignment. See [API details](docs/API.md) for idempotency, concurrency, error, and audit contracts.

## 3–5 minute assessment demo

Use the local demo credentials in `apps/api/.demo-credentials.txt`. Avoid displaying the file or passwords in a recording or shared screen.

1. **0:00–0:30 — Requester login:** Sign in as `requester1@example.com` and open the requester dashboard.
2. **0:30–1:10 — Single stage:** Submit an EXPENSE for `9999.00`; show the stage count and assigned approver returned by the API.
3. **1:10–1:50 — Approve:** Sign in as that approver, approve from the inbox, then show APPROVED status in requester history and the audit timeline.
4. **1:50–2:10 — Threshold:** Submit `10000.00` and show that it requires one stage.
5. **2:10–3:00 — Two stages:** Submit `10001.00`; show two distinct assignments. Approve stage 1 as its approver, then stage 2 as the other approver, and show the final state.
6. **3:00–3:30 — Rejection:** Submit another request and reject it with a meaningful reason; show the reason in history.
7. **3:30–4:30 — Admin:** Sign in as an admin, show live overview counts, user roles, and audit filters.

Allow a little time for role switching between accounts. Use the real API and seeded dedicated demo database; do not imply that a browser-based final walkthrough was verified unless it was performed.

See the [final review checklist and evidence](docs/final-review.md) for verification status and known limitations.

## Main API endpoints

All routes use the `/api/v1` prefix. Login is public; other routes require a bearer token and the listed role/ownership checks.

| Method and path                                     | Purpose                                                                 |
| --------------------------------------------------- | ----------------------------------------------------------------------- |
| `POST /api/v1/auth/login`                           | Sign in and receive a bearer token.                                     |
| `POST /api/v1/auth/logout`                          | Revoke the presented token.                                             |
| `GET /api/v1/users/me`                              | Read the authenticated account and current roles.                       |
| `POST /api/v1/requests`                             | Submit an expense or access request with automatic approver assignment. |
| `GET /api/v1/requests`                              | List the requester's own requests.                                      |
| `GET /api/v1/requests/:id/history`                  | Read authorized request details, decisions, and audit timeline.         |
| `GET /api/v1/approvals/inbox`                       | List pending assignments actionable by the approver.                    |
| `POST /api/v1/requests/:id/decisions`               | Approve or reject an assigned active stage.                             |
| `GET /api/v1/admin/overview`                        | Read live administrator dashboard totals.                               |
| `GET /api/v1/admin/requests?status=...`             | List all requests, optionally filtered by status.                        |
| `GET /api/v1/admin/requests/:id`                    | Read full admin request details, decisions and audit history.            |
| `PUT /api/v1/admin/requests/:id/assignments/:stage` | Reassign an unfinished stage using a current `If-Match` version.         |
| `GET /api/v1/users` / `PUT /api/v1/users/:id/roles` | List users and replace a user's roles as an administrator.              |
| `GET /api/v1/audit`                                 | Filter append-only request audit events as an administrator.            |

See the [API contract](docs/API.md) for request/response shapes, filters, errors, and concurrency behavior.

## Quality checks

From `apps/api`:

```powershell
npm run db:validate
npm run typecheck
npm run test:auth
npm run test:db
npm run test:workflow
npm run test:hardening
npm run demo:verify
npm run format:check
```

From `apps/web`:

```powershell
npm run typecheck
npm test
npm run build
npm run format:check
```

Backend integration tests use an isolated database named `aegiscore_test`; set process-local `DATABASE_URL` and `SEED_TARGET_DATABASE` to that exact target and provide a development-only `SEED_PASSWORD` within bcrypt's 72-byte limit. The seed creates fixtures there only. Authentication tests mutate fixture roles/status temporarily and restore them; never run them against shared or production data. `demo:verify` exercises each generated demo credential through the real login endpoint and reports only a count.

## Security and known limitations

- The API, not frontend route guards, enforces roles and assigned-approver checks. Access tokens stay in per-tab session storage, are revalidated through `/users/me` after a page reload, and are removed on expiry or logout; logout also revokes the presented token.
- Audit events are append-only and tied to requests. Role replacements are protected but are not request audit events because the current event model requires a request reference.
- No user deactivation, reassignment, refresh-token, registration, password-reset, or category-catalog feature is implemented.
- Login rate limiting is process-local; multi-instance deployments need shared storage. Production TLS, runtime-role privilege separation, and deployment proxy configuration need separate verification.
- The browser UI was tested with unit/integration-style DOM tests, not a full real-device or screen-reader review.

## AI assistance

AI coding assistance (Codex) and development tools including Git, Node.js/npm, PostgreSQL, Prisma, TypeScript, Vitest, and the API test runner were used during implementation, debugging, documentation, and testing support. AI-generated suggestions and edits were reviewed, and checks were run to the extent recorded in [test evidence](docs/REQUIREMENT-TEST-MAPPING.md). This does not claim every generated change or deployment environment was independently verified.
