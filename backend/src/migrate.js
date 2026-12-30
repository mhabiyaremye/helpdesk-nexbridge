require('dotenv').config()
const { createMigrationPool, migrate } = require('./db')

/**
 * Apply migrations using the dedicated migration connection.
 * @param {{ createPoolFn?: typeof createMigrationPool, log?: (message: string) => void }} [options]
 * @returns {Promise<void>}
 */
async function main(options = {}) {
  const pool = (options.createPoolFn || createMigrationPool)()
  try {
    await migrate(pool)
    ;(options.log || console.log)('Database migrations applied.')
  } finally {
    await pool.end()
  }
}

if (require.main === module) {
  main().catch(error => {
    const message = error instanceof Error ? error.message : 'Unknown migration error.'
    console.error('Migration failed:', message)
    process.exitCode = 1
  })
}

module.exports = { main }
