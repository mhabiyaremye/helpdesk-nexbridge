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

Use a dedicated database and same-origin HTTPS application. The web service must never run migrations or receive the migration credential. Production migrations run as a separate, manually triggered GitHub Actions release operation using a documented single-maintainer exception. This model has no independent human approval; it relies on explicit operator attestations, protected branch rules, CI, role and target checks, backup verification, and an auditable release record.

### Mandatory one-time GitHub release configuration

Before the migration workflow may be used, all of the following are release prerequisites:

1. Create a GitHub environment named `production-migrations`.
2. Configure its deployment branch policy to allow **only `main`**.
3. Do not configure a fake reviewer or alternate account. This repository uses an explicitly accepted single-maintainer exception: required reviewers remain empty, so GitHub does not provide independent approval. Keep prevent-self-review enabled where available and administrator bypass disabled, but understand that these settings do not create an approval gate when no reviewer is configured. Record this limitation in release records and revisit it if a second authorized maintainer becomes available.
4. Add the environment secret `MIGRATOR_DATABASE_URL` containing the dedicated PostgreSQL migration-role connection string. Add the environment variables `APP_DB_ROLE` (the exact PostgreSQL role name used by the web service's `DATABASE_URL`), `MIGRATOR_DB_ROLE` (the exact PostgreSQL role name authenticated by `MIGRATOR_DATABASE_URL`), and `EXPECTED_PRODUCTION_DATABASE_NAME` (the exact database name returned by PostgreSQL's `current_database()` for the intended production database).
5. Keep the migration role separate from the runtime role. The workflow and migration runner verify PostgreSQL `current_user` against `MIGRATOR_DB_ROLE` and refuse to proceed if it matches `APP_DB_ROLE`. The migration role must have the authority needed to apply schema migrations and grant the intended runtime privileges. Never place its connection string in Render, repository files, workflow logs or ordinary GitHub repository secrets.

The backend CI workflow also runs when this production migration workflow changes, so edits to the release workflow trigger backend checks. The workflow pins its third-party Actions to reviewed full commit SHAs. Update those pins only through a reviewed dependency update that verifies the upstream release and full commit SHA.

### Controlled migration release

Before every production migration, take a fresh database backup using the database provider's supported backup mechanism. Confirm that the backup completed, identify its timestamp or ID, and verify the recovery procedure, preferably with a restore test into an isolated non-production database. Do not proceed if the backup cannot be identified or recovery has not been validated. The workflow's backup checkbox is an operator attestation, not an automated inspection of the provider backup.

From GitHub Actions, manually run **Production database migrations** against the `main` branch and explicitly enable both the production-target confirmation and verified-backup confirmation inputs. The workflow checks out the selected `main` revision, installs backend dependencies and compiles the migration CLI without exposing database credentials to those steps. It validates that the protected environment inputs exist, then injects the migration connection string, application role, migration role and expected production database name only into the final migration step. Before opening a migration transaction, the CLI verifies both PostgreSQL `session_user` (the login identity) and `current_user` (the effective privilege identity) match `MIGRATOR_DB_ROLE`, confirms the migration role differs from `APP_DB_ROLE`, and requires `current_database()` to match `EXPECTED_PRODUCTION_DATABASE_NAME`; a missing or mismatched target aborts before migration SQL or grants can run. The migration CLI fails the job on any migration error and closes its database pool. Concurrent release runs are serialized.

**Do not run production migrations unless the `production-migrations` environment has the `main`-only deployment policy, both manual confirmations are enabled, and the operator has verified the backup.** The single-maintainer model has no independent approval; the operator is accountable for the release. Do not deploy the web service unless the migration workflow completed successfully for the exact `main` commit you intend to deploy. A failed, skipped or unapproved workflow is a release blocker. Review the workflow run, commit SHA, triggering actor, target database, backup evidence and outcome before proceeding. This workflow changes the database only when an authorized operator manually starts it and the protected environment permits it; it is not part of normal CI or application startup.

### Render web service configuration

The Render web service receives only:

