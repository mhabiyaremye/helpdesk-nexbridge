const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtemp, writeFile, rm } = require('node:fs/promises')
const os = require('node:os')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { PGlite } = require('@electric-sql/pglite')
const { Pool } = require('pg')
const { migrate, orderMigrations, migrationChecksum, transaction, verifyRuntimeRole, verifyMigrationRole, verifyMigrationTarget } = require('../src/db')

async function temporaryMigrations(files) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'helpdesk-migrations-'))
  for (const [name, sql] of Object.entries(files)) {
    await writeFile(path.join(dir, name), sql, 'utf8')
  }
  return dir
}

async function pglitePool() {
  const database = new PGlite()
  const query = async (sql, params = []) => {
    if (sql.startsWith('SELECT pg_advisory_xact_lock')) return { rows: [], rowCount: 1 }
    if (params.length) {
      const result = await database.query(sql, params)
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length }
    }
    const results = await database.exec(sql)
    const result = results.at(-1)
    return { rows: result?.rows || [], rowCount: result?.affectedRows ?? 0 }
  }
  return {
    database,
    pool: {
      query,
      connect: async () => ({ query, release() {} }),
    },
  }
}

test('runtime role verification accepts the exact authenticated PostgreSQL role', async () => {
  let queried = false
  await verifyRuntimeRole({
    query: async sql => {
      queried = true
      assert.equal(sql, 'SELECT current_user AS role')
      return { rows: [{ role: 'helpdesk_app' }], rowCount: 1 }
    },
  }, 'helpdesk_app')
  assert.equal(queried, true)
})

test('runtime role verification rejects a connection authenticated as another role', async () => {
  await assert.rejects(
    verifyRuntimeRole({
      query: async () => ({ rows: [{ session_role: 'helpdesk_migrator', role: 'neondb_owner' }], rowCount: 1 }),
    }, 'helpdesk_app'),
    /Runtime database role mismatch/
  )
})

test('production runtime startup requires APP_DB_ROLE before checking the connection', async () => {
  const previousNodeEnv = process.env.NODE_ENV
  const previousAppDbRole = process.env.APP_DB_ROLE
  process.env.NODE_ENV = 'production'
  delete process.env.APP_DB_ROLE
  try {
    await assert.rejects(
      verifyRuntimeRole({
        query: async () => { throw new Error('The database should not be queried.') },
      }),
      /APP_DB_ROLE is required in production/
    )
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousNodeEnv
    if (previousAppDbRole === undefined) delete process.env.APP_DB_ROLE
    else process.env.APP_DB_ROLE = previousAppDbRole
  }
})


test('migration role verification accepts only the configured distinct PostgreSQL role', async () => {
  let queried = false
  await verifyMigrationRole({
    query: async sql => {
      queried = true
      assert.equal(sql, 'SELECT session_user AS session_role, current_user AS role')
      return { rows: [{ session_role: 'helpdesk_migrator', role: 'helpdesk_migrator' }], rowCount: 1 }
    },
  }, 'helpdesk_migrator', 'helpdesk_app')
  assert.equal(queried, true)
})

test('migration role verification rejects an unexpected effective role', async () => {
  await assert.rejects(
    verifyMigrationRole({
      query: async () => ({ rows: [{ session_role: 'helpdesk_migrator', role: 'neondb_owner' }], rowCount: 1 }),
    }, 'helpdesk_migrator', 'helpdesk_app'),
    /Migration database role mismatch/
  )
})

test('migration role verification rejects an unexpected login identity even if the effective role matches', async () => {
  await assert.rejects(
    verifyMigrationRole({
      query: async () => ({ rows: [{ session_role: 'neondb_owner', role: 'helpdesk_migrator' }], rowCount: 1 }),
    }, 'helpdesk_migrator', 'helpdesk_app'),
    /Migration database role mismatch/
  )
})

