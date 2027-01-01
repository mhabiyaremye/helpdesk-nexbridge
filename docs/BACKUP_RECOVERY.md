# HelpDesk database backup and recovery

## Current scope

The repository includes a disposable PostgreSQL backup/restore smoke test. It proves that PostgreSQL 16 can produce a custom-format `pg_dump` archive, inspect its archive catalogue, restore it into a separate empty database, and preserve a binary `bytea` payload.

This is a test harness, **not yet an operational production backup system**. It does not connect to Neon, schedule backups, encrypt archives, upload off-site copies, implement retention, or send alerts. It must never be pointed at a live database.

## Automated verification

The GitHub Actions workflow `.github/workflows/backup-restore-ci.yml` provisions an isolated PostgreSQL 16 service and two disposable databases. It runs `scripts/backup-restore-smoke.sh` with explicit source and target connection strings.

The workflow first adds controlled user-defined tables to each disposable database and asserts that the script exits unsuccessfully with the expected source/target refusal message. It removes only those exact test fixtures, then runs the successful backup/restore path. These negative checks exercise the guards without using production data.\n\nThe script has hard-coded database-name guards:
- Source must be `helpdesk_backup_test_source`.
- Restore target must be `helpdesk_backup_test_restore`.
- Source and target must be different.
- The target must contain no user-defined relations, routines, custom types, or non-default schemas outside PostgreSQL system schemas.

It refuses a different database name, a non-empty restore target, or a source database that already contains user-defined objects. CI verifies both non-empty-database refusal paths as well as the successful restore path. It creates a synthetic fixture containing binary data, creates a custom-format archive, checks that the archive catalogue is readable, restores into the empty target, and compares the restored binary payload and row count. Temporary archive files are created in a private temporary directory and removed on exit.

## Running locally

Use a local PostgreSQL 16 installation and create two **new, disposable** databases with the exact names below. Do not reuse an application database.

```bash
createdb helpdesk_backup_test_source
createdb helpdesk_backup_test_restore

export BACKUP_SOURCE_DATABASE_URL='postgresql://USER:PASSWORD@HOST:5432/helpdesk_backup_test_source'
export RESTORE_TARGET_DATABASE_URL='postgresql://USER:PASSWORD@HOST:5432/helpdesk_backup_test_restore'

bash scripts/backup-restore-smoke.sh
```

Use a local test-only PostgreSQL role. Avoid putting real passwords directly in shell history; use a local `.pgpass` file with restrictive permissions or another secure local credential mechanism. The script deliberately refuses databases whose names do not match the disposable-test names.

The script creates `public.backup_restore_probe` in the source database and does not delete it. Treat both databases as disposable and drop them after testing if no longer needed:

```bash
dropdb helpdesk_backup_test_restore
dropdb helpdesk_backup_test_source
```

Only run those cleanup commands after confirming that the database names are exactly the disposable test names.

## Production backup requirements still open

Before this project can be considered recoverable in production, implement and verify all of the following:

1. A scheduled, complete PostgreSQL backup using a dedicated least-privilege credential.
2. Encryption before the backup leaves the machine or runner that created it, with the encryption key stored separately from database and storage credentials.
3. Independent private storage, not only Neon snapshots or GitHub Actions artifacts.
4. A documented retention policy and protection against accidental overwrite or deletion.
5. Automated archive integrity and checksum verification after upload.
6. Failure notifications and visibility of the last successful backup.
7. A monthly restore drill into a separate isolated database, including application tables, foreign-key relationships, audit history, and attachment bytes.
8. A documented recovery procedure with recovery-point and recovery-time expectations.

The current zero-additional-cost approach keeps Neon point-in-time recovery as a short-term recovery aid. It is not an independent off-site backup. Do not claim that the application has complete backup protection until an independent copy and a successful restore test are in place.

## Safety rules

- Never commit database URLs, passwords, encryption keys, backup archives, or real user data.
- Never restore a test archive over a live database.
- Never add production credentials to this smoke-test workflow.
- Never run destructive cleanup commands against a database unless its disposable test name has been verified.
- Production backup automation and any production restore require separate review and explicit authorization.
