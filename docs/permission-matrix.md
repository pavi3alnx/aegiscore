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

Login is public. GET /api/v1/users/me requires an active authenticated user. GET /api/v1/users and PUT /api/v1/users/:id/roles require ADMIN. Reusable authenticate and requireRoles middleware enforce active database identities and current roles. requireRoles accepts any of the listed roles; ADMIN has no implicit override. Unauthenticated access returns 401; authenticated role denial returns 403. Requester/approver routes remain unimplemented until Task 04; their role boundaries are verified through test-only routes using the same middleware.

Multiple roles are additive. Existing tokens reflect database role removals immediately on the next request. Inactivation also denies existing tokens. Client role values do not influence authorization. Admin role replacement may remove the caller's ADMIN role only when another active ADMIN remains. Removing the last active ADMIN returns 409 LAST_ACTIVE_ADMIN.

Authenticated active users can POST /api/v1/auth/logout to revoke their presented token; revoked tokens cannot authenticate later requests. Role replacement is serialized and reauthorizes the caller inside the transaction, retaining at least one active ADMIN. No deactivation endpoint is supported; future deactivation/delete flows must use the same lock and invariant. Authentication tests cover concurrent removals, valid role updates and token revocation.
