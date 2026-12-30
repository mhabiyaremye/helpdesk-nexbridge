require('dotenv').config()

interface InviteQueryResult {
  rows: Array<Record<string, unknown>>
  rowCount: number | null
}

interface InviteClient {
  query(sql: string, params?: unknown[]): Promise<InviteQueryResult>
  release(): void
}

interface InvitePool {
  query(sql: string, params?: unknown[]): Promise<InviteQueryResult>
  connect(): Promise<InviteClient>
  end(): Promise<void>
}

type InvitePoolFactory = () => InvitePool
type InviteMailer = (to: string, subject: string, text: string) => Promise<unknown>
type InviteMailerFactory = () => InviteMailer | null

interface InviteOptions {
  createPoolFn?: InvitePoolFactory
  createMailerFn?: InviteMailerFactory
  env?: NodeJS.ProcessEnv
}

interface InviteArguments {
  role: 'employee' | 'technician'
  email: string
  name: string
}

interface InvitationResult {
  delivery: 'sent' | 'manual' | 'failed'
  url: string | null
}

const USAGE = 'Usage: npm run invite -- employee email@example.com "Full Name"'

const { createPool, transaction } = require('./db') as {
  createPool: InvitePoolFactory
  transaction<T>(pool: InvitePool, fn: (db: InviteClient) => Promise<T>): Promise<T>
}
const { validEmail, token, hashToken } = require('./security') as {
  validEmail(value: unknown): value is string
  token(): string
  hashToken(value: string): string
}
const { createMailer } = require('./mailer') as {
  createMailer: InviteMailerFactory
}

/**
 * Validate and normalize the command-line arguments.
 */
function validateInviteArguments(argv: string[]): InviteArguments {
  const [role, rawEmail, rawName] = argv
  const email = rawEmail?.trim().toLowerCase()
  const name = rawName?.trim()

  if ((role !== 'employee' && role !== 'technician') || !validEmail(email) || !name || name.length > 100) {
    throw new Error(USAGE)
  }

  return { role, email, name }
}

/**
 * Require APP_ORIGIN to be one exact HTTP(S) origin, without credentials or URL components.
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
 * Create an invitation and attempt delivery without holding a database transaction open for SMTP.
 * If SMTP fails, the committed invitation remains valid and its link is returned for secure manual delivery.
 */
async function runInvitation(argv: string[], options: InviteOptions = {}): Promise<InvitationResult> {
  const { role, email, name } = validateInviteArguments(argv)
  const origin = validateAppOrigin((options.env || process.env).APP_ORIGIN)
  const createPoolFn = options.createPoolFn || createPool
  const createMailerFn = options.createMailerFn || createMailer
  const pool = createPoolFn()

  try {
    const rawToken = token()

    await transaction(pool, async db => {
      const existing = (await db.query(
        'SELECT id,role,password_hash,active FROM users WHERE email=$1 FOR UPDATE',
        [email],
      )).rows[0] as { id: number; role: string; password_hash: string | null; active: boolean } | undefined

      if (existing && (!existing.active || existing.password_hash || existing.role !== role)) {
        throw new Error('Account already active, disabled, or assigned another role. No changes made.')
      }

      let userId = existing?.id
      if (!userId) {
        const inserted = await db.query(
          'INSERT INTO users(name,email,role) VALUES ($1,$2,$3) RETURNING id',
          [name, email, role],
        )
        userId = (inserted.rows[0] as { id: number }).id
      }

      await db.query("DELETE FROM account_tokens WHERE user_id=$1 AND purpose='invite'", [userId])
      await db.query(
        "INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,'invite',now()+interval '24 hours')",
        [hashToken(rawToken), userId],
      )
    })

    const url = new URL('/activate', origin)
    url.hash = 'token=' + rawToken
    try {
      const mail = createMailerFn()
      if (!mail) return { delivery: 'manual', url: url.href }

      await mail(email, 'Your Nexbridge HelpDesk invitation', 'Activate your account within 24 hours: ' + url.href)
      return { delivery: 'sent', url: null }
    } catch {
      // Transport setup failures and SMTP timeouts can be ambiguous; keep the committed token valid.
      return { delivery: 'failed', url: url.href }
    }
  } finally {
    await pool.end()
  }
}

/**
 * CLI entry point.
 */
async function main(argv: string[] = process.argv.slice(2), options: InviteOptions = {}): Promise<void> {
  const result = await runInvitation(argv, options)

  if (result.delivery === 'sent') {
    console.log('Invitation accepted by the configured mail server.')
    return
  }

  if (result.delivery === 'failed') {
    console.error('Email delivery could not be confirmed. The invitation remains valid; share the fallback link securely.')
    process.exitCode = 1
  } else {
    console.log('No mail server is configured. Share this single-use invitation privately (expires in 24 hours):')
  }

  console.log(result.url)
}

if (require.main === module) {
  main().catch((error: unknown) => {
    const message = error instanceof Error ? error.message : ''
    const safeMessage = message === USAGE ||
      message.startsWith('Account already') ||
      message.startsWith('APP_ORIGIN')
      ? message
      : 'Invitation failed. Verify configuration before retrying.'
    console.error(safeMessage)
    process.exitCode = 1
  })
}

module.exports = { main, runInvitation, validateAppOrigin, validateInviteArguments }
