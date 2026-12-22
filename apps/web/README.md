## Task 06 requester and approver workflows

The web client now uses the existing authenticated API for My Requests and Approval Inbox. Both lists show server data with cursor pagination, loading, empty, retry and refresh states. Request details include the returned request, assignments, decisions, rejection reasons and audit timeline; backend access rules determine who can read the history.

Requesters can submit EXPENSE or ACCESS requests with separate category and reason fields, decimal-string positive amounts, and stage assignments. Amounts up to and including 10,000 require one approver; amounts above 10,000 require two distinct approvers. The form loads active eligible approvers from GET /api/v1/approvers, excludes the current user, and sends only request-owned inputs. The backend validates submitted approver IDs. An Idempotency-Key is reused for retrying an unchanged submission during the current page session; reloading the page loses that in-memory key.

Approvers can act only when the authenticated user is the current assigned approver. Approval and rejection require confirmation; rejection also requires a meaningful reason. Decisions send the history version in If-Match, then reload the history after server success. Stale or denied decisions remain errors and are not presented as successful.

GET /api/v1/approvers requires REQUESTER and returns `{approvers, nextCursor}` with safe `{id, displayName}` records. It accepts the existing `limit` and UUID `cursor` pagination parameters, returns active users with the APPROVER role, and excludes the caller. It adds no database schema or migration changes.

Run web checks from apps/web: `npm run typecheck`, `npm test`, `npm run build`, and `npm run format:check`. Run API checks from apps/api against an isolated development database: `npm run typecheck`, `npm run test:workflow`, `npm run test:hardening`, `npm run test:auth`, `npm run test:db`, and `npm run format:check`. Migration status is checked with `npx prisma migrate status`. Task 07 admin dashboards, audit filtering and user-management integration are not included.
