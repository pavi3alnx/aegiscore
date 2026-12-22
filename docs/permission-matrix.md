# Permission matrix (planned)

Roles are additive; resource and workflow restrictions always apply.

| Action | REQUESTER | APPROVER | ADMIN |
| --- | --- | --- | --- |
| Submit | Yes, as self | Only with REQUESTER | Only with REQUESTER |
| List own requests | Yes | Only with REQUESTER | Only with REQUESTER |
| View pending inbox | No | Own active assignments | Only with APPROVER |
| Decide | No | Own active assignment | Only with APPROVER |
| Request history | Owner | Assigned to request | Any request |
| Manage roles | No | No | Yes |
| View/filter audit | No | No | Yes |
| Edit/delete audit | Never | Never | Never |

All routes except login require authentication. Decisions also require PENDING status, the correct active stage, no earlier decision for that assignment, an actor different from the requester and any prior-stage approver, and a nonblank rejection reason when rejecting. Validate these rules on the server inside the transaction, including for users with multiple roles. ADMIN cannot bypass them.

History access is an explicit assumption documented in architecture.md. Unauthorized or failed operations create no success audit events. Never return password hashes in user responses or audit snapshots.

Submission requires separate category and reason fields and a strictly positive decimal amount. Implementation assumption: requesters select only eligible active APPROVER users; the backend validates every supplied ID, excludes self and requires distinct stage assignees. Only assigned approvers may decide their active stages.

Authorized history includes request details, current status and active stage, submission timestamp, approval decisions and rejection reason when rejected. ADMIN audit filters include request category, event approval stage, event new-state status and event date.

## Task 03 implementation

Login is public. GET /api/v1/users/me requires an active authenticated user. GET /api/v1/users and PUT /api/v1/users/:id/roles require ADMIN. Reusable authenticate and requireRoles middleware enforce active database identities and current roles. requireRoles accepts any of the listed roles; ADMIN has no implicit override. Unauthenticated access returns 401; authenticated role denial returns 403. Task 04 implements requester submission/list and assigned approver inbox/decisions using these same middleware boundaries.

Multiple roles are additive. Existing tokens reflect database role removals immediately on the next request. Inactivation also denies existing tokens. Client role values do not influence authorization. Admin role replacement may remove the caller's ADMIN role only when another active ADMIN remains. Removing the last active ADMIN returns 409 LAST_ACTIVE_ADMIN.

Authenticated active users can POST /api/v1/auth/logout to revoke their presented token; revoked tokens cannot authenticate later requests. Role replacement is serialized and reauthorizes the caller inside the transaction, retaining at least one active ADMIN. No deactivation endpoint is supported; future deactivation/delete flows must use the same lock and invariant. Authentication tests cover concurrent removals, valid role updates and token revocation.

## Task 04 resource checks

REQUESTER may submit as self and list only own requests. APPROVER may view only active assigned pending inbox requests and decide only their active assignment. Combined roles never permit self-decision or both-stage approval. ADMIN alone cannot submit or decide. History is visible to the owner, an assigned user still holding APPROVER, or ADMIN; unauthorized history reads return 404. Actor/requester identity is always server-derived. Client version is a precondition only; stored version increments server-side.

Invalid, stale, duplicate, self and unauthorized decisions create no decision or success audit events. Rejection requires meaningful text and is visible to the owner in history. Audit mutation protections remain active. These permissions are tested through actual endpoints and independent-client concurrency tests (npm run test:workflow).

## Task 04 business-rule hardening

APPROVER removal is rejected with 409 PENDING_APPROVAL_ASSIGNMENTS while the user has any undecided assignment on a PENDING request, including stage two before it becomes active. Completed assignments and terminal requests do not block removal. Assignments are never silently deleted or reassigned. Last-active-admin protection is unchanged. Role replacement rechecks active ADMIN authorization inside the same database lock used by submission and decisions. Future deactivation/delete services must use that protocol too.

Submission idempotency keys are scoped to the authenticated requester and do not bypass current active REQUESTER authorization. A successful replay returns only that requester's saved safe response, with no extra audit event. Categories remain free text and both types share the same monetary threshold. Full errors and examples are in docs/API.md; npm run test:hardening covers the new restrictions and races.
