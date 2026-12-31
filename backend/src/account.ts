require('dotenv').config()

interface AccountQueryResult {
  rows: Array<Record<string, unknown>>
  rowCount: number | null
}

interface AccountClient {
  query(sql: string, params?: unknown[]): Promise<AccountQueryResult>
  release(): void
}

interface AccountPool {
  query(sql: string, params?: unknown[]): Promise<AccountQueryResult>
  connect(): Promise<AccountClient>
  end(): Promise<void>
}

type AccountAction = 'disable' | 'enable' | 'recover'

interface AccountOptions {
  createPoolFn?: () => AccountPool
  tokenFn?: () => string
  hashTokenFn?: (value: string) => string
  env?: NodeJS.ProcessEnv
}

interface AccountResult {
  action: AccountAction
  url: string | null
}

const USAGE = 'Usage: ACCOUNT_ACTOR_EMAIL=it@example.com ACCOUNT_ACTION_REASON="Reason" npm run account -- disable|enable|recover email@example.com'

const { createPool, transaction } = require('./db') as {
  createPool: () => AccountPool
  transaction<T>(pool: AccountPool, fn: (db: AccountClient) => Promise<T>): Promise<T>
}
const { validEmail, token, hashToken } = require('./security') as {
  validEmail(value: unknown): value is string
  token(): string
  hashToken(value: string): string
}
const { audit } = require('./account-lifecycle') as {
  audit(db: AccountClient, userId: number, actorId: number | null, action: string, reason?: string, details?: Record<string, unknown>): Promise<void>
}

/**
 * Validate and normalize the account-management arguments.
 */
function validateAccountArguments(argv: string[]): { action: AccountAction; email: string } {
  const [action, rawEmail] = argv
  const email = rawEmail?.trim().toLowerCase()

  if (
    (action !== 'disable' && action !== 'enable' && action !== 'recover') ||
    !validEmail(email)
  ) {
    throw new Error(USAGE)
  }

  return { action, email }
}

/**
 * Require APP_ORIGIN to be one exact HTTP(S) origin.
 */
function validateAppOrigin(value: string | undefined): string {
  if (!value) throw new Error('APP_ORIGIN is required.')

  let parsed: URL
  try {
    parsed = new URL(value)
  } catch {
    throw new Error('APP_ORIGIN must be an exact HTTP or HTTPS origin.')
  }

  if (
    (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
    parsed.origin !== value ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/' ||
    parsed.search ||
    parsed.hash
  ) {
    throw new Error('APP_ORIGIN must be an exact HTTP or HTTPS origin.')
  }

  return parsed.origin
}

/**
 * Apply one administrative account action.
 * Recovery links are returned only after the database transaction commits.
 */
async function runAccountAction(argv: string[], options: AccountOptions = {}): Promise<AccountResult> {
  const { action, email } = validateAccountArguments(argv)
  const env = options.env || process.env
  const origin = action === 'recover' ? validateAppOrigin(env.APP_ORIGIN) : null
  const actorEmail = env.ACCOUNT_ACTOR_EMAIL?.trim().toLowerCase()
  const reason = env.ACCOUNT_ACTION_REASON?.trim() || ''
  if (!validEmail(actorEmail) || reason.length < 5 || reason.length > 500) {
    throw new Error('ACCOUNT_ACTOR_EMAIL and ACCOUNT_ACTION_REASON (5–500 characters) are required for accountable account operations.')
  }
  const createPoolFn = options.createPoolFn || createPool
  const createToken = options.tokenFn || token
  const digestToken = options.hashTokenFn || hashToken
  const pool = createPoolFn()

  try {
    const rawToken = action === 'recover' ? createToken() : null

    await transaction(pool, async db => {
      const actor = (await db.query(
        "SELECT id FROM users WHERE email=$1 AND role IN ('technician','administrator') AND active=true AND account_state='approved' AND password_hash IS NOT NULL",
        [actorEmail],
      )).rows[0] as { id: number } | undefined
      if (!actor) throw new Error('The acting account must be an active IT member.')
      const user = (await db.query(
        "SELECT id,active,password_hash,account_state,role FROM users WHERE email=$1 AND role='employee' FOR UPDATE",
        [email],
      )).rows[0] as {
        id: number
        active: boolean
        password_hash: string | null
        account_state: string
        role: string
      } | undefined
      if (!user) throw new Error('Account not found.')
      if (actor.id === user.id) throw new Error('IT members cannot change their own accounts through this command.')
      const before = user.account_state

      if (action === 'recover') {
        if (!user.active || !user.password_hash) {
          throw new Error('Account is disabled or not activated.')
        }

        await db.query(
          "DELETE FROM account_tokens WHERE user_id=$1 AND purpose='reset'",
          [user.id],
        )
        await db.query(
          "INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'reset',now()+interval '30 minutes')",
          [digestToken(rawToken as string), user.id],
        )
        await db.query(
          "UPDATE recovery_requests SET state='cancelled',updated_at=now() WHERE user_id=$1 AND state='issued'",
          [user.id],
        )
        const pending = await db.query(
          "UPDATE recovery_requests SET state='issued',updated_at=now() WHERE user_id=$1 AND state='pending' RETURNING id",
          [user.id],
        )
        if (!pending.rowCount) {
          await db.query(
            "INSERT INTO recovery_requests(user_id,state) VALUES ($1,'issued')",
            [user.id],
          )
        }
        await audit(db, user.id, actor.id, 'recovery_issued', reason, { before: { accountState: before }, after: { accountState: before } })
      } else {
        if (
          (action === 'enable' && user.account_state !== 'disabled') ||
          (action === 'disable' && user.account_state !== 'approved')
        ) {
          throw new Error('Account state does not permit this action.')
        }

        await db.query(
          'UPDATE users SET active=$1,account_state=$2,account_updated_at=now() WHERE id=$3',
          [action === 'enable', action === 'enable' ? 'approved' : 'disabled', user.id],
        )
        await db.query('DELETE FROM sessions WHERE user_id=$1', [user.id])
        await db.query('DELETE FROM account_tokens WHERE user_id=$1', [user.id])
        await db.query(
          "UPDATE recovery_requests SET state='cancelled',updated_at=now() WHERE user_id=$1 AND state IN ('pending','issued')",
          [user.id],
        )
        await audit(db, user.id, actor.id, action === 'enable' ? 'enabled' : 'disabled', reason, { before: { accountState: before }, after: { accountState: action === 'enable' ? 'approved' : 'disabled' } })
      }
    })

    if (action !== 'recover') return { action, url: null }

    const url = new URL('/reset-password', origin as string)
    url.hash = 'token=' + rawToken
    return { action, url: url.href }
  } finally {
    await pool.end()
  }
}

/**
 * CLI entry point.
 */
async function main(argv: string[] = process.argv.slice(2), options: AccountOptions = {}): Promise<void> {
  const result = await runAccountAction(argv, options)

  if (result.action === 'recover') {
    console.log('Verify the user’s identity, then share this single-use link privately (expires in 30 minutes):')
    console.log(result.url)
    return
  }

  console.log('Account ' + result.action + 'd. Sessions and outstanding links revoked.')
}

if (require.main === module) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : ''
    const safeMessage = message === USAGE ||
      message === 'Account not found.' ||
      message === 'Account is disabled or not activated.' ||
      message === 'Account state does not permit this action.' ||
      message.startsWith('APP_ORIGIN')
      ? message
      : 'Operation failed. Check the database and server configuration.'
    console.error(safeMessage)
    process.exitCode = 1
  })
}

module.exports = { main, runAccountAction, validateAccountArguments, validateAppOrigin }
