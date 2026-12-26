# HelpDesk API contract

All routes are same-origin under /api. Browser mutations require the configured APP_ORIGIN. The authenticated HttpOnly session cookie identifies the user; clients never supply a role or reporter identity.

| Method | Path | Purpose |
|---|---|---|
| GET | /api/health | Database-backed readiness |
| POST | /api/auth/activate | Activate an IT-issued single-use invitation; no public registration |
| POST | /api/auth/login | Establish authenticated session |
| GET | /api/auth/me | Current identity and role |
| POST | /api/auth/logout | Revoke session |
| POST | /api/auth/forgot-password | Generic acknowledgement if authorized mail delivery is configured |
| POST | /api/auth/reset-password | Consume a 30-minute reset token; revoke existing sessions |
| GET | /api/technicians | Technician-only active assignee directory |
| GET | /api/tickets | Employee's own requests or technician queue |
| POST | /api/tickets | Employee-only multipart request with optional private images |
| GET | /api/tickets/:id | Owner or technician |
| PATCH | /api/tickets/:id | Technician-only assignment, status, priority, resolution |
| POST | /api/tickets/:id/comments | Owner or technician posts a shared update |
| GET | /api/tickets/:id/attachments/:attachmentId | Authorized image bytes |
| GET | /api/notifications | Current user's notifications |
| PATCH | /api/notifications/:id/read | Mark own notification read |
| PATCH | /api/notifications/read-all | Mark own notifications read |

Ticket shape is defined in frontend/src/types/domain.ts. Ticket mutations, activity and notifications are committed together in PostgreSQL transactions. Unresolved is a derived filter for Open + In progress. An assigned technician is required for In progress and Resolved; resolution notes are mandatory when resolving. The employee cannot submit as another person or update status.

Attachments are capped at three per ticket, 5 MiB each, with allowed MIME and signature checks. They are stored as bytea for this small pilot and served through authenticated routes. Do not upload customer data or credentials. More sophisticated file scanning, storage/retention and pagination are future production hardening tasks.

In-app notifications are persistent and refreshed every 15 seconds when the workspace is active. Email reset requires configured SMTP; if not configured, recovery returns a clear unavailable response. IT can issue a private reset link after verifying identity. Email delivery for ticket updates is intentionally not included in this pilot.
