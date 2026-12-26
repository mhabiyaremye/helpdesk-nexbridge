require('dotenv').config()
const { createPool, migrate } = require('./db')
async function main() {
  const pool = createPool()
  try { await migrate(pool); console.log('Database migrations applied.') }
  finally { await pool.end() }
}
main().catch(() => { console.error('Migration failed. Check the database connection and migration logs.'); process.exitCode = 1 })
