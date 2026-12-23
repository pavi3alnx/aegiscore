# Permission matrix

Roles are additive. Resource ownership, active assignment and workflow-state restrictions still apply to users with multiple roles.

| Action | REQUESTER | APPROVER | ADMIN |
| --- | --- | --- | --- |
| Submit a request | Yes, as self | Only if also REQUESTER | Only if also REQUESTER |
| List own requests | Yes | Only if also REQUESTER | Only if also REQUESTER |
| View pending inbox | No | Own active assignments | Only if also APPROVER |
| Decide an approval stage | No | Own current assignment | Only if also APPROVER and assigned |
| View request history | Owner | Assigned to the request | Any request |
| View admin overview | No | No | Yes |
| List users / replace roles | No | No | Yes |
| View/filter request audit | No | No | Yes |
| Edit/delete audit events | Never | Never | Never |

Administrators also have the all-request listing and detail endpoints, including requests assigned to other approvers. They may reassign only an undecided stage on a pending request, subject to active APPROVER eligibility, requester exclusion, distinct stage approvers, current-version matching and the existing transaction lock. Each successful reassignment appends an `APPROVER_REASSIGNED` request audit event. It does not grant the administrator approval decision rights.

All routes except login require authentication. The server reloads active status and roles from the database, and enforces authorization independently of frontend navigation. Role changes are serialized and the caller's active ADMIN role is rechecked in the transaction.

Role replacement cannot remove the final active ADMIN. Removing APPROVER is rejected while any undecided assignment belongs to a PENDING request, including an assignment waiting for stage 2. There is no user deactivation endpoint.

Request submission accepts only type, category, amount and reason. The server selects active APPROVER users using the least-loaded rule, excludes the requester, and uses distinct approvers for two-stage requests. Amounts <=10,000 require one stage; larger amounts require two. Only the assigned approver for the active stage can decide. Rejection needs a nonblank reason. Stale, unauthorized and failed operations write no success event.

Authorized history includes request details, current state and stage, submission time, decisions and rejection reason. Admin audit filters apply to actual request audit events: category comes from the related request, stage is the event's acted-on stage, state is the event's new-state snapshot, and date is the UTC event time. Role replacement is not represented in request audit events because the current audit model requires a request reference.

Password hashes are never included in user API responses or audit snapshots. Audit events cannot be updated or deleted through the API or normal database trigger protections. See [API documentation](API.md) for status codes and endpoint contracts.
