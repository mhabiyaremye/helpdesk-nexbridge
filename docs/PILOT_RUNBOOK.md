# Nexbridge HelpDesk — controlled pilot runbook

Developed by Habiyaremye Mustakim. Intended for a small, authorized internal IT pilot. Do not expose real company or customer information until management approves the hosting, data-handling and pilot participants.

## Local development

1. Create a dedicated local PostgreSQL database (never use Fleet Master's database).
2. Copy `backend/.env.example` to `backend/.env` and set `DATABASE_URL`, `APP_ORIGIN=http://localhost:5173` and `RATE_LIMIT_HMAC_SECRET`. Generate the latter with `openssl rand -hex 32`; keep it secret and untracked. Every application instance must use the same secret so rate-limit buckets remain consistent. For local development, the migration command may reuse `DATABASE_URL` when `MIGRATOR_DATABASE_URL` is unset.
3. In backend, run `npm ci`, `npm run migrate` and `npm run dev`. The Express server uses port 3000.
4. In frontend, run `npm ci` and `npm run dev`. Vite proxies `/api` to Express. Visit `http://localhost:5173`.

## First administrator setup

On a fresh database, bootstrap the first administrator through a controlled, one-time sequence. Never add the administrator email to source code, migrations or a committed environment file.

1. From the backend directory, invite the intended first IT administrator as a technician using the explicit one-time bootstrap switch. Use the same verified address for both variables:

```bash
INITIAL_IT_BOOTSTRAP_EMAIL=verified-admin@example.test \
INITIAL_IT_BOOTSTRAP_CONFIRM=true \
npm run invite -- technician verified-admin@example.test "Initial IT Administrator"
```

The invitation command refuses this system-bootstrap path if an active IT member already exists. It stores only a hashed, single-use activation token and writes an `invited` audit event with a null actor to identify the controlled first-IT bootstrap. If SMTP is unavailable, share the returned link privately with the intended user.

2. The intended user activates the invitation, chooses their password and signs in. Confirm the account is active and approved.
3. From a trusted backend shell, promote that activated technician to the first administrator:

```bash
ADMIN_BOOTSTRAP_EMAIL=verified-admin@example.test \
npm run bootstrap-admin -- --confirm-initial-admin
```

This command requires explicit confirmation, an existing active and activated technician account, and the absence of an active administrator. It is not part of application startup. It records an `administrator_bootstrapped` audit event. Keep the variable scoped to this one command; do not save it as a permanent runtime secret.

Do not run the bootstrap in production until the release is approved, the database backup is verified and the operator has confirmed the target database and account identity. The initial address can later be changed through a separately verified account-email change workflow; changing an environment variable does not change the account identity.

## IT invitations and employee account management

After the first administrator exists, all IT invitations and employee account lifecycle actions require an active administrator actor and a reason. From the backend directory:

```bash
INVITE_ACTOR_EMAIL=verified-admin@example.test \
INVITE_ACTION_REASON="Approved IT onboarding" \
npm run invite -- technician technician@example.test "Pilot Technician"

INVITE_ACTOR_EMAIL=verified-admin@example.test \
INVITE_ACTION_REASON="Approved employee onboarding" \
npm run invite -- employee employee@example.test "Pilot Employee"
```

Use actual approved addresses only when operating an authorized deployment. With SMTP, the invitation is submitted to the configured mail server. Without SMTP, the operator receives a short-lived single-use activation link to share privately with the intended user. Never commit, post or send these links to a public channel. Users choose their own password; the server assigns the role. No default accounts or public technician registration.

Employees can request an account from the login page. An administrator independently verifies employment and identity, approves or rejects the request, and privately shares the generated 24-hour activation link. A password is chosen only at activation. Administrators can reopen a rejected request, deactivate or reactivate employee accounts, and issue account recovery links. Each action requires an identity-verification confirmation where applicable and a reason for consequential account changes. All changes are recorded with actor, target, timestamp, reason and before/after state.

## Operator account actions

The supported operator CLI is restricted to an active administrator and requires an explicit reason. From the backend directory:

```bash
ACCOUNT_ACTOR_EMAIL=verified-admin@example.test \
ACCOUNT_ACTION_REASON="Employee departure confirmed by HR" \
npm run account -- disable employee@example.test
```

Use the same required variables for `enable` or `recover`. Disabling/reactivating revokes outstanding sessions, tokens and recovery requests. Recovery issues a single-use reset link for 30 minutes; verify identity in person or through a trusted company channel before privately sharing that link. Never place it in a shared ticket or chat. The CLI and application both write to the account audit history.

Technicians have operational ticket permissions only: they can review the queue, assign tickets, update status/priority/resolution and communicate with employees. They cannot access Employee accounts, the account audit report or IT team role management. IT administrators retain those privileged screens in addition to ticket permissions. An administrator cannot change their own IT role, and the database prevents removal or deactivation of the last active administrator.

Signed-in users can change their own password under My account, which revokes existing sessions.

## Release preparation

Use a dedicated database and same-origin HTTPS application. Server startup applies the versioned migrations through the dedicated migration role; the runtime role must not own the schema or have DDL privileges. Configure environment variables directly in the hosting dashboard, never in source control. Build command from repository root:

```bash
npm ci --prefix frontend --include=dev && npm run build --prefix frontend && npm ci --prefix backend && npm run build --prefix backend && npm prune --prefix backend --omit=dev
```

The backend build deliberately installs development dependencies first because TypeScript is a build-time dependency, compiles the backend into `backend/dist`, then removes development dependencies from the runtime installation. The production start command is `npm start --prefix backend`, which runs the compiled `dist/server.js`; do not start the production service from `src/server.js`.

Set `NODE_ENV=production`, `APP_ORIGIN` to the deployed HTTPS origin (without trailing slash), `DATABASE_URL` to a least-privilege runtime database role, `MIGRATOR_DATABASE_URL` to a separate migration role with the required schema-change privileges, and `RATE_LIMIT_HMAC_SECRET` to a randomly generated secret of at least 32 bytes. Use the identical HMAC secret across every application instance; rotate it only as a coordinated operation because rotation resets active rate-limit buckets. Never commit this secret. Set `APP_DB_ROLE` to the exact PostgreSQL role name used by `DATABASE_URL`. Production startup requires both `MIGRATOR_DATABASE_URL` and `APP_DB_ROLE`, applies migrations using the migration connection, grants the runtime role schema usage, DML access to existing tables, sequence access and matching default privileges for future tables/sequences, then opens the runtime connection and verifies that PostgreSQL `current_user` exactly matches `APP_DB_ROLE` before the HTTP listener starts. If the configured role is missing in production or the authenticated role differs, startup fails and closes the runtime pool. The migration role must own existing objects or have authority to grant these privileges. Never give the runtime role migration privileges. Configure both connection strings with TLS and store them only in the hosting dashboard. Set SMTP configuration only if an authorized reachable sender exists; an approved HTTPS email sender is a recommended later enhancement. Express serves both the frontend build and the API. Production cookies are Secure and HttpOnly. Use manual identity verification and private invitation/recovery links during the approved pilot. Do not imply email is delivered until authorized mail delivery has been configured and tested. Ensure database backups and agreed retention before uploading sensitive content.

## Verification

- Backend: `npm test` (isolated PostgreSQL-compatible PGlite test database by default; CI also runs actual PostgreSQL via `TEST_DATABASE_URL`).
- Frontend: `npm run lint`, `npm test`, `npm run build`.
- Check first-administrator bootstrap and prior-session revocation, administrator invitation and employee lifecycle controls, technician denial of privileged account routes, IT role changes and session revocation, same-office-IP login rate-limit isolation, ticket assignment/resolution by IT members, notification, cross-user isolation, session expiry/logout, mobile view and developer footer.
- Never use live company records in automated tests.
- For pilot operations, use only approved internal users and synthetic/non-sensitive initial tickets; collect feedback before widening access.

## Remaining production hardening

Direct SMTP reset delivery (not a durable outbox), small pilot ticket list, image signatures rather than commercial malware scanning, and bytea storage are deliberate initial tradeoffs. Rate limits now use atomic PostgreSQL counters shared by application instances; only HMAC digests are stored, expired counters are opportunistically cleaned, and requests fail closed if the counter store is unavailable. Before broader rollout, implement stronger enrollment controls/MFA, durable email delivery, monitoring/backup restore validation, pagination, file scanning and retention policies.
