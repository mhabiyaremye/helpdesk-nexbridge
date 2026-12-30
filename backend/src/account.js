require('dotenv').config()

const { createPool, transaction } = require('./db')
const { validEmail, token, hashToken } = require('./security')
const { audit } = require('./account-lifecycle')

const USAGE = 'Usage: npm run account -- disable|enable|recover email@example.com'

/**
 * @typedef {import('./db').DatabasePool & { end: () => Promise<void> }} AccountPool
 */

/**
 * @typedef {object} AccountOptions
 * @property {() => AccountPool} [createPoolFn]
 * @property {() => string} [tokenFn]
 * @property {(value: string) => string} [hashTokenFn]
 * @property {NodeJS.ProcessEnv} [env]
 */

/**
 * Validate and normalize the account-management arguments.
 * @param {string[]} argv
 * @returns {{ action: 'disable' | 'enable' | 'recover', email: string }}
 */
function validateAccountArguments(argv) {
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
 * Apply one administrative account action.
 * Recovery links are returned only after the database transaction commits.
 *
 * @param {string[]} argv
 * @param {AccountOptions} [options]
 * @returns {Promise<{ action: 'disable' | 'enable' | 'recover', url: string | null }>}
 */
async function runAccountAction(argv, options = {}) {
  const { action, email } = validateAccountArguments(argv)
  const env = options.env || process.env
  const origin = action === 'recover' ? validateAppOrigin(env.APP_ORIGIN) : null
  const createPoolFn = options.createPoolFn || /** @type {() => AccountPool} */ (createPool)
  const createToken = options.tokenFn || token
  const digestToken = options.hashTokenFn || hashToken
  const pool = createPoolFn()

  try {
    const rawToken = action === 'recover' ? createToken() : null

    await transaction(pool, async db => {
      const user = /** @type {{ id: number, active: boolean, password_hash: string | null, account_state: string } | undefined} */ (
        (await db.query(
          'SELECT id,active,password_hash,account_state FROM users WHERE email=$1 FOR UPDATE',
          [email],
        )).rows[0]
      )

      if (!user) throw new Error('Account not found.')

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
          [digestToken(/** @type {string} */ (rawToken)), user.id],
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
        await audit(db, user.id, null, 'recovery_issued')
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
        await audit(db, user.id, null, action === 'enable' ? 'enabled' : 'disabled')
      }
    })

    if (action !== 'recover') return { action, url: null }

    const url = new URL('/reset-password', /** @type {string} */ (origin))
    url.hash = 'token=' + rawToken
    return { action, url: url.href }
  } finally {
    await pool.end()
  }
}

/**
 * CLI entry point.
 * @param {string[]} [argv]
 * @param {AccountOptions} [options]
 * @returns {Promise<void>}
 */
async function main(argv = process.argv.slice(2), options = {}) {
  const result = await runAccountAction(argv, options)

  if (result.action === 'recover') {
    console.log('Verify the user’s identity, then share this single-use link privately (expires in 30 minutes):')
    console.log(result.url)
    return
  }

  console.log('Account ' + result.action + 'd. Sessions and outstanding links revoked.')
}

if (require.main === module) {
  main().catch(error => {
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
