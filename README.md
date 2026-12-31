# HelpDesk Nexbridge

A single-organization IT support ticket management application developed by **Habiyaremye Mustakim**. React, TypeScript, Tailwind, Express and PostgreSQL.

Employees submit support requests, classify devices, attach screenshots and follow ticket progress. Technicians review the queue, assign and resolve tickets. Notifications and conversation history are persisted. Employees can request access; IT approval and private activation are required before sign-in. Technician accounts remain invitation-only. Only IT administrators manage employee access, account recovery, the IT team roster and account audit history; technicians handle the ticket queue. No demo role switch.

## Getting started

See [controlled pilot runbook](docs/PILOT_RUNBOOK.md) for local setup, database configuration, account invitations, deployment and release checks. The [API contract](docs/API_CONTRACT.md) explains the actual backend routes. The [frontend milestone](docs/FRONTEND_MILESTONE.md) records the previous learning milestone.

Pilot software, not yet approved for broad production rollout. Obtain company approval before using real employee/customer information. Never commit credentials or upload confidential screenshots.

## Initial IT administrator bootstrap

The first IT administrator is assigned through an explicit, one-time command. Do not put an administrator email address in source code, migrations, or the public registration flow.

1. From a trusted deployment shell, issue the first technician invitation with an explicit one-time bootstrap confirmation (use the same verified email for both variables):

   `INITIAL_IT_BOOTSTRAP_EMAIL=verified-address@example.com INITIAL_IT_BOOTSTRAP_CONFIRM=true npm run invite -- technician verified-address@example.com "Full Name"`

   This first invitation is recorded as a system bootstrap event. All later invitations require `INVITE_ACTOR_EMAIL` and `INVITE_ACTION_REASON`, attributing them to an active IT member.
2. The technician must activate the account and sign in at least once so the account is active and has a password.
3. Run the administrator bootstrap command from a trusted deployment shell with the production database connection available:

   `ADMIN_BOOTSTRAP_EMAIL=verified-address@example.com npm run bootstrap-admin -- --confirm-initial-admin`

4. Confirm the audit report contains the `administrator_bootstrapped` event.

The command refuses to run without the explicit confirmation flag, requires an already activated technician account, and refuses to run if an active administrator already exists. It is not part of application startup. Keep the environment variable scoped to this one command; do not save it as a permanent runtime secret.

Subsequent IT role changes must be performed by an administrator through IT team access. The application and database protect the last active administrator. A future administrator email change must use a separately verified account-email change workflow; changing an environment variable does not change the account identity.


The account-management CLI also requires `ACCOUNT_ACTOR_EMAIL` and `ACCOUNT_ACTION_REASON`; direct command-line deactivation/reactivation is limited to employee accounts and writes to the same audit history.
