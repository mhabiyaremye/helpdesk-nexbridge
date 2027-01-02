const { Pool } = require('pg')
const fs = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')

/**
 * The small query surface shared by node-postgres and the PGlite test adapter.
 *
 * @typedef {object} DatabaseQueryResult
 * @property {Array<Record<string, unknown>>} rows
 * @property {number | null} rowCount
 */

/**
 * @typedef {object} DatabaseClient
 * @property {(sql: string, params?: unknown[]) => Promise<DatabaseQueryResult>} query
 * @property {() => void} release
 */

/**
 * @typedef {object} DatabasePool
 * @property {(sql: string, params?: unknown[]) => Promise<DatabaseQueryResult>} query
 * @property {() => Promise<DatabaseClient>} connect
 */

/** @typedef {DatabasePool & { end: () => Promise<void> }} ClosableDatabasePool */

/**
 * Create a PostgreSQL connection pool.
 * @param {string | undefined} connectionString
 * @returns {ClosableDatabasePool}
 */
function createPool(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new Error('DATABASE_URL is required.')
  return /** @type {ClosableDatabasePool} */ (new Pool({ connectionString, max: 5, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 }))
}

/**
 * Verify that the runtime connection authenticated as the configured application role.
 * @param {DatabasePool} pool
 * @param {string | undefined} expectedRole
 * @returns {Promise<void>}
 */
async function verifyRuntimeRole(pool, expectedRole = process.env.APP_DB_ROLE) {
  if (!expectedRole) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('APP_DB_ROLE is required in production.')
    }
    return
  }

  const result = await pool.query('SELECT current_user AS role')
  if (result.rows[0]?.role !== expectedRole) {
    throw new Error('Runtime database role mismatch: DATABASE_URL must authenticate as APP_DB_ROLE.')
  }
}

/**
 * Verify the authenticated migration role and ensure it is distinct from the runtime role.
 * @param {DatabasePool} pool
 * @param {string | undefined} expectedMigrationRole
 * @param {string | undefined} appRole
 * @returns {Promise<void>}
 */
async function verifyMigrationRole(pool, expectedMigrationRole = process.env.MIGRATOR_DB_ROLE, appRole = process.env.APP_DB_ROLE) {
  if (!expectedMigrationRole) throw new Error('MIGRATOR_DB_ROLE is required in production.')
  if (!appRole) throw new Error('APP_DB_ROLE is required in production.')
  if (expectedMigrationRole === appRole) {
    throw new Error('Migration database role must be distinct from APP_DB_ROLE.')
  }

  // session_user is the login identity; current_user is the effective privilege identity.
  // Requiring both to match prevents a connection configured to SET ROLE from passing
  // as the dedicated migration login while operating with a different effective role.
  const result = await pool.query('SELECT session_user AS session_role, current_user AS role')
  if (result.rows[0]?.session_role !== expectedMigrationRole || result.rows[0]?.role !== expectedMigrationRole) {
    throw new Error('Migration database role mismatch: MIGRATOR_DATABASE_URL must authenticate and operate as MIGRATOR_DB_ROLE.')
  }
}

/**
 * Verify that a migration connection reached the explicitly configured production database.
 * @param {DatabasePool} pool
 * @param {string | undefined} expectedDatabaseName
 * @returns {Promise<void>}
 */
async function verifyMigrationTarget(pool, expectedDatabaseName = process.env.EXPECTED_PRODUCTION_DATABASE_NAME) {
  if (!expectedDatabaseName) {
    throw new Error('EXPECTED_PRODUCTION_DATABASE_NAME is required in production.')
  }

  const result = await pool.query('SELECT current_database() AS database_name')
  if (result.rows[0]?.database_name !== expectedDatabaseName) {
    throw new Error('Migration database target mismatch: connection did not reach EXPECTED_PRODUCTION_DATABASE_NAME.')
  }
}

/**
 * Use a dedicated migration role in production. Local development may reuse DATABASE_URL.
 * @returns {ClosableDatabasePool}
 */
function createMigrationPool() {
  const connectionString = process.env.MIGRATOR_DATABASE_URL ||
    (process.env.NODE_ENV === 'production' ? undefined : process.env.DATABASE_URL)
  if (!connectionString) throw new Error('MIGRATOR_DATABASE_URL is required in production.')
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.APP_DB_ROLE) throw new Error('APP_DB_ROLE is required in production.')
    if (!process.env.MIGRATOR_DB_ROLE) throw new Error('MIGRATOR_DB_ROLE is required in production.')
    if (process.env.MIGRATOR_DB_ROLE === process.env.APP_DB_ROLE) {
      throw new Error('Migration database role must be distinct from APP_DB_ROLE.')
    }
  }
  return createPool(connectionString)
}

/**
 * Run work atomically on one checked-out database client.
 * @template T
 * @param {DatabasePool} pool
 * @param {(db: DatabaseClient) => Promise<T>} fn
 * @returns {Promise<T>}
 */
