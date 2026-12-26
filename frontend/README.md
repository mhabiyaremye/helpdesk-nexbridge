# HelpDesk Nexbridge — frontend

React + TypeScript + Vite frontend for an independent portfolio demonstration of a single-organization IT support workspace.

## Run locally

```bash
npm ci
npm run dev
```

Open the Vite URL; choose Employee demo or Technician demo. No real credentials are required. The demo uses fictional tickets in memory, so browser refresh resets demo state. Do not upload confidential data.

## Verification

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

## Architecture

- `src/main.tsx`: mounts React, BrowserRouter, TanStack Query and AuthProvider.
- `src/App.tsx`: defines authentication and workspace routes.
- `src/context/`: demo identity and role; server state is not stored in Context.
- `src/types/domain.ts`: ticket, role, status, category and priority contracts.
- `src/services/demo-tickets.ts`: in-memory mock service, never a security boundary.
- `src/services/ticket-queries.ts`: query keys, query hooks, mutations and invalidation.
- `src/pages/`: login, registration, recovery, dashboard, list, submission and detail.
- `src/components/`: shared table and badges.
- `src/index.css`: Tailwind v4, brand tokens and responsive layout styles.

The authentication forms explicitly do not send credentials or reset emails yet. Real authentication, authorization, password recovery, PostgreSQL persistence and private attachment storage require backend implementation. Only demo images are previewed via temporary object URLs; there is no upload to any server.

shadcn/ui CLI setup was attempted but its remote registry was unavailable in the development environment. Native form controls are used in this milestone; the planned component library integration remains deferred.
