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
