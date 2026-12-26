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
| POST | /api/tickets | Multipart ticket creation with optional validated images |
| GET | /api/tickets/:id | Ownership or technician permission required |
| PATCH | /api/tickets/:id | Technician status, priority and resolution updates |
| GET | /api/tickets/:id/attachments/:attachmentId | Private authorized image bytes |
| GET | /api/stats | Role-scoped statistics |

A ticket uses the fields in frontend/src/types/domain.ts. Server validation, normalized email, hashed passwords, role restrictions, parameterized queries, transactional changes, attachment size/type/signature checks, rate limits, and recovery mail delivery are backend responsibilities. API implementation and migration are reserved for the learning session.
