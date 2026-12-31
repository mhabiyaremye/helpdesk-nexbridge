# HelpDesk API contract

All routes are same-origin under `/api`. Browser mutations require the configured `APP_ORIGIN`. The authenticated HttpOnly session cookie identifies the user; clients never supply a role or reporter identity.

| Method | Path | Purpose and minimum role |
|---|---|---|
| GET | /api/health | Database-backed readiness |
| POST | /api/auth/register | Public employee access request; caller cannot choose a role |
| POST | /api/auth/activate | Activate an approved employee or IT-issued technician invitation |
| POST | /api/auth/login | Establish authenticated session |
| GET | /api/auth/me | Current identity and role |
| POST | /api/auth/logout | Revoke current session |
| POST | /api/auth/forgot-password | Generic acknowledgement; stores an eligible account recovery request |
| POST | /api/auth/reset-password | Consume a 30-minute reset token; revoke existing sessions |
| POST | /api/auth/change-password | Current password plus new password; revoke all sessions |
| GET | /api/accounts | Administrator-only employee directory, pending requests and recovery indicators |
| GET | /api/accounts/:id/activity | Administrator-only employee account history |
| POST | /api/accounts/:id/action | Administrator-only approve/reject/reconsider, disable/enable, activation or recovery action |
| GET | /api/audit | Administrator-only, filterable account and IT-role audit report |
| GET | /api/it-members | Administrator-only IT team roster |
| PATCH | /api/it-members/:id/role | Administrator-only technician/administrator role change; reason required; self-change prohibited |
| GET | /api/technicians | Authenticated IT member directory for ticket assignment |
| GET | /api/tickets | Employee's own requests or IT member ticket queue |
| POST | /api/tickets | Employee-only multipart request with optional private images |
| GET | /api/tickets/:id | Ticket owner or IT member |
| PATCH | /api/tickets/:id | IT member-only assignment, status, priority and resolution |
| POST | /api/tickets/:id/comments | Ticket owner or IT member posts a shared update |
| GET | /api/tickets/:id/attachments/:attachmentId | Authorized image bytes |
| GET | /api/notifications | Current user's notifications |
| PATCH | /api/notifications/:id/read | Mark own notification read |
| PATCH | /api/notifications/read-all | Mark own notifications read |

## Role boundaries

- **Employee:** submit and view only their own tickets, comments, attachments and notifications; request account access and password recovery.
- **IT technician:** view the ticket queue, assign tickets, update status/priority/resolution and communicate with employees. Technicians cannot approve or disable employee accounts, issue recovery links, access account audit history, or change IT roles.
- **IT administrator:** all technician capabilities plus employee account lifecycle/recovery, account audit reports, and IT team role management. The application prevents changing one's own IT role; PostgreSQL prevents removal or deactivation of the last active administrator.

The initial administrator is assigned using the explicit one-time bootstrap documented in the pilot runbook. The email address is supplied at command execution, not hardcoded into source or migrations. Every subsequent CLI invitation or employee-account action must identify an active administrator and a reason. Public registration always creates an employee request; it cannot grant IT privileges.

Ticket shape is defined in `frontend/src/types/domain.ts`. Ticket mutations, activity and notifications are committed together in PostgreSQL transactions. Unresolved is a derived filter for Open + In progress. An assigned IT member is required for In progress and Resolved; resolution notes are mandatory when resolving. The employee cannot submit as another person or update status.

Attachments are capped at three per ticket, 5 MiB each, with allowed MIME and signature checks. They are stored as bytea for this small pilot and served through authenticated routes. Do not upload customer data or credentials. More sophisticated file scanning, storage/retention and pagination remain production hardening tasks.

Rate limits use per-user keys for authenticated requests and separate identity/IP or token/IP buckets for login, recovery and link consumption, plus higher shared-IP ceilings for office networks. The backing store is process-local; configure a shared store before running multiple application instances.

In-app notifications are persistent and refreshed every 15 seconds when the workspace is active. Recovery requests are persisted without an email sender. Only an administrator can verify employee identity and issue a private 30-minute reset link; the employee sets the password. IT role assignment and account changes are recorded in the immutable account audit history. Email delivery for ticket updates is intentionally not included in this pilot.
