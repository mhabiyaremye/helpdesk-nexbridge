#!/usr/bin/env bash
set -Eeuo pipefail

: "${BACKUP_SOURCE_DATABASE_URL:?Set BACKUP_SOURCE_DATABASE_URL to a disposable source database.}"
: "${RESTORE_TARGET_DATABASE_URL:?Set RESTORE_TARGET_DATABASE_URL to a separate, empty disposable database.}"

for command in pg_dump pg_restore psql sha256sum; do
  command -v "$command" >/dev/null 2>&1 || {
    printf 'Required command is missing: %s\n' "$command" >&2
    exit 1
  }
done

source_name="$(psql "$BACKUP_SOURCE_DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -c 'SELECT current_database()')"
target_name="$(psql "$RESTORE_TARGET_DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -c 'SELECT current_database()')"

if [[ "$source_name" != "helpdesk_backup_test_source" ]]; then
  printf 'Refusing source database "%s"; expected helpdesk_backup_test_source.\n' "$source_name" >&2
  exit 1
fi

if [[ "$target_name" != "helpdesk_backup_test_restore" ]]; then
  printf 'Refusing restore target "%s"; expected helpdesk_backup_test_restore.\n' "$target_name" >&2
  exit 1
fi

if [[ "$source_name" == "$target_name" ]]; then
  printf 'Source and restore target must be different databases.\n' >&2
  exit 1
fi

target_objects="$(psql "$RESTORE_TARGET_DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -c "
  SELECT count(*)
  FROM (
    SELECT c.oid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg_%'
    UNION ALL
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg_%'
    UNION ALL
    SELECT t.oid
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg_%'
      AND t.typtype IN ('c', 'd', 'e', 'r')
    UNION ALL
    SELECT n.oid
    FROM pg_namespace n
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'public')
      AND n.nspname NOT LIKE 'pg_%'
  ) AS user_objects
")"

if [[ "$target_objects" != "0" ]]; then
  printf 'Refusing restore target containing user-defined objects (count: %s).\n' "$target_objects" >&2
  exit 1
fi

source_objects="$(psql "$BACKUP_SOURCE_DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -c "
  SELECT count(*)
  FROM (
    SELECT c.oid
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg_%'
    UNION ALL
    SELECT p.oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg_%'
    UNION ALL
    SELECT t.oid
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema')
      AND n.nspname NOT LIKE 'pg_%'
      AND t.typtype IN ('c', 'd', 'e', 'r')
    UNION ALL
    SELECT n.oid
    FROM pg_namespace n
    WHERE n.nspname NOT IN ('pg_catalog', 'information_schema', 'public')
      AND n.nspname NOT LIKE 'pg_%'
  ) AS user_objects
")"

if [[ "$source_objects" != "0" ]]; then
  printf 'Refusing source database containing user-defined objects (count: %s). Use a fresh disposable source database.\n' "$source_objects" >&2
  exit 1
fi

# This fixed fixture is deliberately synthetic and exists only in disposable test DBs.
psql "$BACKUP_SOURCE_DATABASE_URL" -Xq -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF to_regclass('public.backup_restore_probe') IS NOT NULL THEN
    RAISE EXCEPTION 'backup_restore_probe already exists; use a fresh disposable source database';
  END IF;
END
$$;

CREATE TABLE public.backup_restore_probe (
  id integer PRIMARY KEY,
  payload bytea NOT NULL,
  note text NOT NULL
);

INSERT INTO public.backup_restore_probe (id, payload, note)
VALUES (1, decode('00010203feff', 'hex'), 'synthetic backup restore verification');
SQL

work_dir="$(mktemp -d)"
chmod 700 "$work_dir"
archive="$work_dir/helpdesk-backup.dump"
trap 'rm -rf "$work_dir"' EXIT

umask 077
pg_dump --format=custom --no-owner --no-acl --file="$archive" "$BACKUP_SOURCE_DATABASE_URL"
test -s "$archive"
pg_restore --list "$archive" >/dev/null
checksum="$(sha256sum "$archive" | awk '{print $1}')"

pg_restore --exit-on-error --no-owner --no-acl --dbname="$RESTORE_TARGET_DATABASE_URL" "$archive"

restored="$(psql "$RESTORE_TARGET_DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -c "
  SELECT id::text || ':' || encode(payload, 'hex') || ':' || note
  FROM public.backup_restore_probe
  WHERE id = 1
")"
expected='1:00010203feff:synthetic backup restore verification'
if [[ "$restored" != "$expected" ]]; then
  printf 'Restored fixture did not match expected content.\n' >&2
  exit 1
fi

row_count="$(psql "$RESTORE_TARGET_DATABASE_URL" -XAtq -v ON_ERROR_STOP=1 -c 'SELECT count(*) FROM public.backup_restore_probe')"
if [[ "$row_count" != "1" ]]; then
  printf 'Unexpected restored fixture row count: %s\n' "$row_count" >&2
  exit 1
fi

printf 'Backup/restore smoke test passed.\n'
printf 'Archive SHA-256: %s\n' "$checksum"
printf 'Source database: %s\n' "$source_name"
printf 'Restored database: %s\n' "$target_name"
