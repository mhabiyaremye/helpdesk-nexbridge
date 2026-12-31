require('dotenv').config()
interface QueryResult { rows: Array<Record<string, unknown>>; rowCount: number | null }
interface Client { query(sql: string, params?: unknown[]): Promise<QueryResult>; release(): void }
interface Pool { query(sql: string, params?: unknown[]): Promise<QueryResult>; connect(): Promise<Client>; end(): Promise<void> }
interface Options { createPoolFn?: () => Pool; env?: NodeJS.ProcessEnv; log?: (message: string) => void; confirm?: boolean }
const { createPool, transaction } = require('./db') as {
  createPool: () => Pool
  transaction<T>(pool: Pool, fn: (db: Client) => Promise<T>): Promise<T>
}
const { validEmail } = require('./security') as { validEmail(value: unknown): value is string }

/** Assign the first administrator to an already activated technician. Never runs at server startup. */
async function main(options: Options = {}): Promise<void> {
  const env = options.env || process.env
  if (!options.confirm && !process.argv.includes('--confirm-initial-admin')) {
    throw new Error('Explicit confirmation required: pass --confirm-initial-admin.')
  }
  const email = env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase()
  if (!validEmail(email)) throw new Error('Set ADMIN_BOOTSTRAP_EMAIL to the verified initial IT account email.')
  const pool = (options.createPoolFn || createPool)()
  try {
    const assigned = await transaction(pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(12732613)')
      const existing = await db.query("SELECT id FROM users WHERE role='administrator' AND active=true LIMIT 1")
      if (existing.rowCount) throw new Error('An active administrator already exists; bootstrap is one-time only.')
      const candidate = /** @type {{ id:number, name:string } | undefined} */ (
        (await db.query("SELECT id,name FROM users WHERE email=$1 AND role='technician' AND active=true AND account_state='approved' AND password_hash IS NOT NULL FOR UPDATE", [email])).rows[0]
      )
      if (!candidate) throw new Error('The bootstrap email must belong to an active, activated technician account.')
      await db.query("UPDATE users SET role='administrator',account_updated_at=now() WHERE id=$1", [candidate.id])
      await db.query('DELETE FROM sessions WHERE user_id=$1', [candidate.id])
      await db.query(
        "INSERT INTO account_activity(user_id,actor_id,action,reason,details) VALUES ($1,NULL,'administrator_bootstrapped',$2,$3::jsonb)",
        [candidate.id, 'Initial administrator assigned through the controlled one-time bootstrap.', JSON.stringify({ method: 'one_time_cli_bootstrap', email })]
      )
      return candidate
    })
    ;(options.log || console.log)('Initial administrator assigned to ' + assigned.name + ' (' + email + ').')
  } finally { await pool.end() }
}
if (require.main === module) main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Unknown bootstrap error.'
  console.error('Administrator bootstrap failed:', message)
  process.exitCode = 1
})
module.exports = { main }
