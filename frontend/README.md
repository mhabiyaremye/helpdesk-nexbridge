# Nexbridge HelpDesk frontend

React, TypeScript, Tailwind, React Router, TanStack Query and Lucide. Authentication and tickets use the real Express API and PostgreSQL. The developer footer appears on every page.

Start the configured backend on port 3000, then run `npm ci` and `npm run dev`. Visit http://localhost:5173. Vite proxies API requests. See [pilot runbook](../docs/PILOT_RUNBOOK.md) for invitations and configuration.

`npm run lint`, `npm test`, `npm run build` verify the frontend. Tests mock the API contract only; no demo account or fake ticket data enters the runtime bundle.
