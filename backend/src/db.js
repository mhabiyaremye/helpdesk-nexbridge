const { Pool } = require('pg')
const fs = require('node:fs/promises')
const path = require('node:path')
function createPool() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required.')
  return new Pool({ connectionString: process.env.DATABASE_URL, max: 5, connectionTimeoutMillis: 10000, idleTimeoutMillis: 30000 })
}
async function transaction(pool, fn) {
  const db = await pool.connect()
  try { await db.query('BEGIN'); const result = await fn(db); await db.query('COMMIT'); return result }
  catch (error) { await db.query('ROLLBACK'); throw error }
  finally { db.release() }
}
async function migrate(pool) {
  await transaction(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(12732612)')
    await db.query('CREATE TABLE IF NOT EXISTS schema_migrations (name text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())')
    const dir = path.join(__dirname, '../migrations')
    for (const name of (await fs.readdir(dir)).filter(n => /^\d+_.*\.sql$/.test(n)).sort()) {
      if ((await db.query('SELECT name FROM schema_migrations WHERE name=$1', [name])).rowCount) continue
      await db.query(await fs.readFile(path.join(dir, name), 'utf8'))
      await db.query('INSERT INTO schema_migrations(name) VALUES ($1)', [name])
    }
  })
}
module.exports = { createPool, transaction, migrate }
