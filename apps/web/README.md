# AegisCore web application

The Vite and React client provides requester, approver, and administrator workflows over the authenticated API. Requesters can submit requests and review their history, approvers can process assigned stages, and administrators can review overview and audit data and manage roles. API authorization remains authoritative.

## Local development

1. Start the API using the setup in the repository root [README](../../README.md).
2. From `apps/web`, install the workspace dependencies if needed and run `npm run dev`.
3. Sign in with an account from the ignored local `apps/api/.demo-credentials.txt` file after seeding the dedicated demo database. The API origin is configured through the existing Vite environment setup.

The New Request form accepts request type, category, amount, and reason. It shows the approval stage count based on the decimal amount. Approvers are assigned automatically by the API using its least-loaded rule; requester-facing approver selection is not part of the workflow.

Run the web checks from this directory with `npm run typecheck`, `npm test`, `npm run build`, and `npm run format:check`.
