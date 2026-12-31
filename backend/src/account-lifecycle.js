const { token, hashToken } = require('./security')

/**
 * @typedef {object} LifecycleDatabase
 * @property {(sql: string, params?: unknown[]) => Promise<{ rows: Array<Record<string, unknown>>, rowCount: number | null }>} query
 */

/**
 * Append an immutable account audit event inside the caller's transaction.
 * @param {LifecycleDatabase} db
 * @param {number} userId Target account.
 * @param {number | null} actorId Authenticated actor; null is reserved for system bootstrap/public events.
 * @param {string} action
 * @param {string} [reason]
 * @param {Record<string, unknown>} [details]
 * @returns {Promise<void>}
 */
async function audit(db, userId, actorId, action, reason = '', details = {}) {
  await db.query(
    'INSERT INTO account_activity(user_id,actor_id,action,reason,details) VALUES ($1,$2,$3,$4,$5::jsonb)',
    [userId, actorId, action, reason, JSON.stringify(details)]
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
  await db.query('DELETE FROM account_tokens WHERE user_id=$1 AND purpose=$2', [userId, purpose])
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
