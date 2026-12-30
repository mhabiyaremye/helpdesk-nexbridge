const { token, hashToken } = require('./security')

/**
 * Generic database query contract shared with the application database client.
 * @typedef {object} LifecycleDatabase
 * @property {(sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>>, rowCount: number | null }>} query
 */

/**
 * Record an account lifecycle event.
 * @param {LifecycleDatabase} db
 * @param {number} userId
 * @param {number | null} actorId
 * @param {string} action
 * @returns {Promise<void>}
 */
async function audit(db, userId, actorId, action) {
  await db.query(
    'INSERT INTO account_activity(user_id,actor_id,action) VALUES ($1,$2,$3)',
    [userId, actorId, action]
  )
}

/**
 * Issue a single-use activation or password-reset link.
 * Only the token digest is persisted; the raw token is returned in the URL fragment.
 * @param {LifecycleDatabase} db
 * @param {number} userId
 * @param {'invite' | 'reset'} purpose
 * @param {string} origin
 * @returns {Promise<{ url: string, expiresAt: Date | string }>}
 */
async function issueLink(db, userId, purpose, origin) {
  const raw = token()
  const expiry = purpose === 'invite' ? '24 hours' : '30 minutes'

  await db.query(
    'DELETE FROM account_tokens WHERE user_id=$1 AND purpose=$2',
    [userId, purpose]
  )

  const result = await db.query(
    "INSERT INTO account_tokens(token_hash,user_id,purpose,expires_at) VALUES ($1,$2,$3,now()+$4::interval) RETURNING expires_at",
    [hashToken(raw), userId, purpose, expiry]
  )

  const url = new URL(purpose === 'invite' ? '/activate' : '/reset-password', origin)
  url.hash = 'token=' + raw

  const row = /** @type {{ expires_at: Date | string }} */ (result.rows[0])
  return { url: url.href, expiresAt: row.expires_at }
}

module.exports = { audit, issueLink }
