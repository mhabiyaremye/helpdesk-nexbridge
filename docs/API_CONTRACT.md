# Proposed backend API contract

This is a plan, not an implemented API. API responses use JSON except image bytes. All endpoints except health, public registration/login/recovery require a valid server session. Registration always creates employee accounts.

| Method | Path | Purpose |
|---|---|---|
| GET | /api/health | Availability |
| POST | /api/auth/register | Employee account creation |
| POST | /api/auth/login | Establish authenticated session |
| GET | /api/auth/me | Return current identity and role |
| POST | /api/auth/logout | Revoke session |
| POST | /api/auth/forgot-password | Generic response, send time-limited link if eligible |
| POST | /api/auth/reset-password | Validate single-use token, update password, revoke sessions |
| GET | /api/tickets | Authorized collection |
| POST | /api/tickets | Employee-only multipart ticket creation with optional validated images |
| GET | /api/tickets/:id | Ownership or technician permission required |
| PATCH | /api/tickets/:id | Technician-only assignment, status, priority and resolution updates |
| GET | /api/tickets/:id/attachments/:attachmentId | Private authorized image bytes |
| POST | /api/tickets/:id/comments | Owner or technician posts a shared update |
| GET | /api/notifications | Current user’s notifications only |
| PATCH | /api/notifications/:id/read | Mark own notification read |
| PATCH | /api/notifications/read-all | Mark own notifications read |
| GET | /api/stats | Role-scoped statistics |

A ticket uses the fields in frontend/src/types/domain.ts. Server validation, normalized email, hashed passwords, role restrictions, parameterized queries, transactional changes, attachment size/type/signature checks, rate limits, and recovery mail delivery are backend responsibilities. API implementation and migration are reserved for the learning session.

## Ticket lifecycle and authorization

- Employee: creates a request with a required device/service, category, title and description, optional location and up to three validated screenshot images. Views and comments on own tickets only. Cannot change status, priority, assignment or resolution.
- Technician: reads employee requests, filters the queue by device, category, status and assignment; claims/assigns work; updates priority and status; records a resolution and replies. Cannot submit a ticket.
- Open = awaiting work; In progress = assigned and being investigated; Resolved = assigned and resolution documented. Unresolved is a derived filter (open + in progress), not a separate stored status. Technician can reopen a resolved ticket; activity records the change.
- Resolve, status/assignment changes and comments produce notifications addressed to the appropriate recipient(s). In production, commit ticket changes, audit events and notifications in one database transaction. A notification must never be readable or mutable by another user.
- PostgreSQL should model users, tickets, attachments, comments, ticket activity, notifications and recovery tokens. Derive the reporter and role from the authenticated server session, never a role or reporter ID in the request body. Ensure assignees are technicians and apply constraints for valid statuses and a nonempty resolution on resolved tickets.
- Provide durable in-app notifications first. For actual resolution and password-reset emails, integrate an authorized delivery service and an outbox/retry mechanism; do not report email as sent until delivery is actually attempted successfully. Keep credentials server-side and out of Git.
