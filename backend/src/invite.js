require('dotenv').config()

const { createPool, transaction } = require('./db')
const { validEmail, token, hashToken } = require('./security')
const { createMailer } = require('./mailer')

const USAGE = 'Usage: npm run invite -- employee email@example.com "Full Name"'

/**
 * @typedef {object} InvitePool
 * @property {(sql: string, params?: unknown[]) => Promise<{rows: Array<Record<string, unknown>>, rowCount: number | null}>} query
 * @property {() => Promise<{query: (sql: string, params?: unknown[]) => Promise<{rows: Array<Record<string, unknown>>, rowCount: number | null}>, release: () => void}>} connect
 * @property {() => Promise<void>} end
 */

/**
 * @typedef {object} InviteOptions
 * @property {() => InvitePool} [createPoolFn]
 * @property {() => ((to: string, subject: string, text: string) => Promise<unknown>) | null} [createMailerFn]
 */

/**
 * Validate and normalize the command-line arguments.
 * @param {string[]} argv
 * @returns {{role: 'employee' | 'technician', email: string, name: string}}
 */
function validateInviteArguments(argv) {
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
 * @param {string | undefined} value
 * @returns {string}
 */
function validateAppOrigin(value) {
  if (!value) throw new Error('APP_ORIGIN is required.')

  let parsed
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
 *
 * @param {string[]} argv
 * @param {InviteOptions & {env?: NodeJS.ProcessEnv}} [options]
 * @returns {Promise<{delivery: 'sent' | 'manual' | 'failed', url: string | null}>}
 */
async function runInvitation(argv, options = {}) {
  const { role, email, name } = validateInviteArguments(argv)
  const origin = validateAppOrigin((options.env || process.env).APP_ORIGIN)
  const createPoolFn = options.createPoolFn || /** @type {() => InvitePool} */ (createPool)
  const createMailerFn = options.createMailerFn || createMailer
  const pool = createPoolFn()

  try {
    const rawToken = token()

    await transaction(pool, async db => {
      const existing = /** @type {{id: number, role: string, password_hash: string | null, active: boolean} | undefined} */ (
        (await db.query(
          'SELECT id,role,password_hash,active FROM users WHERE email=$1 FOR UPDATE',
          [email],
        )).rows[0]
      )

      if (existing && (!existing.active || existing.password_hash || existing.role !== role)) {
        throw new Error('Account already active, disabled, or assigned another role. No changes made.')
      }

      let userId = existing?.id
      if (!userId) {
        const inserted = await db.query(
          'INSERT INTO users(name,email,role) VALUES ($1,$2,$3) RETURNING id',
          [name, email, role],
        )
        userId = /** @type {{id: number}} */ (inserted.rows[0]).id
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
 * @param {string[]} [argv]
 * @param {InviteOptions & {env?: NodeJS.ProcessEnv}} [options]
 * @returns {Promise<void>}
 */
async function main(argv = process.argv.slice(2), options = {}) {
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
  main().catch(error => {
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
