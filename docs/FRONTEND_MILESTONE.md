# Frontend milestone · Learn by building

## What was implemented

A responsive branded application using the provided logo, React, TypeScript, Vite, Tailwind, React Router, Lucide, Context, TanStack Query, ESLint, Vitest and React Testing Library.

The demo roles are deliberately labeled, in-memory and synthetic. They are not authenticated accounts. Login, registration and password-reset screens validate browser form inputs but do not send or store credentials. The technician demo can edit ticket status, priority and resolution; employees can create and view their own demo tickets. Search and status/priority filtering are implemented. Local attachments may be selected and previewed after demo submission.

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

## What we will build together next

Replace the temporary adapter with a Fetch-based authenticated API; use PostgreSQL for users/tickets/attachments and password-reset tokens. Keep TanStack Query for server-derived data. Server must enforce employee ownership and technician roles. Never trust a client-supplied role. Use secure password hashing, expiring one-time recovery tokens, and private image retrieval; no real credentials or data are present in the current demo.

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