test('migration role verification rejects missing or shared role configuration before querying PostgreSQL', async () => {
  const pool = { query: async () => assert.fail('PostgreSQL must not be queried for invalid role configuration.') }
  await assert.rejects(verifyMigrationRole(pool, undefined, 'helpdesk_app'), /MIGRATOR_DB_ROLE is required/)
  await assert.rejects(verifyMigrationRole(pool, 'helpdesk_migrator', undefined), /APP_DB_ROLE is required/)
  await assert.rejects(verifyMigrationRole(pool, 'helpdesk_app', 'helpdesk_app'), /must be distinct/)
})

test('migration target verification requires an expected production database name', async () => {
  await assert.rejects(
    verifyMigrationTarget({ query: async () => assert.fail('Database must not be queried without an expected name.') }, undefined),
    /EXPECTED_PRODUCTION_DATABASE_NAME is required in production/
  )
})

test('migration target verification accepts only the exact connected database name', async () => {
  let queried = false
  await verifyMigrationTarget({
    query: async sql => {
      queried = true
      assert.equal(sql, 'SELECT current_database() AS database_name')
      return { rows: [{ database_name: 'helpdesk_production' }], rowCount: 1 }
    },
  }, 'helpdesk_production')
  assert.equal(queried, true)

  await assert.rejects(
    verifyMigrationTarget({
      query: async () => ({ rows: [{ database_name: 'helpdesk_staging' }], rowCount: 1 }),
    }, 'helpdesk_production'),
    /Migration database target mismatch/
  )
})

test('production migrations refuse to begin when the connected database does not match the expected target', async () => {
  const previousNodeEnv = process.env.NODE_ENV
  const previousAppDbRole = process.env.APP_DB_ROLE
  const previousMigratorDbRole = process.env.MIGRATOR_DB_ROLE
  const previousExpectedDatabase = process.env.EXPECTED_PRODUCTION_DATABASE_NAME
  process.env.NODE_ENV = 'production'
  process.env.APP_DB_ROLE = 'helpdesk_app'
  process.env.MIGRATOR_DB_ROLE = 'helpdesk_migrator'
  process.env.EXPECTED_PRODUCTION_DATABASE_NAME = 'helpdesk_production'
  let transactionStarted = false
  const pool = {
    query: async sql => sql === 'SELECT session_user AS session_role, current_user AS role'
      ? ({ rows: [{ session_role: 'helpdesk_migrator', role: 'helpdesk_migrator' }], rowCount: 1 })
      : ({ rows: [{ database_name: 'helpdesk_staging' }], rowCount: 1 }),
    connect: async () => {
      transactionStarted = true
      throw new Error('Migration transaction must not start for the wrong database.')
    },
  }
  try {
    await assert.rejects(migrate(pool, { migrationsDir: '/path/that/must/not/be/read' }), /Migration database target mismatch/)
    assert.equal(transactionStarted, false)
  } finally {
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV
    else process.env.NODE_ENV = previousNodeEnv
    if (previousAppDbRole === undefined) delete process.env.APP_DB_ROLE
    else process.env.APP_DB_ROLE = previousAppDbRole
    if (previousMigratorDbRole === undefined) delete process.env.MIGRATOR_DB_ROLE
    else process.env.MIGRATOR_DB_ROLE = previousMigratorDbRole
    if (previousExpectedDatabase === undefined) delete process.env.EXPECTED_PRODUCTION_DATABASE_NAME
    else process.env.EXPECTED_PRODUCTION_DATABASE_NAME = previousExpectedDatabase
  }
})

test('transaction preserves the primary failure if rollback also fails', async () => {
  const primary = new Error('primary operation failed')
  const rollback = new Error('rollback failed')
  let released = false
  const pool = {
    connect: async () => ({
      query: async sql => {
        if (sql === 'ROLLBACK') throw rollback
        return { rows: [], rowCount: 0 }
      },
      release: () => { released = true },
    }),
  }
  await assert.rejects(transaction(pool, async () => { throw primary }), error => {
    assert.equal(error, primary)
    assert.equal(error.rollbackError, rollback)
    return true
  })
  assert.equal(released, true)
})

