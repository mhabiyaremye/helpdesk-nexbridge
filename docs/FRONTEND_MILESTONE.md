# Frontend milestone · Learn by building

Historical milestone: this describes the original demo, superseded by the authenticated pilot. See [pilot runbook](PILOT_RUNBOOK.md).

## What was implemented

A responsive branded application using the provided logo, React, TypeScript, Vite, Tailwind, React Router, Lucide, Context, TanStack Query, ESLint, Vitest and React Testing Library.

The demo roles are deliberately labeled, in-memory and synthetic. They are not authenticated accounts. Login, registration and password-reset screens validate browser form inputs but do not send or store credentials. Employees alone can create and view their own tickets; technicians manage the employee queue, assign work, set priority, change status and document resolutions. Both roles can exchange updates and view role-scoped in-app notifications. The queue supports status, priority, assignment, device and issue-category filters. Local screenshots can be selected and previewed; there is no server upload.

## Code reading guide

1. Read `frontend/src/main.tsx`: React mounts only after verifying the root element; providers make routing, query cache and identity available to child components.
2. Read `frontend/src/types/domain.ts`: TypeScript union types restrict role/status/category/priority during development. Interfaces specify the shape of ticket data. Actual backend validation remains essential.
3. Read `frontend/src/context/AuthProvider.tsx`: useState stores the current demo user, and the query cache is cleared when changing identities.
4. Read `frontend/src/App.tsx` and `layouts/Workspace.tsx`: public authentication screens and gated demo workspace routes. Outlet exposes a user to nested pages. This is navigation, not production authorization.
5. Read `frontend/src/services/ticket-queries.ts`: each read has a stable query key per identity and role. A mutation invalidates the relevant ticket collection so the dashboard refreshes. No server calls are made in the demo adapter.
6. Read `frontend/src/pages/NewTicket.tsx`: controlled inputs, file selection, client-side validation, a create mutation and navigation to the new detail page. Server-side file signature, size and permission checks will be necessary for a real upload.
7. Read `frontend/src/components/TicketTable.tsx`: shared table with semantic headings, reusable status/priority components and accessible links.
8. Read `frontend/src/test/workflows.test.tsx`: tests use visible roles and labels to simulate browser journeys.
9. Read `frontend/src/index.css`: Tailwind utilities and custom brand styles, responsive CSS and focus states.

## Role workflow

1. Employee reports an issue, identifying affected device, category and optional location. The screenshot is optional.
2. Technician receives a new-request notification, views the queue and assigns the ticket before starting work.
3. Technician records progress and a resolution note, then changes status to Resolved. The employee receives an in-app notification, can read the resolution and post a follow-up.
4. Open and In progress are grouped as Unresolved. Resolved is a separate filter. Role restrictions apply in navigation, route access and the mock service; real enforcement must occur on the backend.

Read `frontend/src/services/demo-tickets.ts` for the mock permissions and workflow rules, `frontend/src/pages/Tickets.tsx` for URL-driven filters, `frontend/src/pages/TicketDetail.tsx` for management and shared conversation/history, and `frontend/src/services/notification-queries.ts` for user-scoped notification queries and read status.

## What we will build next

Replace the temporary adapter with a Fetch-based authenticated API; use PostgreSQL for users, tickets, attachments, comments, activity, notifications and password-reset tokens. Keep TanStack Query for server-derived data. Server must enforce employee ownership and technician roles. Never trust a client-supplied role. Use secure password hashing, expiring one-time recovery tokens, and private image retrieval; no real credentials or data are present in the current demo.

## Decisions

TypeScript is pinned to an ESLint-compatible release because the newest Vite starter's TypeScript was not supported by typescript-eslint. Native controls are used rather than shadcn until registry access is available. Demo state resets on refresh; this intentionally avoids implying backend persistence.

## Commands

```bash
cd frontend
npm ci
npm run lint
npm run typecheck
npm test
npm run build
```
