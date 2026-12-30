require('dotenv').config()

interface MigrationQueryResult {
  rows: Array<Record<string, unknown>>
  rowCount: number | null
}

interface MigrationClient {
  query(sql: string, params?: unknown[]): Promise<MigrationQueryResult>
  release(): void
}

interface MigrationPool {
  query(sql: string, params?: unknown[]): Promise<MigrationQueryResult>
  connect(): Promise<MigrationClient>
  end(): Promise<void>
}

type MigrationPoolFactory = () => MigrationPool
type MigrationRunner = (pool: MigrationPool) => Promise<void>

interface MigrationOptions {
  createPoolFn?: MigrationPoolFactory
  migrateFn?: MigrationRunner
  log?: (message: string) => void
}

const { createMigrationPool, migrate } = require('./db') as {
  createMigrationPool: MigrationPoolFactory
  migrate: MigrationRunner
}

/**
 * Apply migrations using the dedicated migration connection.
 */
async function main(options: MigrationOptions = {}): Promise<void> {
  const pool = (options.createPoolFn || createMigrationPool)()

  try {
    await (options.migrateFn || migrate)(pool)
    ;(options.log || console.log)('Database migrations applied.')
  } finally {
    await pool.end()
  }
}

if (require.main === module) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : 'Unknown migration error.'
    console.error('Migration failed:', message)
    process.exitCode = 1
  })
}

module.exports = { main }