async function transaction(pool, fn) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await fn(db)
    await db.query('COMMIT')
    return result
  } catch (error) {
    try {
      await db.query('ROLLBACK')
    } catch (rollbackError) {
      if (error instanceof Error) {
        Object.defineProperty(error, 'rollbackError', { value: rollbackError, configurable: true })
      }
    }
    throw error
  } finally {
    db.release()
  }
}

/**
 * Parse and validate migration filenames, rejecting ambiguous or duplicate versions.
 * @param {string[]} filenames
 * @returns {Array<{ name: string, version: number }>}
 */
function orderMigrations(filenames) {
  const migrations = filenames.filter(name => name.endsWith('.sql')).map(name => {
    const match = /^(\d+)_([a-z0-9][a-z0-9_-]*)\.sql$/.exec(name)
    if (!match) throw new Error(`Invalid migration filename: ${name}`)
    const version = Number(match[1])
    if (!Number.isSafeInteger(version) || version < 1) {
      throw new Error(`Invalid migration version in filename: ${name}`)
    }
    return { name, version }
  }).sort((a, b) => a.version - b.version)

  const versions = new Set()
  for (const migration of migrations) {
    if (versions.has(migration.version)) {
      throw new Error(`Duplicate migration version: ${migration.version}`)
    }
    versions.add(migration.version)
  }
  return migrations
}

/** @param {string} value */
function quoteIdentifier(value) {
  if (!value) throw new Error('APP_DB_ROLE must be a non-empty PostgreSQL role name.')
  return '"' + value.replace(/"/g, '""') + '"'
}

/** @param {string} sql */
function migrationChecksum(sql) {
  return createHash('sha256').update(sql, 'utf8').digest('hex')
}

/**
 * Apply pending SQL migrations atomically while holding a transaction-scoped advisory lock.
 * @param {DatabasePool} pool
 * @param {{ migrationsDir?: string, appRole?: string, expectedDatabaseName?: string, expectedMigrationRole?: string }} [options]
 * @returns {Promise<void>}
 */
async function migrate(pool, options = {}) {
  const appRole = options.appRole || process.env.APP_DB_ROLE
  if (process.env.NODE_ENV === 'production' && !appRole) {
    throw new Error('APP_DB_ROLE is required in production.')
  }
  if (process.env.NODE_ENV === 'production') {
    await verifyMigrationRole(pool, options.expectedMigrationRole || process.env.MIGRATOR_DB_ROLE, appRole)
    await verifyMigrationTarget(pool, options.expectedDatabaseName || process.env.EXPECTED_PRODUCTION_DATABASE_NAME)
  }
  await transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(12732612)')
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
    await db.query('ALTER TABLE schema_migrations ADD COLUMN IF NOT EXISTS checksum text')

    const dir = options.migrationsDir || path.join(__dirname, '../migrations')
    const migrations = orderMigrations(await fs.readdir(dir))
    const checksums = new Map()
    for (const migration of migrations) {
      checksums.set(migration.name, migrationChecksum(await fs.readFile(path.join(dir, migration.name), 'utf8')))
    }

    const applied = await db.query('SELECT name, checksum FROM schema_migrations')
    const availableNames = new Set(migrations.map(migration => migration.name))
    for (const row of applied.rows) {
      const name = String(row.name)
      if (!availableNames.has(name)) {
        throw new Error(`Applied migration is missing from repository: ${name}`)
      }
      const expected = checksums.get(name)
      if (row.checksum == null) {
        // One-time compatibility baseline for databases created before checksums existed.
        await db.query('UPDATE schema_migrations SET checksum=$1 WHERE name=$2 AND checksum IS NULL', [expected, name])
      } else if (row.checksum !== expected) {
        throw new Error(`Applied migration checksum mismatch: ${name}`)
      }
    }

    for (const migration of migrations) {
      const checksum = /** @type {string} */ (checksums.get(migration.name))
      if (applied.rows.some(row => row.name === migration.name)) continue
      try {
        await db.query(await fs.readFile(path.join(dir, migration.name), 'utf8'))
        await db.query('INSERT INTO schema_migrations(name, checksum) VALUES ($1, $2)', [migration.name, checksum])
      } catch (error) {
        const code = error && typeof error === 'object' && 'code' in error
          ? String(error.code)
          : 'unknown'
        const failure = new Error(`Migration ${migration.name} failed (database code: ${code}).`, { cause: error })
        Object.defineProperty(failure, 'migrationName', { value: migration.name })
        throw failure
      }
    }

    if (appRole) {
      const role = quoteIdentifier(appRole)
      await db.query('GRANT USAGE ON SCHEMA public TO ' + role)
      await db.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ' + role)
      await db.query('REVOKE ALL ON TABLE schema_migrations FROM ' + role)
      await db.query('REVOKE UPDATE, DELETE ON TABLE account_activity FROM ' + role)
      await db.query('GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO ' + role)
      await db.query('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ' + role)
      await db.query('ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO ' + role)
    }
  })
}

module.exports = { createPool, createMigrationPool, verifyRuntimeRole, verifyMigrationRole, verifyMigrationTarget, transaction, migrate, orderMigrations, migrationChecksum, quoteIdentifier }