test('migration versions sort numerically and duplicate or invalid versions are rejected', () => {
  assert.deepEqual(orderMigrations(['10_second.sql', '2_first.sql']).map(item => item.name), [
    '2_first.sql',
    '10_second.sql',
  ])
  assert.throws(() => orderMigrations(['001_first.sql', '1_duplicate.sql']), /Duplicate migration version/)
  assert.throws(() => orderMigrations(['latest.sql']), /Invalid migration filename/)
  assert.throws(() => orderMigrations(['0_initial.sql']), /Invalid migration version/)
})

test('migrations apply in numeric order, persist checksums, and are repeatable', async () => {
  const dir = await temporaryMigrations({
    '10_second.sql': "INSERT INTO migration_order(version) VALUES ('10');",
    '2_first.sql': "CREATE TABLE migration_order (id integer GENERATED ALWAYS AS IDENTITY, version text NOT NULL); INSERT INTO migration_order(version) VALUES ('2');",
  })
  const { database, pool } = await pglitePool()
  try {
    await migrate(pool, { migrationsDir: dir })
    await migrate(pool, { migrationsDir: dir })
    const rows = (await database.query('SELECT version FROM migration_order ORDER BY id')).rows
    assert.deepEqual(rows.map(row => row.version), ['2', '10'])
    const applied = (await database.query('SELECT name, checksum FROM schema_migrations ORDER BY name')).rows
    assert.equal(applied.length, 2)
    assert.equal(applied.find(row => row.name === '2_first.sql').checksum, migrationChecksum("CREATE TABLE migration_order (id integer GENERATED ALWAYS AS IDENTITY, version text NOT NULL); INSERT INTO migration_order(version) VALUES ('2');"))
  } finally {
    await database.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('changed applied migration is rejected before further SQL is applied', async () => {
  const dir = await temporaryMigrations({ '001_initial.sql': 'CREATE TABLE stable_table (id integer PRIMARY KEY);' })
  const { database, pool } = await pglitePool()
  try {
    await migrate(pool, { migrationsDir: dir })
    await writeFile(path.join(dir, '001_initial.sql'), 'CREATE TABLE changed_table (id integer PRIMARY KEY);')
    await assert.rejects(migrate(pool, { migrationsDir: dir }), /Applied migration checksum mismatch: 001_initial.sql/)
    const tables = (await database.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'")).rows
    assert.ok(tables.some(row => row.table_name === 'stable_table'))
    assert.ok(!tables.some(row => row.table_name === 'changed_table'))
  } finally {
    await database.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('a migration recorded in the database but missing from disk is rejected', async () => {
  const dir = await temporaryMigrations({ '001_initial.sql': 'CREATE TABLE retained_table (id integer PRIMARY KEY);' })
  const { database, pool } = await pglitePool()
  try {
    await migrate(pool, { migrationsDir: dir })
    await rm(path.join(dir, '001_initial.sql'))
    await assert.rejects(migrate(pool, { migrationsDir: dir }), /Applied migration is missing from repository: 001_initial.sql/)
  } finally {
    await database.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('a failed migration rolls back earlier DDL and migration records in the same batch', async () => {
  const dir = await temporaryMigrations({
    '001_create.sql': 'CREATE TABLE should_rollback (id integer PRIMARY KEY);',
    '002_fail.sql': 'THIS IS NOT VALID SQL;',
  })
  const { database, pool } = await pglitePool()
  try {
    await assert.rejects(migrate(pool, { migrationsDir: dir }), error => {
      assert.ok(error.message === 'Migration 002_fail.sql failed (database code: unknown).' || error.message === 'Migration 002_fail.sql failed (database code: 42601).')
      return true
    })
    const tables = (await database.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'")).rows
    assert.ok(!tables.some(row => row.table_name === 'should_rollback'))
    assert.ok(!tables.some(row => row.table_name === 'schema_migrations'))
  } finally {
    await database.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('legacy migration records receive a one-time checksum baseline', async () => {
  const sql = 'CREATE TABLE legacy_table (id integer PRIMARY KEY);'
  const dir = await temporaryMigrations({ '001_legacy.sql': sql })
  const { database, pool } = await pglitePool()
  try {
    await database.exec("CREATE TABLE schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now()); INSERT INTO schema_migrations(name) VALUES ('001_legacy.sql'); CREATE TABLE legacy_table (id integer PRIMARY KEY);")
    await migrate(pool, { migrationsDir: dir })
    const row = (await database.query("SELECT checksum FROM schema_migrations WHERE name='001_legacy.sql'")).rows[0]
    assert.equal(row.checksum, migrationChecksum(sql))
  } finally {
    await database.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('migration grants runtime data access and future-object defaults in PostgreSQL', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  const role = 'helpdesk_app_' + randomUUID().replaceAll('-', '')
  try {
    await admin.query('CREATE ROLE "' + role + '" NOLOGIN')
    await migrate(admin, { appRole: role })
    await admin.query('CREATE TABLE runtime_default_privilege_probe (id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY)')
    const privileges = await admin.query(
      "SELECT has_schema_privilege($1, 'public', 'USAGE') AS schema_usage, has_table_privilege($1, 'public.users', 'SELECT,INSERT,UPDATE,DELETE') AS existing_table_access, has_table_privilege($1, 'public.schema_migrations', 'SELECT') AS migration_ledger_access, has_table_privilege($1, 'public.account_activity', 'UPDATE,DELETE') AS audit_mutation_access, has_table_privilege($1, 'public.rate_limit_counters', 'SELECT,INSERT,UPDATE,DELETE') AS rate_limit_table_access, has_table_privilege($1, 'public.runtime_default_privilege_probe', 'SELECT,INSERT,UPDATE,DELETE') AS future_table_access, has_sequence_privilege($1, 'public.runtime_default_privilege_probe_id_seq', 'USAGE') AS future_sequence_access, has_sequence_privilege($1, 'public.runtime_default_privilege_probe_id_seq', 'UPDATE') AS future_sequence_update_access, has_schema_privilege($1, 'public', 'CREATE') AS schema_create",
      [role],
    )
    assert.deepEqual(privileges.rows[0], {
      schema_usage: true,
      existing_table_access: true,
      migration_ledger_access: false,
      audit_mutation_access: false,
      rate_limit_table_access: true,
      future_table_access: true,
      future_sequence_access: true,
      future_sequence_update_access: false,
      schema_create: false,
    })
  } finally {
    await admin.query('DROP TABLE IF EXISTS runtime_default_privilege_probe')
    await admin.query('DROP OWNED BY "' + role + '"').catch(() => {})
    await admin.query('DROP ROLE IF EXISTS "' + role + '"')
    await admin.end()
  }
})

test('concurrent PostgreSQL migration attempts serialize and apply each migration once', { skip: !process.env.TEST_DATABASE_URL }, async () => {
  const dir = await temporaryMigrations({
    '001_concurrent.sql': 'CREATE TABLE concurrent_marker (id integer PRIMARY KEY);',
  })
  const admin = new Pool({ connectionString: process.env.TEST_DATABASE_URL })
  const schema = 'migration_test_' + randomUUID().replaceAll('-', '')
  await admin.query('CREATE SCHEMA "' + schema + '"')
  const pool = {
    query: (...args) => admin.query(...args),
    connect: async () => {
      const client = await admin.connect()
      await client.query('SET search_path TO "' + schema + '"')
      return { query: (sql, params) => client.query(sql, params), release: () => client.release() }
    },
  }
  try {
    await Promise.all([
      migrate(pool, { migrationsDir: dir }),
      migrate(pool, { migrationsDir: dir }),
    ])
    const result = await admin.query('SELECT name, checksum FROM "' + schema + '".schema_migrations')
    assert.equal(result.rowCount, 1)
    assert.equal(result.rows[0].name, '001_concurrent.sql')
    assert.equal(result.rows[0].checksum, migrationChecksum('CREATE TABLE concurrent_marker (id integer PRIMARY KEY);'))
  } finally {
    await admin.query('DROP SCHEMA "' + schema + '" CASCADE')
    await admin.end()
    await rm(dir, { recursive: true, force: true })
  }
})