- `NODE_ENV=production`
- `APP_ORIGIN` set to the deployed HTTPS origin, without a trailing slash
- `DATABASE_URL` using the least-privilege runtime database role
- `APP_DB_ROLE` set to the exact PostgreSQL role name authenticated by `DATABASE_URL`
- The approved SMTP settings, if a reachable and authorized sender has been configured

Do **not** configure `MIGRATOR_DATABASE_URL` on the Render web service. The web process verifies PostgreSQL `current_user` against `APP_DB_ROLE` before opening its HTTP listener. It does not apply migrations. The runtime role must not own the schema or have DDL privileges.

Set the Render build command to:

```bash
npm ci --prefix frontend --include=dev && npm run build --prefix frontend && npm ci --prefix backend --include=dev && npm run build --prefix backend && npm prune --prefix backend --omit=dev
```

The backend build deliberately installs development dependencies because TypeScript is a build-time dependency, compiles the backend into `backend/dist`, then removes development dependencies from the runtime installation. The production start command is `npm start --prefix backend`, which runs the compiled `dist/server.js`; do not start production from `src/server.js`. The existing Render dashboard build command must be reviewed and updated to this command before the next manual deployment; do not assume a repository change updates dashboard-managed service settings. Auto-deploy remains disabled so a push or merge does not deploy unexpectedly.

The standalone local migration command remains `npm run migrate` (builds then runs the CLI). The production workflow uses `npm run migrate:run` after its explicit build step. Local development may reuse `DATABASE_URL` when `MIGRATOR_DATABASE_URL` is unset. Store real credentials only in the relevant protected environment/dashboard secret stores, and use TLS for database connections.

Set `RATE_LIMIT_HMAC_SECRET` in the Render web service to a randomly generated secret of at least 32 bytes. Use the identical secret across every application instance. Rotate it only as a coordinated operation because rotation resets active rate-limit buckets. Never commit this secret or expose it in logs.

The web service must receive only the least-privilege runtime database connection through `DATABASE_URL`; do not configure `MIGRATOR_DATABASE_URL` on Render. Keep `APP_DB_ROLE` set to the exact PostgreSQL role authenticated by `DATABASE_URL`. The runtime role must have only the intended application privileges, including access to the shared rate-limit counters, and must never receive migration or DDL privileges. The standalone migration workflow remains responsible for schema changes and grants. At startup, the web process verifies PostgreSQL `current_user` against `APP_DB_ROLE` before opening its HTTP listener. It does not apply migrations. If the configured role is missing or does not match the authenticated role, startup must fail.

Express serves both the frontend build and API. Production sessions expire after eight hours. The production session cookie is named `__Host-hd_session` and uses `Secure`, `HttpOnly`, `SameSite=Lax` and `Path=/`, with no `Domain` attribute. Local HTTP development uses the unprefixed `hd_session` name so the `__Host-` browser requirements are not weakened. Use manual identity verification and private invitation/recovery links during the approved pilot. Do not imply email is delivered until authorized mail delivery has been configured and tested. Ensure database backups and agreed retention before uploading sensitive content.

## Verification

- Backend: `npm test` (isolated PostgreSQL-compatible PGlite test database by default; CI also runs actual PostgreSQL via `TEST_DATABASE_URL`).
- Frontend: `npm run lint`, `npm test`, `npm run build`.
- Check first-administrator bootstrap and prior-session revocation, administrator invitation and employee lifecycle controls, technician denial of privileged account routes, IT role changes and session revocation, same-office-IP login rate-limit isolation, ticket assignment/resolution by IT members, notification, cross-user isolation, session expiry/logout, mobile view and developer footer.
- Never use live company records in automated tests.
- For pilot operations, use only approved internal users and synthetic/non-sensitive initial tickets; collect feedback before widening access.

## Remaining production hardening

Direct SMTP reset delivery (not a durable outbox), small pilot ticket list, image signatures rather than commercial malware scanning, and bytea storage are deliberate initial tradeoffs. Rate limits now use atomic PostgreSQL counters shared by application instances; only HMAC digests are stored, expired counters are opportunistically cleaned, and requests fail closed if the counter store is unavailable. Before broader rollout, implement stronger enrollment controls/MFA, durable email delivery, monitoring/backup restore validation, pagination, file scanning and retention policies.
