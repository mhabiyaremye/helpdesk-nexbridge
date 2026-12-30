# Nexbridge HelpDesk — controlled pilot runbook

Developed by Habiyaremye Mustakim. Intended for a small, authorized internal IT pilot. Do not expose real company or customer information until management approves the hosting, data-handling and pilot participants.

## Local development

1. Create a dedicated local PostgreSQL database (never use Fleet Master's database).
2. Copy backend/.env.example to backend/.env and set DATABASE_URL and APP_ORIGIN=http://localhost:5173. For local development, the migration command may reuse DATABASE_URL when MIGRATOR_DATABASE_URL is unset. Keep the real .env untracked.
3. In backend, run npm ci, npm run migrate and npm run dev. The Express server uses port 3000.
4. In frontend, run npm ci and npm run dev. Vite proxies /api to Express. Visit http://localhost:5173.
5. From backend run the following with authorized email addresses and names, not passwords.

```bash
npm run invite -- technician technician@example.test "Pilot Technician"
npm run invite -- employee employee@example.test "Pilot Employee"
```

Use actual approved addresses only when operating an authorized deployment. With SMTP, the invite is submitted to the configured mail server. Without SMTP, the operator receives a short-lived single-use activation link to share privately with the intended user. Never commit, post or send these links to a public channel. Users choose their own password, and the server decides their role. No default accounts or public technician registration. Employees can request an account from the login page. In Employee accounts, a technician reviews each pending request, independently verifies employment and identity, approves it, then privately shares the generated 24-hour activation link. A password is chosen only at activation. Reject, reopen, deactivate and reactivate are available for employee accounts; all management actions are recorded.

Operator controls:

```bash
npm run account -- disable employee@example.test
npm run account -- enable employee@example.test
npm run account -- recover employee@example.test
```

Disabling/enabling revokes outstanding sessions and links. When an employee selects Forgot password, the request appears under Employee accounts → Recovery requests. Verify identity in person or by a trusted company channel before issuing and privately sharing a one-time 30-minute reset link. Do not place the link in a shared ticket or chat. Technician recovery uses the above operator CLI after identity verification; no technician can reset another technician through the employee management UI. Signed-in users can change their own password under My account, which revokes existing sessions.

## Release preparation

Use a dedicated database and same-origin HTTPS application. Server startup applies the versioned migrations through the dedicated migration role; the runtime role must not own the schema or have DDL privileges. Configure environment variables directly in the hosting dashboard, never in source control. Build command from repository root:

```bash
npm ci --prefix frontend --include=dev && npm run build --prefix frontend && npm ci --prefix backend && npm run build --prefix backend && npm prune --prefix backend --omit=dev
```

The backend build deliberately installs development dependencies first because TypeScript is a build-time dependency, compiles the backend into `backend/dist`, then removes development dependencies from the runtime installation. The production start command is `npm start --prefix backend`, which runs the compiled `dist/server.js`; do not start the production service from `src/server.js`.

Set NODE_ENV=production, APP_ORIGIN to the deployed HTTPS origin (without trailing slash), DATABASE_URL to a least-privilege runtime database role, and MIGRATOR_DATABASE_URL to a separate migration role with the required schema-change privileges. Set APP_DB_ROLE to the exact PostgreSQL role name used by DATABASE_URL. Production startup requires both MIGRATOR_DATABASE_URL and APP_DB_ROLE, applies migrations using the migration connection, grants the runtime role schema usage, DML access to existing tables, sequence access and matching default privileges for future tables/sequences, then opens the runtime connection and verifies that PostgreSQL `current_user` exactly matches `APP_DB_ROLE` before the HTTP listener starts. If the configured role is missing in production or the authenticated role differs, startup fails and closes the runtime pool. The migration role must own existing objects or have authority to grant these privileges. Never give the runtime role migration privileges. Configure both connection strings with TLS and store them only in the hosting dashboard. Set SMTP configuration only if an authorized reachable sender exists; common SMTP ports are blocked on Render Free, so an approved HTTPS email sender is the recommended later enhancement. Express serves both the frontend build and the API. Production cookies are Secure and HttpOnly. Use manual identity verification and private invitation/recovery links during the approved pilot. Do not imply email is delivered until authorized mail delivery has been configured and tested. Ensure database backups and agreed retention before uploading sensitive content.

## Verification

- Backend: npm test (isolated PostgreSQL-compatible PGlite test database by default; CI also runs actual PostgreSQL via TEST_DATABASE_URL).
- Frontend: npm run lint, npm test, npm run build.
- Check login, invitation, password-reset behavior, employee submission with a synthetic screenshot, technician assignment and resolution, notification, cross-user isolation, session expiry/logout, mobile view, and developer footer.
- Never use live company records in automated tests.
- For pilot operations, use only approved internal users and synthetic/non-sensitive initial tickets; collect feedback before widening access.

## Remaining production hardening

Single instance per-IP rate limits, direct SMTP reset delivery (not a durable outbox), small pilot ticket list, image signatures rather than commercial malware scanning, and bytea storage are deliberate initial tradeoffs. Before broader rollout, implement centralized rate limiting, stronger enrollment controls/MFA, durable email delivery, monitoring/backup restore validation, pagination, file scanning and retention policies.
